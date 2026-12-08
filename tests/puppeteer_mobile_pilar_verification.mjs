import assert from 'node:assert';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';
import bookingHandler from '../netlify/functions/booking.js';
import syncHandler from '../netlify/functions/sync.js';
import adminHandler from '../netlify/functions/admin.js';
import { resetMemoryStore, getShopConfig } from '../netlify/functions/lib/blobsClient.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const distDir = path.resolve(projectRoot, 'dist');

function startFullStackServer(port = 4195) {
  return new Promise((resolve) => {
    const mimeTypes = {
      '.html': 'text/html',
      '.js': 'application/javascript',
      '.css': 'text/css',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.svg': 'image/svg+xml',
      '.json': 'application/json',
      '.webmanifest': 'application/manifest+json',
      '.ico': 'image/x-icon'
    };

    const server = http.createServer(async (req, res) => {
      const fullUrl = `http://localhost:${port}${req.url}`;

      // Route /api/* directly to real Netlify Function v2 handlers
      if (req.url.startsWith('/api/')) {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const bodyBuffer = Buffer.concat(chunks);

        const headers = new Headers();
        for (const [k, v] of Object.entries(req.headers)) {
          if (v) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
        }

        const webReq = new Request(fullUrl, {
          method: req.method,
          headers,
          body: ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ? undefined : bodyBuffer
        });

        let webRes;
        if (req.url.startsWith('/api/admin/')) {
          webRes = await adminHandler(webReq, {});
        } else if (req.url.includes('/sync') || req.url.includes('/media/')) {
          webRes = await syncHandler(webReq, {});
        } else {
          webRes = await bookingHandler(webReq, {});
        }

        res.statusCode = webRes.status;
        webRes.headers.forEach((val, key) => res.setHeader(key, val));
        if (webRes.status === 204 || webRes.status === 304) {
          res.end();
          return;
        }
        const buf = Buffer.from(await webRes.arrayBuffer());
        res.end(buf);
        return;
      }

      let reqPath = req.url.split('?')[0];
      if (reqPath === '/' || reqPath === '') reqPath = '/index.html';
      let filePath = path.join(distDir, reqPath);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(distDir, 'index.html');
      }

      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': mimeTypes[ext] || 'application/octet-stream' });
      res.end(fs.readFileSync(filePath));
    });

    server.listen(port, () => resolve(server));
  });
}

async function runVerification() {
  resetMemoryStore();
  await getShopConfig('kutz-madrid');
  await getShopConfig('joseh-barber');

  const port = 4195;
  const server = await startFullStackServer(port);
  const baseUrl = `http://localhost:${port}`;
  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });

  try {
    // =========================================================================
    // 1. VERIFY PUBLIC PORTAL /r/joseh-barber: ZERO /sync CALLS & ZERO LEAKS
    // =========================================================================
    console.log('1. Testing Public Portal /r/joseh-barber isolation & UX on 375x812...');
    const pubPage = await browser.newPage();
    await pubPage.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true });

    const syncRequests = [];
    pubPage.on('request', (req) => {
      if (req.url().includes('/sync')) {
        syncRequests.push(req.url());
      }
    });

    await pubPage.goto(`${baseUrl}/r/joseh-barber`, { waitUntil: 'networkidle0' });

    assert.strictEqual(syncRequests.length, 0, `Expected 0 /sync requests on /r/joseh-barber, got ${syncRequests.length}`);

    const storageDump = await pubPage.evaluate(() => {
      const dump = {};
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        dump[k] = localStorage.getItem(k);
      }
      return JSON.stringify(dump);
    });
    assert.strictEqual(storageDump.includes('"2023"'), false, 'Public localStorage must never contain barber PIN 2023');

    // Verify Guided 3-Step Wizard on /r/joseh-barber: Step 1 (Services) -> Step 2 (Day/Time) -> Step 3 (RGPD & Confirm)
    const step1Check = await pubPage.evaluate(() => ({
      hasStepper: Boolean(document.querySelector('[data-testid="booking-stepper"]')),
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth
    }));
    assert.strictEqual(step1Check.hasStepper, true, '3-step booking stepper must render on /r/joseh-barber');
    assert.strictEqual(step1Check.scrollW <= step1Check.innerW, true, `/r/joseh-barber step 1 0px overflow (${step1Check.scrollW} <= ${step1Check.innerW})`);

    // Step 1 -> Step 2 -> Step 3
    await pubPage.evaluate(() => document.querySelector('[data-testid="booking-next-step"]')?.click());
    await new Promise((r) => setTimeout(r, 150));
    await pubPage.evaluate(() => document.querySelector('[data-testid="booking-next-step"]')?.click());
    await new Promise((r) => setTimeout(r, 150));

    // Block 1 RGPD check on /r/joseh-barber Step 3: 1st-layer box, 2 unchecked checkboxes, publicOnly Legal Modal (NO DPA tab)
    const rgpdPubCheck = await pubPage.evaluate(() => {
      const section = document.querySelector('[data-testid="rgpd-booking-section"]');
      const boxes = section ? Array.from(section.querySelectorAll('input[type="checkbox"]')) : [];
      return {
        hasSection: Boolean(section),
        hasArt13: Boolean(section && section.textContent.includes('Art. 13 RGPD')),
        checkboxCount: boxes.length,
        allUnchecked: boxes.length === 2 && boxes.every((b) => b.checked === false),
        scrollW: document.documentElement.scrollWidth,
        innerW: window.innerWidth
      };
    });
    assert.strictEqual(rgpdPubCheck.hasSection && rgpdPubCheck.hasArt13, true, 'RGPD 1st-layer Art. 13 box must render on /r/joseh-barber Step 3');
    assert.strictEqual(rgpdPubCheck.allUnchecked, true, 'Both RGPD booking checkboxes must be unchecked by default');
    assert.strictEqual(rgpdPubCheck.scrollW <= rgpdPubCheck.innerW, true, `/r/joseh-barber Step 3 0px overflow (${rgpdPubCheck.scrollW} <= ${rgpdPubCheck.innerW})`);

    // Open public Legal Modal & verify DPA tab is HIDDEN on public route
    await pubPage.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) =>
        b.textContent.includes('Ver Política de Privacidad y Aviso Legal')
      );
      if (btn) btn.click();
    });
    await new Promise((r) => setTimeout(r, 150));
    const pubLegalModal = await pubPage.evaluate(() => ({
      hasPrivacy: document.body.textContent.includes('Política de Privacidad'),
      hasLssi: document.body.textContent.includes('Aviso Legal (LSSI-CE)'),
      hasDpaTab: document.body.textContent.includes('Contrato DPA (Art. 28)')
    }));
    assert.strictEqual(pubLegalModal.hasPrivacy && pubLegalModal.hasLssi, true, 'Public legal modal must show Privacidad & Aviso Legal');
    assert.strictEqual(pubLegalModal.hasDpaTab, false, 'Public legal modal must NEVER expose internal Contrato DPA tab');
    await pubPage.evaluate(() => {
      const closeBtn = document.querySelector('[aria-label="Cerrar modal legal"]');
      if (closeBtn) closeBtn.click();
    });
    await new Promise((r) => setTimeout(r, 120));

    // Test "Soy el Barbero" modal has Cancel/Salir and NO Demo button
    await pubPage.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent.includes('Soy el Barbero'));
      if (btn) btn.click();
    });
    await new Promise((r) => setTimeout(r, 200));

    const modalCheck = await pubPage.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button')).map((b) => b.textContent.trim());
      return {
        hasDemo: buttons.some((t) => t === 'Demo' || t.includes('Demo')),
        hasCancel: buttons.some((t) => t.includes('Salir') || t.includes('Cancelar'))
      };
    });
    assert.strictEqual(modalCheck.hasDemo, false, 'BarberPinLockModal must NOT have a Demo bypass button');
    assert.strictEqual(modalCheck.hasCancel, true, 'BarberPinLockModal must have a Cancelar/Salir button');

    // Click Cancelar to return cleanly to booking page
    await pubPage.evaluate(() => {
      const cancelBtn = Array.from(document.querySelectorAll('button')).find(
        (b) => b.textContent.includes('Cancelar') || b.textContent.includes('Salir')
      );
      if (cancelBtn) cancelBtn.click();
    });
    await new Promise((r) => setTimeout(r, 150));
    await pubPage.close();
    console.log('   ✔ PASS: /r/joseh-barber makes 0 /sync calls, leaks 0 PIN/clients, and allows canceling PIN modal.');

    // =========================================================================
    // 2. VERIFY MOBILE HEADER & BENTO CARD ("Ver corte") AT 375x812 AND 390x844
    // =========================================================================
    for (const vp of [
      { width: 375, height: 812 },
      { width: 390, height: 844 }
    ]) {
      console.log(`2. Testing Mobile Header & Bento Card layout at ${vp.width}x${vp.height}...`);
      const page = await browser.newPage();
      await page.setViewport({ width: vp.width, height: vp.height, isMobile: true, hasTouch: true });

      // Dashboard header test
      await page.goto(`${baseUrl}/?shop=kutz-madrid`, { waitUntil: 'networkidle0' });
      const headerMetrics = await page.evaluate((vw) => {
        const header = document.querySelector('header');
        const buttons = Array.from(header.querySelectorAll('button')).filter((b) => {
          const r = b.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        });
        const clippedButtons = buttons
          .map((b) => {
            const r = b.getBoundingClientRect();
            return { text: b.textContent.trim() || b.getAttribute('aria-label'), right: Math.round(r.right), left: Math.round(r.left) };
          })
          .filter((b) => b.right > vw || b.left < 0);
        const hasAdminBtn = buttons.some((b) => b.textContent.includes('Admin'));
        return {
          docScrollWidth: document.documentElement.scrollWidth,
          headerScrollWidth: header.scrollWidth,
          headerClientWidth: header.clientWidth,
          clippedButtons,
          hasAdminBtn
        };
      }, vp.width);

      assert.strictEqual(headerMetrics.docScrollWidth <= vp.width, true, `Doc scrollWidth ${headerMetrics.docScrollWidth} > ${vp.width}`);
      assert.strictEqual(
        headerMetrics.headerScrollWidth <= headerMetrics.headerClientWidth,
        true,
        `Header overflow: scrollWidth ${headerMetrics.headerScrollWidth} > clientWidth ${headerMetrics.headerClientWidth}`
      );
      assert.strictEqual(
        headerMetrics.clippedButtons.length,
        0,
        `Clipped header buttons at ${vp.width}px: ${JSON.stringify(headerMetrics.clippedButtons)}`
      );
      assert.strictEqual(headerMetrics.hasAdminBtn, false, 'Top header must not expose Admin button to barbers');

      // Clients 3D Bento Card "Ver corte" test
      await page.goto(`${baseUrl}/clients?shop=kutz-madrid`, { waitUntil: 'networkidle0' });
      const bentoMetrics = await page.evaluate((vw) => {
        const verCorteBtns = Array.from(document.querySelectorAll('button')).filter((b) =>
          b.textContent.includes('Ver corte')
        );
        return verCorteBtns.map((b) => {
          const r = b.getBoundingClientRect();
          return {
            text: b.textContent.trim(),
            left: Math.round(r.left),
            right: Math.round(r.right),
            width: Math.round(r.width),
            height: Math.round(r.height),
            clipped: r.right > vw || r.left < 0
          };
        });
      }, vp.width);

      assert.ok(bentoMetrics.length > 0, 'Must find "Ver corte" buttons on /clients');
      const clippedBento = bentoMetrics.filter((b) => b.clipped);
      assert.strictEqual(
        clippedBento.length,
        0,
        `"Ver corte" button clipped at ${vp.width}px: ${JSON.stringify(bentoMetrics)}`
      );

      await page.close();
      console.log(`   ✔ PASS: ${vp.width}x${vp.height} has 0px header overflow and 0 clipped "Ver corte" buttons (right=${bentoMetrics[0].right}px <= ${vp.width}px).`);
    }

    // =========================================================================
    // 3. VERIFY JOSEH-BARBER DASHBOARD & TACTILE AGENDA AT 390x844
    // =========================================================================
    console.log('3. Testing José Barber Hub (/?shop=joseh-barber) & Tactile Agenda Modal at 390x844...');
    const josePage = await browser.newPage();
    const josePageErrors = [];
    let allowExpected401 = false;
    josePage.on('pageerror', (err) => josePageErrors.push(err.message));
    josePage.on('console', (msg) => {
      if (msg.type() === 'error') {
        const txt = msg.text();
        if (allowExpected401 && txt.includes('401')) return;
        josePageErrors.push(txt);
      }
    });
    await josePage.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await josePage.goto(`${baseUrl}/?shop=joseh-barber&pin=2023`, { waitUntil: 'networkidle0' });

    const joseDashboardState = await josePage.evaluate(() => {
      const rawText = document.body.textContent || '';
      const toggleBtn = document.querySelector('[data-testid="toggle-cashbox-btn"]');
      return {
        hasJoseChair: rawText.includes('José (Joseh_barber.style)'),
        hasFakeRexChair: rawText.includes('KIKO') || rawText.includes('NICO'),
        cashboxLockedByDefault: Boolean(toggleBtn && !toggleBtn.textContent.includes('€')),
        hasScheduleBtn: Array.from(document.querySelectorAll('button')).some((b) => b.textContent.includes('Horarios y Tarifas'))
      };
    });

    assert.strictEqual(joseDashboardState.hasJoseChair, true, 'Dashboard for joseh-barber must display José in Sillón 1');
    assert.strictEqual(joseDashboardState.hasFakeRexChair, false, 'Dashboard for joseh-barber must NOT display REX/KIKO/NICO');
    assert.strictEqual(joseDashboardState.cashboxLockedByDefault, true, 'Dashboard Cash Box pill must hide euro totals until Owner PIN is entered');
    assert.strictEqual(joseDashboardState.hasScheduleBtn, true, 'Dashboard must include Horarios y Tarifas modal button');

    // Open visual Schedule & Services modal and verify both tabs (Horarios + Carta y Precios)
    await josePage.evaluate(() => document.querySelector('[data-testid="open-schedule-services-btn"]')?.click());
    await new Promise((r) => setTimeout(r, 150));
    const schedModalOk = await josePage.evaluate(() => {
      const m = document.querySelector('[data-testid="schedule-services-modal"]');
      return Boolean(m && m.textContent.includes('Horarios y Tarifas') && m.textContent.includes('Carta y Precios'));
    });
    assert.strictEqual(schedModalOk, true, 'Visual ScheduleAndServicesModal must render with Horarios and Carta y Precios tabs');
    await josePage.evaluate(() => document.querySelector('[aria-label="Cerrar horarios y tarifas"]')?.click());
    await new Promise((r) => setTimeout(r, 120));

    // Verify VeriFactu Shield banner + Cash Box PIN Gate -> wrong PIN fails -> PIN 2023 unlocks -> Lock re-locks
    await josePage.click('[data-testid="toggle-cashbox-btn"]');
    await new Promise((r) => setTimeout(r, 150));
    const gateCheck = await josePage.evaluate(() => {
      const banner = document.querySelector('[data-testid="verifactu-shield-banner"]');
      const gate = document.querySelector('[data-testid="cashbox-pin-gate"]');
      return {
        verifactuOk: Boolean(banner && banner.textContent.includes('No válido como ticket fiscal ni factura (VeriFactu)')),
        gateOk: Boolean(gate)
      };
    });
    assert.strictEqual(gateCheck.verifactuOk, true, 'Dashboard Cash area must display permanent VeriFactu non-fiscal banner');
    assert.strictEqual(gateCheck.gateOk, true, 'Dashboard Cash area must display Owner PIN gate before showing totals');

    await josePage.$eval('[data-testid="cashbox-pin-gate"]', (el) => el.scrollIntoView({ block: 'center' }));
    await new Promise((r) => setTimeout(r, 80));
    allowExpected401 = true;
    await josePage.type('[data-testid="cashbox-pin-input"]', '9999');
    await josePage.evaluate(() => document.querySelector('[data-testid="cashbox-pin-submit"]')?.click());
    await new Promise((r) => setTimeout(r, 250));
    allowExpected401 = false;
    const wrongStillLocked = await josePage.evaluate(() => Boolean(document.querySelector('[data-testid="cashbox-pin-gate"]')));
    assert.strictEqual(wrongStillLocked, true, 'Wrong Cash Box PIN must keep totals locked');

    await josePage.click('[data-testid="cashbox-pin-input"]');
    await josePage.keyboard.press('End');
    for (let k = 0; k < 6; k++) await josePage.keyboard.press('Backspace');
    await josePage.type('[data-testid="cashbox-pin-input"]', '2023');
    await josePage.evaluate(() => document.querySelector('[data-testid="cashbox-pin-submit"]')?.click());
    await new Promise((r) => setTimeout(r, 400));
    const unlockedCheck = await josePage.evaluate(() => ({
      hasZeroTotal: Boolean(document.querySelector('[data-testid="toggle-cashbox-btn"]')?.textContent.includes('0€')),
      hasBackupsBtn: Boolean(document.querySelector('[data-testid="cloud-backups-btn"]')),
      hasLockBtn: Boolean(document.querySelector('[data-testid="lock-cashbox-btn"]'))
    }));
    assert.strictEqual(unlockedCheck.hasZeroTotal && unlockedCheck.hasBackupsBtn && unlockedCheck.hasLockBtn, true, 'Valid Owner PIN must unlock 0€ total, Cloud Backups button & Lock button');

    await josePage.evaluate(() => document.querySelector('[data-testid="lock-cashbox-btn"]')?.click());
    await new Promise((r) => setTimeout(r, 120));
    const relocked = await josePage.evaluate(() => Boolean(document.querySelector('[data-testid="cashbox-pin-gate"]')));
    assert.strictEqual(relocked, true, 'Clicking Bloquear Caja must immediately re-lock Cash Box');

    // Open Private Legal Hub from mobile header icon button
    await josePage.evaluate(() => {
      const legalBtn = document.querySelector('[aria-label="Legal y RGPD"]');
      if (legalBtn) legalBtn.click();
    });
    await new Promise((r) => setTimeout(r, 150));
    const privLegal = await josePage.evaluate(() => ({
      hasDpa: document.body.textContent.includes('Contrato DPA (Art. 28)'),
      hasPrivacy: document.body.textContent.includes('Política de Privacidad'),
      hasLssi: document.body.textContent.includes('Aviso Legal (LSSI-CE)')
    }));
    assert.strictEqual(privLegal.hasDpa && privLegal.hasPrivacy && privLegal.hasLssi, true, 'Private Legal Hub must display all 3 tabs including Contrato DPA');
    await josePage.evaluate(() => {
      const closeBtn = document.querySelector('[aria-label="Cerrar modal legal"]');
      if (closeBtn) closeBtn.click();
    });
    await new Promise((r) => setTimeout(r, 120));

    // Verify Estudio Marketing 9:16 opens from mobile "Más", renders live PNG across all 3 templates + 1:1/9:16 with 0px overflow
    await josePage.click('[data-testid="mobile-nav-more"]');
    await josePage.waitForSelector('[data-testid="open-marketing-studio-btn"]');
    await josePage.click('[data-testid="open-marketing-studio-btn"]');
    await josePage.waitForSelector('[data-testid="marketing-studio-modal"]');
    await josePage.waitForSelector('[data-testid="marketing-preview-img"]');
    await new Promise((r) => setTimeout(r, 250));

    const mktInitial = await josePage.evaluate(() => {
      const img = document.querySelector('[data-testid="marketing-preview-img"]');
      const pubBtn = document.querySelector('[data-testid="marketing-publish-promo-btn"]');
      const pubRect = pubBtn ? pubBtn.getBoundingClientRect() : null;
      return {
        hasPng: Boolean(img && img.src.startsWith('data:image/png;base64,') && img.src.length > 500),
        publishVisibleAboveFold: Boolean(pubRect && pubRect.top >= 0 && pubRect.bottom <= window.innerHeight + 2),
        noOverflow: document.documentElement.scrollWidth <= window.innerWidth,
      };
    });
    assert.strictEqual(mktInitial.hasPng, true, 'Estudio Marketing must render a real PNG preview');
    assert.strictEqual(mktInitial.publishVisibleAboveFold, true, 'Sticky Guardar y Publicar en Tablón Clientes CTA must be visible immediately without scrolling on mobile');
    assert.strictEqual(mktInitial.noOverflow, true, 'Estudio Marketing modal must have 0px horizontal overflow at 390px');

    await josePage.click('[data-testid="marketing-ratio-post"]');
    await josePage.click('[data-testid="marketing-tpl-before_after"]');
    await new Promise((r) => setTimeout(r, 300));
    await josePage.click('[data-testid="marketing-tpl-free_slot"]');
    await new Promise((r) => setTimeout(r, 350));
    const mktSwitchOk = await josePage.evaluate(() => {
      const img = document.querySelector('[data-testid="marketing-preview-img"]');
      return Boolean(img && img.src.startsWith('data:image/png;base64,') && img.src.length > 500);
    });
    assert.strictEqual(mktSwitchOk, true, 'Switching Estudio Marketing templates & 1:1 ratio must render valid PNG previews');

    // Switch back to Promo / Producto and publish to public web (/r/joseh-barber)
    await josePage.click('[data-testid="marketing-tpl-bono_promo"]');
    await josePage.waitForSelector('[data-testid="marketing-publish-promo-btn"]');
    await josePage.click('[data-testid="marketing-publish-promo-btn"]');
    await new Promise((r) => setTimeout(r, 450));
    await josePage.click('[aria-label="Cerrar Estudio Marketing"]');
    await new Promise((r) => setTimeout(r, 120));

    // Tap late afternoon slot 19:00 on VisualAgendaTimeline and verify modal opens centered in viewport (not off-screen top: -188px)
    await josePage.evaluate(() => {
      const slot19 = Array.from(document.querySelectorAll('span')).find((s) => s.textContent.trim() === '19:00');
      if (slot19 && slot19.parentElement && slot19.parentElement.parentElement) {
        slot19.parentElement.parentElement.click();
      }
    });
    await new Promise((r) => setTimeout(r, 200));

    const agendaModalMetrics = await josePage.evaluate(() => {
      const heading = Array.from(document.querySelectorAll('span')).find((s) =>
        s.textContent.includes('Añadir Cita o Bloqueo en Agenda')
      );
      if (!heading) return null;
      const dialog = heading.closest('.max-w-lg');
      const r = dialog.getBoundingClientRect();
      return {
        top: Math.round(r.top),
        bottom: Math.round(r.bottom),
        visibleInViewport: r.top >= 0 && r.bottom <= window.innerHeight
      };
    });

    assert.ok(agendaModalMetrics, 'Tapping 19:00 must open the tactile agenda modal');
    assert.strictEqual(
      agendaModalMetrics.visibleInViewport,
      true,
      `Tactile agenda modal must be 100% inside viewport (got top=${agendaModalMetrics.top}, bottom=${agendaModalMetrics.bottom})`
    );

    // =========================================================================
    // 4. PERSISTENCE ACROSS RELOAD: HORARIOS, TARIFAS -> QR PORTAL -> CLIENTES CRUD
    // =========================================================================
    console.log('4. Testing Reload Persistence (Horarios, Precios, Servicios -> QR Portal -> Clientes CRUD)...');
    await josePage.goto(`${baseUrl}/?shop=joseh-barber&pin=2023`, { waitUntil: 'networkidle0' });

    await josePage.waitForSelector('[data-testid="open-schedule-services-btn"]');
    await josePage.click('[data-testid="open-schedule-services-btn"]');
    await josePage.waitForSelector('[data-testid="schedule-services-modal"]');

    // Toggle Domingo open & select "Cada 45 min"
    const domResult = await josePage.evaluate(() => {
      const domBtn = Array.from(document.querySelectorAll('button')).find((b) =>
        (b.getAttribute('title') || '').startsWith('Domingo:')
      );
      const min45Btn = Array.from(document.querySelectorAll('button')).find((b) =>
        b.textContent.includes('Cada 45 min')
      );
      if (domBtn && domBtn.textContent.includes('OFF')) domBtn.click();
      if (min45Btn) min45Btn.click();
      return Boolean(domBtn && min45Btn);
    });
    assert.strictEqual(domResult, true, 'Must toggle Domingo & select Cada 45 min');

    // Switch to Carta y Precios, bump first service price by +2€, and add a new service
    await josePage.click('[data-testid="tab-services"]');
    await josePage.waitForSelector('[data-testid="add-service-btn"]');

    const firstPriceMeta = await josePage.evaluate(() => {
      const modal = document.querySelector('[data-testid="schedule-services-modal"]');
      const priceInput = modal.querySelector('input[aria-label^="Precio de "]');
      const plusBtn = modal.querySelector('button[aria-label="Subir precio"]');
      const initialVal = Number(priceInput?.value || 0);
      if (plusBtn) {
        plusBtn.click();
        plusBtn.click();
      }
      return {
        label: priceInput?.getAttribute('aria-label') || '',
        expectedPrice: initialVal + 2
      };
    });

    await josePage.click('[data-testid="add-service-btn"]');
    await josePage.waitForSelector('input[placeholder*="Corte + Barba"]');
    await josePage.click('input[placeholder*="Corte + Barba"]', { clickCount: 3 });
    await josePage.type('input[placeholder*="Corte + Barba"]', 'Masaje Capilar Express');
    await josePage.click('form input[type="number"]', { clickCount: 3 });
    await josePage.type('form input[type="number"]', '19');
    await josePage.evaluate(() => {
      const addSubmit = Array.from(document.querySelectorAll('button[type="submit"]')).find((b) =>
        b.textContent.includes('Añadir a la carta')
      );
      addSubmit?.click();
    });
    await new Promise((r) => setTimeout(r, 150));

    // Switch to Equipo tab and add 2nd chair ("Marcos Sillón 2")
    await josePage.click('[data-testid="tab-team"]');
    await josePage.waitForSelector('[data-testid="add-barber-btn"]');
    await josePage.click('[data-testid="add-barber-btn"]');
    await josePage.waitForSelector('[data-testid="new-barber-name-input"]');
    await josePage.type('[data-testid="new-barber-name-input"]', 'Marcos Sillón 2');
    await josePage.type('[data-testid="new-barber-role-input"]', 'Degradados');
    await josePage.click('[data-testid="confirm-add-barber-btn"]');
    await new Promise((r) => setTimeout(r, 150));

    // Save to localStorage + Blobs (/sync)
    await josePage.click('[data-testid="save-schedule-services-btn"]');
    await new Promise((r) => setTimeout(r, 500));

    // Hard reload and verify Schedule + Edited Price + New Service + Team survived!
    await josePage.reload({ waitUntil: 'networkidle0' });
    await new Promise((r) => setTimeout(r, 350));
    const dashboardChairsWithTeam = await josePage.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
      hasMarcos: document.body.textContent.includes('Marcos Sillón 2'),
    }));
    assert.strictEqual(dashboardChairsWithTeam.hasMarcos, true, 'Dashboard must render newly added Marcos Sillón 2 after reload');
    assert.ok(dashboardChairsWithTeam.scrollW <= dashboardChairsWithTeam.innerW, 'Dashboard 0px overflow with 2nd chair');

    await josePage.click('[data-testid="open-schedule-services-btn"]');
    await josePage.waitForSelector('[data-testid="schedule-services-modal"]');

    const persistedSchedule = await josePage.evaluate(() => {
      const domBtn = Array.from(document.querySelectorAll('button')).find((b) =>
        (b.getAttribute('title') || '').startsWith('Domingo:')
      );
      const has6Days = document.body.textContent.includes('Horarios (');
      const active45 = Array.from(document.querySelectorAll('button')).find(
        (b) => b.textContent.includes('Cada 45 min') && b.className.includes('bg-[#10B981]')
      );
      return {
        domOpen: Boolean(domBtn && domBtn.textContent.includes('ON')),
        has45Min: Boolean(active45),
        has6Days
      };
    });
    assert.strictEqual(persistedSchedule.domOpen, true, 'Domingo ON must persist after browser reload');
    assert.strictEqual(persistedSchedule.has45Min, true, 'Cada 45 min must persist after browser reload');

    await josePage.click('[data-testid="tab-services"]');
    await new Promise((r) => setTimeout(r, 150));
    const persistedServices = await josePage.evaluate((expectedLabel, expectedVal) => {
      const modal = document.querySelector('[data-testid="schedule-services-modal"]');
      const firstInput = modal?.querySelector(`input[aria-label="${expectedLabel}"]`);
      const textInputs = modal ? Array.from(modal.querySelectorAll('input[type="text"]')).map((i) => i.value) : [];
      return {
        firstPriceAfterReload: Number(firstInput?.value || 0),
        hasNewService: textInputs.includes('Masaje Capilar Express'),
        expectedVal
      };
    }, firstPriceMeta.label, firstPriceMeta.expectedPrice);

    assert.strictEqual(
      persistedServices.firstPriceAfterReload,
      firstPriceMeta.expectedPrice,
      `Edited service price (${firstPriceMeta.expectedPrice}€) must persist after reload (got ${persistedServices.firstPriceAfterReload})`
    );
    assert.strictEqual(persistedServices.hasNewService, true, 'Newly added service must persist after reload');

    await josePage.click('[data-testid="tab-team"]');
    await new Promise((r) => setTimeout(r, 150));
    const persistedTeam = await josePage.evaluate(() => {
      const modal = document.querySelector('[data-testid="schedule-services-modal"]');
      const names = modal ? Array.from(modal.querySelectorAll('input[aria-label^="Nombre de "]')).map((i) => i.value) : [];
      return names.includes('Marcos Sillón 2');
    });
    assert.strictEqual(persistedTeam, true, 'Newly added barber Marcos Sillón 2 must persist in Equipo tab after reload');

    await josePage.click('[aria-label="Cerrar horarios y tarifas"]');
    await new Promise((r) => setTimeout(r, 150));

    // Verify customer QR portal (/r/joseh-barber) renders updated service, price & team member (Step 1 -> Step 2)
    await josePage.goto(`${baseUrl}/r/joseh-barber`, { waitUntil: 'networkidle0' });
    const qrStep1 = await josePage.evaluate((expectedPrice) => {
      const txt = document.body.textContent || '';
      return {
        hasNewService: txt.includes('Masaje Capilar Express'),
        hasNewPrice19: txt.includes('19€'),
        hasUpdatedPrice: txt.includes(`${expectedPrice}€`),
      };
    }, firstPriceMeta.expectedPrice);
    assert.strictEqual(qrStep1.hasNewService && qrStep1.hasNewPrice19, true, 'Public QR portal /r/joseh-barber Step 1 must show newly saved service & 19€ price');
    assert.strictEqual(qrStep1.hasUpdatedPrice, true, 'Public QR portal /r/joseh-barber Step 1 must show incremented service price');

    await josePage.evaluate(() => document.querySelector('[data-testid="booking-next-step"]')?.click());
    await new Promise((r) => setTimeout(r, 180));
    const qrStep2HasMarcos = await josePage.evaluate(() => (document.body.textContent || '').includes('Marcos Sillón 2'));
    assert.strictEqual(qrStep2HasMarcos, true, 'Public QR portal /r/joseh-barber Step 2 must show newly added barber Marcos Sillón 2');

    // Verify Client Create -> Reload -> Edit -> Reload -> Delete (No Resurrection) -> Reload
    await josePage.goto(`${baseUrl}/clients?shop=joseh-barber&pin=2023`, { waitUntil: 'networkidle0' });
    await new Promise((r) => setTimeout(r, 300));
    await josePage.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent.includes('Nuevo Cliente'));
      btn?.click();
    });
    await josePage.waitForSelector('input[placeholder="Ej. Carlos Pérez"]');
    await josePage.click('input[placeholder="Ej. Carlos Pérez"]', { clickCount: 3 });
    await josePage.type('input[placeholder="Ej. Carlos Pérez"]', 'Cliente Persistencia UI');
    await josePage.click('input[type="tel"]', { clickCount: 3 });
    await josePage.type('input[type="tel"]', '612998877');
    await josePage.evaluate(() => {
      const saveBtn = Array.from(document.querySelectorAll('button[type="submit"]')).find((b) =>
        b.textContent.includes('Guardar cliente')
      );
      saveBtn?.click();
    });
    await new Promise((r) => setTimeout(r, 500));

    // Reload /clients & verify client survived
    await josePage.reload({ waitUntil: 'networkidle0' });
    await new Promise((r) => setTimeout(r, 350));
    const clientCreated = await josePage.evaluate(() => document.body.textContent.includes('Cliente Persistencia UI'));
    assert.strictEqual(clientCreated, true, 'Newly created client must survive reload');

    // Verify Mejora #2: Agenda Tactil Autocomplete auto-fills name & phone in 1 tap and persists appointment
    await josePage.goto(`${baseUrl}/?shop=joseh-barber&pin=2023`, { waitUntil: 'networkidle0' });
    await josePage.evaluate(() => {
      const slotBtn = Array.from(document.querySelectorAll('span')).find((s) => s.textContent.trim() === '16:00');
      slotBtn?.parentElement?.parentElement?.click();
    });
    await josePage.waitForSelector('[data-testid="agenda-client-name-input"]');
    await josePage.type('[data-testid="agenda-client-name-input"]', 'Persistencia');
    await josePage.waitForSelector('[data-testid="client-suggestion-item"]');
    await josePage.click('[data-testid="client-suggestion-item"]');
    const filledAgendaFields = await josePage.evaluate(() => ({
      name: document.querySelector('[data-testid="agenda-client-name-input"]')?.value,
      phone: document.querySelector('[data-testid="agenda-client-phone-input"]')?.value,
    }));
    assert.strictEqual(filledAgendaFields.name, 'Cliente Persistencia UI', 'Autocomplete must fill full client name');
    assert.strictEqual(filledAgendaFields.phone, '612998877', 'Autocomplete must fill client WhatsApp phone');
    await josePage.evaluate(() => {
      const saveApt = Array.from(document.querySelectorAll('button')).find((b) =>
        b.textContent.includes('Guardar Cita')
      );
      saveApt?.click();
    });
    await josePage.waitForSelector('[data-testid="whatsapp-confirm-banner"]', { timeout: 4000 });
    const kutzWaCheck = await josePage.evaluate(() => ({
      bannerHref: document.querySelector('[data-testid="send-whatsapp-confirm-link"]')?.getAttribute('href') || '',
      timelineHref: document.querySelector('[data-testid="timeline-wa-btn"]')?.getAttribute('href') || '',
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    }));
    assert.strictEqual(kutzWaCheck.bannerHref.includes('https://wa.me/34612998877'), true, 'WhatsApp confirmation banner must contain client link');
    assert.strictEqual(kutzWaCheck.timelineHref.includes('https://wa.me/'), true, 'Timeline appointment card must have 1-tap WhatsApp link');
    assert.strictEqual(kutzWaCheck.overflow, false, 'WhatsApp banner must keep 0px horizontal overflow');
    await new Promise((r) => setTimeout(r, 350));
    await josePage.reload({ waitUntil: 'networkidle0' });
    await new Promise((r) => setTimeout(r, 350));
    const aptPersisted = await josePage.evaluate(() => document.body.textContent.includes('Cliente Persistencia UI'));
    assert.strictEqual(aptPersisted, true, 'Autocompleted manual appointment must survive browser reload');

    // Return to /clients & open profile to edit + delete
    await josePage.goto(`${baseUrl}/clients?shop=joseh-barber&pin=2023`, { waitUntil: 'networkidle0' });
    await new Promise((r) => setTimeout(r, 300));

    // Open client's profile & edit name
    await josePage.evaluate(() => {
      const openBtn = Array.from(document.querySelectorAll('button')).find((b) =>
        b.textContent.includes('Abrir ficha completa')
      );
      openBtn?.click();
    });
    await josePage.waitForSelector('[data-testid="edit-client-btn"]');
    await josePage.click('[data-testid="edit-client-btn"]');
    await josePage.waitForSelector('input[placeholder="Ej. Carlos Pérez"]');
    await josePage.click('input[placeholder="Ej. Carlos Pérez"]', { clickCount: 3 });
    await josePage.type('input[placeholder="Ej. Carlos Pérez"]', 'Cliente Editado VIP');
    await josePage.evaluate(() => {
      const saveBtn = Array.from(document.querySelectorAll('button[type="submit"]')).find((b) =>
        b.textContent.includes('Guardar cambios')
      );
      saveBtn?.click();
    });
    await new Promise((r) => setTimeout(r, 500));

    // Reload profile & confirm edited name survived
    await josePage.reload({ waitUntil: 'networkidle0' });
    await new Promise((r) => setTimeout(r, 350));
    const clientEdited = await josePage.evaluate(() => document.body.textContent.includes('Cliente Editado VIP'));
    assert.strictEqual(clientEdited, true, 'Edited client name must survive reload');

    // Delete directly via visible header "Eliminar" button -> centered modal -> Confirm -> Reload
    await josePage.waitForSelector('[data-testid="delete-client-header-btn"]');
    await josePage.click('[data-testid="delete-client-header-btn"]');
    await josePage.waitForSelector('[data-testid="delete-client-confirm-modal"]');
    await josePage.click('[data-testid="confirm-delete-client-btn"]');
    await new Promise((r) => setTimeout(r, 500));

    // Reload /clients & verify deleted client stayed deleted (no resurrection!)
    await josePage.reload({ waitUntil: 'networkidle0' });
    await new Promise((r) => setTimeout(r, 350));
    const clientResurrected = await josePage.evaluate(() =>
      document.body.textContent.includes('Cliente Editado VIP') || document.body.textContent.includes('Cliente Persistencia UI')
    );
    assert.strictEqual(clientResurrected, false, 'Deleted client must NOT resurrect after reload');

    // Verify published Marketing Promo renders & is clickable on public portal /r/joseh-barber
    await josePage.goto(`${baseUrl}/r/joseh-barber`, { waitUntil: 'networkidle0' });
    await josePage.waitForSelector('[data-testid="public-marketing-promos"]');
    const pubPromoOk = await josePage.evaluate(() => ({
      overflow: document.documentElement.scrollWidth > window.innerWidth,
      hasBookBtn: Boolean(document.querySelector('[data-testid="public-promo-book-btn"]')),
      hasBoardTitle: (document.querySelector('[data-testid="public-marketing-promos"]')?.textContent || '').includes('Tablón de Ofertas y Promociones'),
      hasLivePill: (document.querySelector('[data-testid="public-marketing-promos"]')?.textContent || '').includes('En directo'),
    }));
    assert.strictEqual(pubPromoOk.overflow, false, 'Public /r/joseh-barber with promo must have 0px overflow');
    assert.strictEqual(pubPromoOk.hasBookBtn && pubPromoOk.hasBoardTitle && pubPromoOk.hasLivePill, true, 'Public /r/joseh-barber must show live Tablón de Ofertas y Promociones with clickable promo button');
    await josePage.click('[data-testid="public-promo-book-btn"]');
    await josePage.waitForSelector('[data-testid="selected-promo-banner"]');

    // Verify phone recognition + remembered number + zero duplicate cards E2E on /r/joseh-barber
    const recognizedSetup = await josePage.evaluate(async () => {
      localStorage.removeItem('kutz_public_client_profile_joseh-barber');
      const r = await fetch('/api/shops/joseh-barber/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-shop-pin': '2023' },
        body: JSON.stringify({
          action: 'upsert_client',
          payload: {
            client: {
              id: 'c-e2e-mat-1',
              name: 'Adrián E2E Matriculado',
              phone: '677 888 999',
              treatment: 'Skin Fade',
            },
          },
        }),
      });
      return r.ok;
    });
    assert.strictEqual(recognizedSetup, true, 'Must register Adrián E2E client on server');

    await josePage.goto(`${baseUrl}/r/joseh-barber`, { waitUntil: 'networkidle0' });
    await josePage.click('[data-testid="booking-next-step"]');
    await new Promise((r) => setTimeout(r, 150));
    await josePage.click('[data-testid="booking-step-3"]');
    await josePage.waitForSelector('[data-testid="public-phone-input"]');
    await josePage.type('[data-testid="public-phone-input"]', '677888999');
    await josePage.waitForSelector('[data-testid="phone-recognized-badge"]', { timeout: 4000 });
    const badgeOk = await josePage.evaluate(() => ({
      text: document.querySelector('[data-testid="phone-recognized-badge"]')?.textContent || '',
      rememberChecked: Boolean(document.querySelector('[data-testid="remember-profile-checkbox"]')?.checked),
      nameVal: document.querySelector('[data-testid="public-name-input"]')?.value || '',
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    }));
    assert.strictEqual(badgeOk.text.includes('Número reconocido'), true, 'Must display recognized phone badge');
    assert.strictEqual(badgeOk.rememberChecked, true, 'Remember-me checkbox must default to checked');
    assert.strictEqual(badgeOk.overflow, false, 'Recognized phone badge must not cause horizontal overflow');

    // Book without typing name (recognized phone fast-track), then approve & check zero duplicates
    await josePage.evaluate(() => {
      const box = document.querySelector('[data-testid="rgpd-booking-section"] input[type="checkbox"]');
      if (box && !box.checked) box.click();
    });
    await josePage.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button[type="submit"]')).find((b) =>
        b.textContent.includes('Confirmar')
      );
      btn?.click();
    });
    await josePage.waitForFunction(
      () => Array.from(document.querySelectorAll('button')).some((b) => b.textContent.includes('Hacer otra reserva')),
      { timeout: 6000 }
    );
    const afterBookState = await josePage.evaluate(() => {
      const againBtn = Array.from(document.querySelectorAll('button')).find((b) =>
        b.textContent.includes('Hacer otra reserva')
      );
      againBtn?.click();
      return Boolean(againBtn);
    });
    assert.strictEqual(afterBookState, true, 'Fast-track booking with recognized phone only must confirm cleanly');
    await new Promise((r) => setTimeout(r, 200));
    await josePage.waitForSelector('[data-testid="returning-client-banner"]');
    const recalledBanner = await josePage.evaluate(() => ({
      banner: document.querySelector('[data-testid="returning-client-banner"]')?.textContent || '',
      hasRepeatBtn: Boolean(document.querySelector('[data-testid="repeat-last-service-btn"]')),
    }));
    assert.strictEqual(recalledBanner.banner.includes('677888999'), true, 'Returning banner must recall phone');
    assert.strictEqual(recalledBanner.hasRepeatBtn, true, 'Returning banner must show 1-tap Repeat Last Service CTA');
    await josePage.click('[data-testid="repeat-last-service-btn"]');
    const jumpedToStep2 = await josePage.evaluate(() => ({
      step1Done: (document.querySelector('[data-testid="booking-step-1"]')?.textContent || '').includes('✓'),
      nextBtnText: document.querySelector('[data-testid="booking-next-step"]')?.textContent || '',
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    }));
    assert.strictEqual(
      jumpedToStep2.step1Done && jumpedToStep2.nextBtnText.includes('Continuar (') && !jumpedToStep2.overflow,
      true,
      `Clicking repeat-last-service-btn must jump directly to Step 2 with 0px overflow (${JSON.stringify(jumpedToStep2)})`
    );

    const syncCheckCount = await josePage.evaluate(async () => {
      const s = await (await fetch('/api/shops/joseh-barber/sync', { headers: { 'x-shop-pin': '2023' } })).json();
      const matches = (s.clients || []).filter((c) => (c.phone || '').replace(/\D/g, '').endsWith('677888999'));
      const apt = (s.appointments || []).find((a) => (a.clientPhone || '').endsWith('677888999'));
      if (apt) {
        await fetch('/api/shops/joseh-barber/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-shop-pin': '2023' },
          body: JSON.stringify({ action: 'approve', payload: { appointmentId: apt.id } }),
        });
      }
      const sAfter = await (await fetch('/api/shops/joseh-barber/sync', { headers: { 'x-shop-pin': '2023' } })).json();
      const matchesAfter = (sAfter.clients || []).filter((c) =>
        (c.phone || '').replace(/\D/g, '').endsWith('677888999')
      );
      return { before: matches.length, after: matchesAfter.length, linkedName: apt?.clientName || '' };
    });
    assert.strictEqual(syncCheckCount.before, 1, 'Expected 1 client card before approve');
    assert.strictEqual(syncCheckCount.after, 1, 'Expected ZERO duplicate client cards after approve');
    assert.strictEqual(syncCheckCount.linkedName, 'Adrián E2E Matriculado', 'Booking must link real client name internally');

    // Verify full client Promo -> Ticket -> My Bookings -> Self-Cancel (>2h) -> Owner Live Alert & Ack E2E
    await josePage.goto(`${baseUrl}/r/joseh-barber`, { waitUntil: 'networkidle0' });
    await josePage.waitForSelector('[data-testid="public-promo-book-btn"]');
    await josePage.click('[data-testid="public-promo-book-btn"]');
    await josePage.waitForSelector('[data-testid="selected-promo-banner"]');
    // Pick >= Mañana date chip so appointment is well beyond 2h cancel cutoff
    await josePage.evaluate(() => {
      const dateButtons = Array.from(document.querySelectorAll('.grid.grid-cols-3.sm\\:grid-cols-6 button'));
      const pick = dateButtons[0]?.textContent?.includes('Hoy') ? dateButtons[1] : dateButtons[0];
      pick?.click();
    });
    await new Promise((r) => setTimeout(r, 150));
    await josePage.click('[data-testid="booking-next-step"]');
    await josePage.waitForSelector('[data-testid="public-phone-input"]');
    await josePage.click('[data-testid="public-phone-input"]', { clickCount: 3 });
    await josePage.type('[data-testid="public-phone-input"]', '655333444');
    await josePage.evaluate(() => {
      const nameEl = document.querySelector('[data-testid="public-name-input"]');
      if (nameEl) {
        nameEl.focus();
      }
      const box = document.querySelector('[data-testid="rgpd-booking-section"] input[type="checkbox"]');
      if (box && !box.checked) box.click();
    });
    await josePage.click('[data-testid="public-name-input"]', { clickCount: 3 });
    await josePage.type('[data-testid="public-name-input"]', 'Lucas SelfCancel');
    await josePage.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button[type="submit"]')).find((b) =>
        b.textContent.includes('Confirmar')
      );
      btn?.click();
    });
    await josePage.waitForSelector('[data-testid="ticket-promo-badge"]', { timeout: 6000 });
    await josePage.evaluate(() => {
      const againBtn = Array.from(document.querySelectorAll('button')).find((b) =>
        b.textContent.includes('Hacer otra reserva')
      );
      againBtn?.click();
    });
    await josePage.waitForSelector('[data-testid="my-bookings-panel"]', { timeout: 5000 });
    const myBookingsVisible = await josePage.evaluate(() => ({
      items: document.querySelectorAll('[data-testid="my-booking-item"]').length,
      hasLucas: (document.querySelector('[data-testid="my-bookings-panel"]')?.textContent || '').includes('Lucas SelfCancel') ||
        (document.querySelector('[data-testid="my-bookings-panel"]')?.textContent || '').includes('Oferta'),
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    }));
    assert.strictEqual(myBookingsVisible.items >= 1 && !myBookingsVisible.overflow, true, `My Bookings panel must list active booking with 0px overflow (${JSON.stringify(myBookingsVisible)})`);

    // Check Owner Live Alert sees pending Promo booking BEFORE client cancels
    await josePage.goto(`${baseUrl}/?shop=joseh-barber&pin=2023`, { waitUntil: 'networkidle0' });
    await josePage.waitForSelector('[data-testid="owner-live-alerts"]', { timeout: 6000 });
    const ownerSawPromoAlert = await josePage.evaluate(() => ({
      text: document.querySelector('[data-testid="owner-live-alerts"]')?.textContent || '',
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    }));
    assert.strictEqual(
      ownerSawPromoAlert.text.includes('OFERTA DEL TABLÓN') && !ownerSawPromoAlert.overflow,
      true,
      `Owner Hub must surface OFERTA DEL TABLÓN live alert with 0px overflow (got: ${ownerSawPromoAlert.text})`
    );

    // Return to public portal and self-cancel
    await josePage.goto(`${baseUrl}/r/joseh-barber`, { waitUntil: 'networkidle0' });
    await josePage.waitForSelector('[data-testid="self-cancel-booking-btn"]', { timeout: 5000 });
    await josePage.click('[data-testid="self-cancel-booking-btn"]');
    await josePage.waitForSelector('[data-testid="confirm-self-cancel-btn"]');
    await josePage.click('[data-testid="confirm-self-cancel-btn"]');
    await josePage.waitForSelector('[data-testid="self-cancel-notice"]', { timeout: 5000 });

    // Owner sees "Hueco liberado" alert and acknowledges it
    await josePage.goto(`${baseUrl}/?shop=joseh-barber&pin=2023`, { waitUntil: 'networkidle0' });
    await josePage.waitForSelector('[data-testid^="cancelled-alert-"]', { timeout: 6000 });
    const ownerCancelText = await josePage.evaluate(
      () => document.querySelector('[data-testid^="cancelled-alert-"]')?.textContent || ''
    );
    assert.strictEqual(ownerCancelText.includes('Hueco liberado'), true, 'Owner must see live Hueco liberado alert after client self-cancellation');
    await josePage.click('[data-testid^="ack-cancel-btn-"]');
    await new Promise((r) => setTimeout(r, 350));
    const cancelledStillVisible = await josePage.evaluate(() => Boolean(document.querySelector('[data-testid^="cancelled-alert-"]')));
    assert.strictEqual(cancelledStillVisible, false, 'Clicking Enterado must acknowledge & dismiss the live cancellation alert');

    // Verify /entrar clean tenant login page on mobile 390x844
    await josePage.goto(`${baseUrl}/entrar`, { waitUntil: 'networkidle0' });
    const entrarCheck = await josePage.evaluate(() => ({
      hasSlug: Boolean(document.querySelector('[data-testid="tenant-slug-input"]')),
      hasPin: Boolean(document.querySelector('[data-testid="tenant-pin-input"]')),
      hasSubmit: Boolean(document.querySelector('[data-testid="tenant-login-submit"]')),
      overflow: document.documentElement.scrollWidth > window.innerWidth
    }));
    assert.strictEqual(entrarCheck.hasSlug && entrarCheck.hasPin && entrarCheck.hasSubmit && !entrarCheck.overflow, true, '/entrar tenant login view must render cleanly with 0px overflow');

    assert.strictEqual(josePageErrors.length, 0, `Expected 0 runtime page/console errors, got: ${JSON.stringify(josePageErrors)}`);

    await josePage.close();
    console.log(`   ✔ PASS: José's Hub has 1 real chair (José), 0€ clean cashier, centered modal (top=${agendaModalMetrics.top}px), AND 100% reload persistence across Horarios, Tarifas, Equipo, Autocompletado, QR Portal & Clientes CRUD (0 runtime errors).`);

    console.log('\n=======================================================================');
    console.log('ALL PUPPETEER MOBILE & MULTI-TENANT EMPIRICAL VERIFICATIONS PASSED!');
    console.log('=======================================================================\n');
  } finally {
    await browser.close();
    server.close();
  }
}

runVerification().catch((err) => {
  console.error('Puppeteer verification failed:', err);
  process.exit(1);
});
