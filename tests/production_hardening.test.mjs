import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from './helpers/testHarness.mjs';
import adminHandler from '../netlify/functions/admin.js';
import syncHandler from '../netlify/functions/sync.js';
import bookingHandler from '../netlify/functions/booking.js';
import { resetMemoryStore, getShopConfig, setShopClients, getShopClients } from '../netlify/functions/lib/blobsClient.js';
import { SYNC_INTERVAL_MS, mergeSyncedClients, dispatchBarberAction, loadLocalShopState, fetchAdminShops } from '../src/lib/syncService.js';
import { dedupeClientsByPhone, upsertClientInList } from '../src/lib/clientDedupe.js';
import { checkPublicClientPhoneStatus, buildAppointmentWhatsAppConfirmationUrl, getShopLocalDateTime, normalizeShopSlug, sanitizeSlugInput } from '../src/lib/shopUtils.js';
import { generateQrDataUrl } from '../src/lib/qrGenerator.js';
import {
  MARKETING_TEMPLATES,
  getCanvasDimensions,
  getClientMarketingPhotos,
  buildMarketingCaption,
  buildPromoBookingLink,
  buildMarketingFilename,
} from '../src/lib/marketingStudioUtils.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

function walkJsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkJsFiles(full));
    else if (/\.(js|jsx|ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

// Minimal valid 1x1 PNG base64
const SAMPLE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

export function registerProductionHardeningTests(runner) {
  runner.describe('Production Hardening (Auth, Owner PIN, Media Offload, 304 ETag, 14-Day Backups)', () => {
    runner.it('H1: Zero hardcoded Super-Admin keys exist anywhere in src/', () => {
      const files = walkJsFiles(path.join(projectRoot, 'src'));
      const banned = [
        'kutz-superadmin-2026',
        'kutz-master-secret-2026',
        'kutz-super-admin-2026',
        'kutz_super_admin_secret_2026',
        'lumina-beauty-admin-2026',
      ];
      for (const f of files) {
        const text = fs.readFileSync(f, 'utf8');
        for (const token of banned) {
          expect(text.includes(token)).toBe(false);
        }
      }
    });

    runner.it('H2: Production admin.js requires ADMIN_SECRET (503 if unset, 401 legacy keys, 429 rate-limit, omits PIN on GET)', async () => {
      resetMemoryStore();
      const prevContext = process.env.CONTEXT;
      const prevSecret = process.env.ADMIN_SECRET;
      try {
        process.env.CONTEXT = 'production';
        delete process.env.ADMIN_SECRET;

        const r503 = await adminHandler(
          new Request('http://localhost/api/admin/shops', {
            headers: { 'x-admin-key': 'kutz-superadmin-2026', 'x-forwarded-for': '203.0.113.10' },
          }),
          {}
        );
        expect(r503.status).toBe(503);

        process.env.ADMIN_SECRET = 'kutz_test_prod_secret_987654';
        for (let i = 0; i < 5; i++) {
          const r401 = await adminHandler(
            new Request('http://localhost/api/admin/shops', {
              headers: { 'x-admin-key': 'kutz-superadmin-2026', 'x-forwarded-for': '203.0.113.10' },
            }),
            {}
          );
          expect(r401.status).toBe(i === 4 ? 429 : 401);
        }
        const r429 = await adminHandler(
          new Request('http://localhost/api/admin/shops', {
            headers: { 'x-admin-key': 'kutz_test_prod_secret_987654', 'x-forwarded-for': '203.0.113.10' },
          }),
          {}
        );
        expect(r429.status).toBe(429);

        const r200 = await adminHandler(
          new Request('http://localhost/api/admin/shops', {
            headers: { 'x-admin-key': 'kutz_test_prod_secret_987654', 'x-forwarded-for': '203.0.113.11' },
          }),
          {}
        );
        expect(r200.status).toBe(200);
        const data = await r200.json();
        expect(data.shops.length > 0).toBe(true);
        expect(data.shops[0].pin).toBeUndefined();
        expect(data.shops[0].ownerPin).toBeUndefined();
        expect(data.shops[0].hasPin).toBe(true);
      } finally {
        if (prevContext === undefined) delete process.env.CONTEXT;
        else process.env.CONTEXT = prevContext;
        if (prevSecret === undefined) delete process.env.ADMIN_SECRET;
        else process.env.ADMIN_SECRET = prevSecret;
      }
    });

    runner.it('H3: Owner PIN verification, custom ownerPin separation & 429 lockout on sync.js', async () => {
      resetMemoryStore();
      await getShopConfig('joseh-barber');
      const slug = 'joseh-barber';

      // Default falls back to shop pin (2023)
      const okDefault = await syncHandler(
        new Request(`http://localhost/api/shops/${slug}/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-shop-pin': '2023', 'x-forwarded-for': '198.51.100.1' },
          body: JSON.stringify({ action: 'verify_owner_pin', payload: { ownerPin: '2023' } }),
        }),
        { params: { shopSlug: slug } }
      );
      expect(okDefault.status).toBe(200);

      // Update to distinct ownerPin 8899
      const updRes = await syncHandler(
        new Request(`http://localhost/api/shops/${slug}/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-shop-pin': '2023', 'x-forwarded-for': '198.51.100.1' },
          body: JSON.stringify({ action: 'update_owner_pin', payload: { currentOwnerPin: '2023', newOwnerPin: '8899' } }),
        }),
        { params: { shopSlug: slug } }
      );
      expect(updRes.status).toBe(200);

      // Staff PIN 2023 must now be rejected for Cash Box
      const staffDenied = await syncHandler(
        new Request(`http://localhost/api/shops/${slug}/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-shop-pin': '2023', 'x-forwarded-for': '198.51.100.2' },
          body: JSON.stringify({ action: 'verify_owner_pin', payload: { ownerPin: '2023' } }),
        }),
        { params: { shopSlug: slug } }
      );
      expect(staffDenied.status).toBe(401);

      // Owner PIN 8899 passes & GET /sync never exposes ownerPin plaintext
      const ownerOk = await syncHandler(
        new Request(`http://localhost/api/shops/${slug}/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-shop-pin': '2023', 'x-forwarded-for': '198.51.100.2' },
          body: JSON.stringify({ action: 'verify_owner_pin', payload: { ownerPin: '8899' } }),
        }),
        { params: { shopSlug: slug } }
      );
      expect(ownerOk.status).toBe(200);

      const getSync = await (
        await syncHandler(
          new Request(`http://localhost/api/shops/${slug}/sync`, { headers: { 'x-shop-pin': '2023' } }),
          { params: { shopSlug: slug } }
        )
      ).json();
      expect(getSync.config.pin).toBeUndefined();
      expect(getSync.config.ownerPin).toBeUndefined();
      expect(getSync.config.hasOwnerPin).toBe(true);

      // Brute-force lockout on verify_owner_pin (5 bad tries -> 429)
      for (let i = 0; i < 5; i++) {
        const res = await syncHandler(
          new Request(`http://localhost/api/shops/${slug}/sync`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-shop-pin': '2023', 'x-forwarded-for': '198.51.100.9' },
            body: JSON.stringify({ action: 'verify_owner_pin', payload: { ownerPin: '0000' } }),
          }),
          { params: { shopSlug: slug } }
        );
        expect(res.status).toBe(i === 4 ? 429 : 401);
      }
    });

    runner.it('H4: Base64 photo offloaded to signed /media/:id?sig=... and physically deleted under RGPD Art. 17', async () => {
      resetMemoryStore();
      await getShopConfig('joseh-barber');
      const slug = 'joseh-barber';

      const upRes = await syncHandler(
        new Request(`http://localhost/api/shops/${slug}/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-shop-pin': '2023' },
          body: JSON.stringify({
            action: 'upsert_client',
            payload: {
              client: {
                id: 'c-photo-1',
                name: 'Lucas Foto',
                phone: '611000222',
                photo: `data:image/png;base64,${SAMPLE_PNG_BASE64}`,
              },
            },
          }),
        }),
        { params: { shopSlug: slug } }
      );
      expect(upRes.status).toBe(200);
      const upData = await upRes.json();
      const signedUrl = upData.client.photo;
      expect(signedUrl.startsWith(`/api/shops/${slug}/media/`)).toBe(true);
      expect(signedUrl.includes('?sig=')).toBe(true);

      // Valid signed request -> 200 image/png
      const mediaOk = await syncHandler(new Request(`http://localhost${signedUrl}`), {});
      expect(mediaOk.status).toBe(200);
      expect(mediaOk.headers.get('content-type')).toBe('image/png');

      // Tampered sig -> 403
      const badUrl = signedUrl.replace(/sig=[a-f0-9]+/i, 'sig=deadbeef00000000');
      const mediaBad = await syncHandler(new Request(`http://localhost${badUrl}`), {});
      expect(mediaBad.status).toBe(403);

      // Delete client -> physical blob erasure -> 404
      const delRes = await syncHandler(
        new Request(`http://localhost/api/shops/${slug}/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-shop-pin': '2023' },
          body: JSON.stringify({ action: 'delete_client', payload: { clientId: 'c-photo-1' } }),
        }),
        { params: { shopSlug: slug } }
      );
      expect(delRes.status).toBe(200);

      const mediaGone = await syncHandler(new Request(`http://localhost${signedUrl}`), {});
      expect(mediaGone.status).toBe(404);
    });

    runner.it('H5: GET /sync returns ETag, responds 304 Not Modified on If-None-Match, and invalidates after mutation', async () => {
      resetMemoryStore();
      await getShopConfig('joseh-barber');
      const slug = 'joseh-barber';

      // Initial mutation sets monotonic version & creates daily backup
      await syncHandler(
        new Request(`http://localhost/api/shops/${slug}/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-shop-pin': '2023' },
          body: JSON.stringify({
            action: 'upsert_client',
            payload: { client: { id: 'c-etag-1', name: 'ETag Client', phone: '622333444' } },
          }),
        }),
        { params: { shopSlug: slug } }
      );

      const r1 = await syncHandler(
        new Request(`http://localhost/api/shops/${slug}/sync`, { headers: { 'x-shop-pin': '2023' } }),
        { params: { shopSlug: slug } }
      );
      expect(r1.status).toBe(200);
      const etag1 = r1.headers.get('etag');
      expect(Boolean(etag1)).toBe(true);

      const r304 = await syncHandler(
        new Request(`http://localhost/api/shops/${slug}/sync`, {
          headers: { 'x-shop-pin': '2023', 'If-None-Match': etag1 },
        }),
        { params: { shopSlug: slug } }
      );
      expect(r304.status).toBe(304);

      // Mutate -> ETag changes -> old If-None-Match gets 200
      await syncHandler(
        new Request(`http://localhost/api/shops/${slug}/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-shop-pin': '2023' },
          body: JSON.stringify({
            action: 'record_sale',
            payload: { sale: { id: 'sale-etag-1', amount: 20, method: 'cash' } },
          }),
        }),
        { params: { shopSlug: slug } }
      );

      const r2 = await syncHandler(
        new Request(`http://localhost/api/shops/${slug}/sync`, {
          headers: { 'x-shop-pin': '2023', 'If-None-Match': etag1 },
        }),
        { params: { shopSlug: slug } }
      );
      expect(r2.status).toBe(200);
      expect(r2.headers.get('etag') !== etag1).toBe(true);
    });

    runner.it('H6: Daily cloud snapshots list + restore (Owner PIN required) & /entrar route exists in App.jsx', async () => {
      resetMemoryStore();
      await getShopConfig('joseh-barber');
      const slug = 'joseh-barber';

      // Create client (automatically creates today snapshot)
      await syncHandler(
        new Request(`http://localhost/api/shops/${slug}/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-shop-pin': '2023' },
          body: JSON.stringify({
            action: 'upsert_client',
            payload: { client: { id: 'c-bk-1', name: 'Cliente Backup', phone: '655444333' } },
          }),
        }),
        { params: { shopSlug: slug } }
      );

      // Unauthenticated list_backups rejected
      const listBad = await syncHandler(
        new Request(`http://localhost/api/shops/${slug}/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-shop-pin': '2023' },
          body: JSON.stringify({ action: 'list_backups', payload: { ownerPin: '9999' } }),
        }),
        { params: { shopSlug: slug } }
      );
      expect(listBad.status).toBe(401);

      const listOk = await syncHandler(
        new Request(`http://localhost/api/shops/${slug}/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-shop-pin': '2023' },
          body: JSON.stringify({ action: 'list_backups', payload: { ownerPin: '2023' } }),
        }),
        { params: { shopSlug: slug } }
      );
      expect(listOk.status).toBe(200);
      const listData = await listOk.json();
      expect(listData.backups.length >= 1).toBe(true);
      const todayKey = listData.backups[0].date;

      // Delete client
      await syncHandler(
        new Request(`http://localhost/api/shops/${slug}/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-shop-pin': '2023' },
          body: JSON.stringify({ action: 'delete_client', payload: { clientId: 'c-bk-1' } }),
        }),
        { params: { shopSlug: slug } }
      );

      // Restore backup -> client comes back!
      const restOk = await syncHandler(
        new Request(`http://localhost/api/shops/${slug}/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-shop-pin': '2023' },
          body: JSON.stringify({ action: 'restore_backup', payload: { ownerPin: '2023', date: todayKey } }),
        }),
        { params: { shopSlug: slug } }
      );
      expect(restOk.status).toBe(200);

      const afterSync = await (
        await syncHandler(
          new Request(`http://localhost/api/shops/${slug}/sync`, { headers: { 'x-shop-pin': '2023' } }),
          { params: { shopSlug: slug } }
        )
      ).json();
      expect(afterSync.clients.some((c) => c.id === 'c-bk-1')).toBe(true);

      // Verify /entrar route exists in App.jsx
      const appText = fs.readFileSync(path.join(projectRoot, 'src/App.jsx'), 'utf8');
      expect(appText.includes('/entrar')).toBe(true);
    });

    runner.it('H7: Estudio Marketing 9:16 templates, dimensions, RGPD photo consent & clean public booking URLs (ZERO PIN/?shop leaks)', () => {
      expect(MARKETING_TEMPLATES.map((t) => t.id)).toEqual(['before_after', 'bono_promo', 'free_slot']);
      expect(getCanvasDimensions('story')).toEqual({ width: 1080, height: 1920 });
      expect(getCanvasDimensions('post')).toEqual({ width: 1080, height: 1080 });

      const shop = { slug: 'joseh-barber', name: "CM Salón D’ Campodónico", pin: '2023', instagramBarber: 'joseh_barber.style' };
      for (const tpl of ['before_after', 'bono_promo', 'free_slot']) {
        const caption = buildMarketingCaption({
          templateId: tpl,
          shop,
          shopSlug: 'joseh-barber',
          origin: 'https://luminadesk-gary.netlify.app',
          data: { title: 'Bono 4 Cortes VIP', price: '65€', slotLabel: 'HOY · 17:30', serviceName: 'Skin Fade' },
        });
        expect(caption.includes('https://luminadesk-gary.netlify.app/r/joseh-barber')).toBe(true);
        expect(caption.includes('?shop=')).toBe(false);
        expect(caption.includes('2023')).toBe(false);
      }

      const consented = getClientMarketingPhotos({
        id: 'c1',
        rgpdConsent: { photosMarketing: true },
        treatments: [{ service: 'Skin Fade', photos: { before: 'data:image/png;base64,AAA', after: 'data:image/png;base64,BBB' } }],
      });
      expect(consented.hasMarketingConsent).toBe(true);
      expect(consented.hasAnyPhoto).toBe(true);
      expect(consented.afterUrl).toBe('data:image/png;base64,BBB');

      const notConsented = getClientMarketingPhotos({ id: 'c2', photo: 'data:image/png;base64,CCC' });
      expect(notConsented.hasMarketingConsent).toBe(false);
      expect(notConsented.afterUrl).toBe('data:image/png;base64,CCC');

      expect(buildMarketingFilename('bono_promo', 'story', 'joseh-barber')).toBe('joseh-barber-bono_promo-9x16.png');
      expect(buildMarketingFilename('free_slot', 'post', 'joseh-barber')).toBe('joseh-barber-free_slot-1x1.png');
      expect(buildPromoBookingLink('joseh-barber', 'promo-1', 'https://luminadesk-gary.netlify.app')).toBe(
        'https://luminadesk-gary.netlify.app/r/joseh-barber?promo=promo-1'
      );
      expect(SYNC_INTERVAL_MS).toBe(60000);
    });

    runner.it('H8: Marketing Promos with photo offload to signed Blobs, expose in /public-state & clean up on removal', async () => {
      resetMemoryStore();
      const slug = 'joseh-barber';
      await getShopConfig(slug);

      const pubRes = await syncHandler(
        new Request(`http://localhost/api/shops/${slug}/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-shop-pin': '2023' },
          body: JSON.stringify({
            action: 'update_shop_schedule',
            payload: {
              marketingPromos: [
                {
                  id: 'promo-wax-1',
                  title: 'Cera Mate + Corte VIP',
                  price: '28€',
                  detail: 'Incluye cera de peinado profesional',
                  imageUrl: `data:image/png;base64,${SAMPLE_PNG_BASE64}`,
                  active: true,
                },
              ],
            },
          }),
        }),
        { params: { shopSlug: slug } }
      );
      expect(pubRes.status).toBe(200);
      const pubData = await pubRes.json();
      const savedPromo = pubData.config.marketingPromos[0];
      expect(savedPromo.imageUrl.startsWith(`/api/shops/${slug}/media/`)).toBe(true);
      expect(savedPromo.imageUrl.includes('?sig=')).toBe(true);

      const imgOk = await syncHandler(new Request(`http://localhost${savedPromo.imageUrl}`), {});
      expect(imgOk.status).toBe(200);

      const publicStateRes = await bookingHandler(
        new Request(`http://localhost/api/shops/${slug}/public-state`),
        { params: { shopSlug: slug } }
      );
      expect(publicStateRes.status).toBe(200);
      const publicState = await publicStateRes.json();
      expect(publicState.shop.marketingPromos.length).toBe(1);
      expect(publicState.shop.marketingPromos[0].title).toBe('Cera Mate + Corte VIP');

      // Remove promo -> orphaned blob erased -> 404
      await syncHandler(
        new Request(`http://localhost/api/shops/${slug}/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-shop-pin': '2023' },
          body: JSON.stringify({ action: 'update_shop_schedule', payload: { marketingPromos: [] } }),
        }),
        { params: { shopSlug: slug } }
      );
      const imgGone = await syncHandler(new Request(`http://localhost${savedPromo.imageUrl}`), {});
      expect(imgGone.status).toBe(404);
    });

    runner.it('H9: Deduplicates clients by normalized 9-digit phone across upsert_client, merge, and repeated approves', async () => {
      resetMemoryStore();
      const slug = 'joseh-barber';
      await getShopConfig(slug);
      await setShopClients(slug, [
        {
          id: 'c-orig-1',
          name: 'Carlos Matriculado',
          phone: '+34 611 222 333',
          treatment: 'Skin Fade',
          bonos: [{ id: 'bono-1', name: 'Bono 5 Cortes', totalSessions: 5, usedSessions: 2 }],
          treatments: [{ id: 'tr-1', name: 'Skin Fade', timestamp: 1700000000000, formula: '#000' }],
        },
      ]);

      // Upsert with different ID + same 9 digits must merge into canonical card c-orig-1
      const upsertRes = await syncHandler(
        new Request(`http://localhost/api/shops/${slug}/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-shop-pin': '2023' },
          body: JSON.stringify({
            action: 'upsert_client',
            payload: {
              client: {
                id: 'c-temp-dup',
                name: 'Carlos',
                phone: '611-222-333',
                treatments: [{ id: 'tr-2', name: 'Barba', timestamp: 1700001000000, formula: 'Navaja' }],
              },
            },
          }),
        }),
        { params: { shopSlug: slug } }
      );
      expect(upsertRes.status).toBe(200);
      const upsertData = await upsertRes.json();
      expect(upsertData.merged).toBe(true);
      expect(upsertData.client.id).toBe('c-orig-1');
      expect(upsertData.client.bonos.length).toBe(1);
      expect(upsertData.client.treatments.length).toBe(2);

      const stored = await getShopClients(slug);
      expect(stored.length).toBe(1);

      // Frontend helpers must collapse existing or race-condition duplicates
      const frontCollapsed = dedupeClientsByPhone([
        { id: 'c-orig-1', name: 'Carlos Matriculado', phone: '611 222 333', treatments: [{ id: 't1', timestamp: 1 }] },
        { id: 'c-qr-999', name: 'Carlos', phone: '+34611222333', treatments: [{ id: 't2', timestamp: 2 }] },
      ]);
      expect(frontCollapsed.length).toBe(1);
      expect(frontCollapsed[0].id).toBe('c-orig-1');
      expect(frontCollapsed[0].treatments.length).toBe(2);

      const mergedClientList = mergeSyncedClients(frontCollapsed, [
        { id: 'c-local-dup', name: 'Carlos', phone: '611222333', updatedAt: Date.now() },
      ]);
      expect(mergedClientList.length).toBe(1);

      const { list: afterUpsert } = upsertClientInList(frontCollapsed, { id: 'c-new-id', name: 'Carlos', phone: '611 222 333' });
      expect(afterUpsert.length).toBe(1);

      // Multiple public bookings + approves link directly to c-orig-1 without creating duplicate cards
      const book1 = await bookingHandler(
        new Request(`http://localhost/api/shops/${slug}/booking`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'appointment',
            clientName: 'Carlos Matriculado',
            clientPhone: '611 222 333',
            date: '2026-12-21',
            timeSlot: '10:00',
            rgpdConsent: { acceptedPrivacy: true },
          }),
        }),
        { params: { shopSlug: slug } }
      );
      expect(book1.status).toBe(201);
      const book1Data = await book1.json();

      const approve1 = await syncHandler(
        new Request(`http://localhost/api/shops/${slug}/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-shop-pin': '2023' },
          body: JSON.stringify({ action: 'approve', payload: { appointmentId: book1Data.bookingId } }),
        }),
        { params: { shopSlug: slug } }
      );
      expect(approve1.status).toBe(200);
      const approve1Data = await approve1.json();
      expect(approve1Data.matchedClient.id).toBe('c-orig-1');
      expect((await getShopClients(slug)).length).toBe(1);
    });

    runner.it('H10: RGPD-safe /client-status recognizes phone without leaking PII and allows phone-only returning booking', async () => {
      resetMemoryStore();
      const slug = 'joseh-barber';
      await getShopConfig(slug);
      await setShopClients(slug, [
        {
          id: 'c-mat-1',
          name: 'Sergio Privado VIP',
          phone: '644 555 666',
          bonos: [{ id: 'b-1', name: 'Bono 4 Cortes', totalSessions: 4, usedSessions: 1 }],
        },
      ]);

      const checkKnown = await checkPublicClientPhoneStatus(
        slug,
        '+34 644-555-666',
        (url, init) => bookingHandler(new Request(`http://localhost${url}`, init), { params: { shopSlug: slug } })
      );
      expect(checkKnown.recognized).toBe(true);
      expect(checkKnown.hasActiveBono).toBe(true);

      // Raw HTTP check verifies ZERO PII leaves endpoint
      const rawRes = await bookingHandler(
        new Request(`http://localhost/api/shops/${slug}/client-status`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone: '644555666' }),
        }),
        { params: { shopSlug: slug } }
      );
      const rawText = await rawRes.text();
      expect(rawText.includes('Sergio')).toBe(false);
      expect(rawText.includes('c-mat-1')).toBe(false);
      expect(rawText.includes('644')).toBe(false);

      const checkUnknown = await checkPublicClientPhoneStatus(
        slug,
        '699 111 222',
        (url, init) => bookingHandler(new Request(`http://localhost${url}`, init), { params: { shopSlug: slug } })
      );
      expect(checkUnknown.recognized).toBe(false);

      // Returning phone-only booking (blank clientName) succeeds and masks PII in public response
      const fastBook = await bookingHandler(
        new Request(`http://localhost/api/shops/${slug}/booking`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'appointment',
            clientName: '',
            clientPhone: '644555666',
            date: '2026-12-21',
            timeSlot: '11:00',
            rgpdConsent: { acceptedPrivacy: true },
          }),
        }),
        { params: { shopSlug: slug } }
      );
      expect(fastBook.status).toBe(201);
      const fastText = await fastBook.text();
      expect(fastText.includes('Sergio Privado VIP')).toBe(false);
      expect(fastText.includes('c-mat-1')).toBe(false);

      // Unknown phone with blank name must still fail 422
      const badBook = await bookingHandler(
        new Request(`http://localhost/api/shops/${slug}/booking`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'appointment',
            clientName: '',
            clientPhone: '699111222',
            date: '2026-12-21',
            timeSlot: '12:00',
            rgpdConsent: { acceptedPrivacy: true },
          }),
        }),
        { params: { shopSlug: slug } }
      );
      expect(badBook.status).toBe(422);

      // Barber sync sees real matched name and linked matchedClientId
      const syncGet = await syncHandler(
        new Request(`http://localhost/api/shops/${slug}/sync`, {
          headers: { 'x-shop-pin': '2023' },
        }),
        { params: { shopSlug: slug } }
      );
      const syncData = await syncGet.json();
      expect(syncData.appointments.length).toBe(1);
      expect(syncData.appointments[0].clientName).toBe('Sergio Privado VIP');
      expect(syncData.appointments[0].matchedClientId).toBe('c-mat-1');
    });

    runner.it('H11: buildAppointmentWhatsAppConfirmationUrl formats 1-tap WhatsApp confirmation link cleanly', () => {
      const url = buildAppointmentWhatsAppConfirmationUrl({
        shop: { slug: 'joseh-barber', name: "CM Salón D’ Campodónico", address: 'Av. Alcalde Ginés 2' },
        shopSlug: 'joseh-barber',
        clientName: 'Carlos Pérez',
        phone: '611 222 333',
        serviceName: 'Skin Fade',
        date: '2026-12-21',
        timeSlot: '11:30',
        barberName: 'José',
        origin: 'https://luminadesk-gary.netlify.app',
      });
      expect(url.startsWith('https://wa.me/34611222333?text=')).toBe(true);
      const decoded = decodeURIComponent(url.split('?text=')[1]);
      expect(decoded.includes('CONFIRMADA')).toBe(true);
      expect(decoded.includes('11:30')).toBe(true);
      expect(decoded.includes('Skin Fade')).toBe(true);
      expect(decoded.includes('https://luminadesk-gary.netlify.app/r/joseh-barber')).toBe(true);
      expect(decoded.includes('2023')).toBe(false);
    });

    runner.it('H12: Booksy-style 15m/45m interval slots open exact remainder (10:45 after 45m) & release early on finish', async () => {
      resetMemoryStore();
      const slug = 'joseh-barber';
      await getShopConfig(slug);

      // Set Booksy 15-min interval via schedule update
      await syncHandler(
        new Request(`http://localhost/api/shops/${slug}/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-shop-pin': '2023' },
          body: JSON.stringify({
            action: 'update_shop_schedule',
            payload: { schedule: { workDays: [1, 2, 3, 4, 5, 6], openTime: '10:00', closeTime: '18:00', slotMinutes: 15 } },
          }),
        }),
        { params: { shopSlug: slug } }
      );

      // Book 45m at 10:00 -> occupies 10:00..10:45
      const bRes = await bookingHandler(
        new Request(`http://localhost/api/shops/${slug}/booking`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'appointment',
            clientName: 'Marcos Booksy',
            clientPhone: '611 999 000',
            date: '2026-12-21',
            timeSlot: '10:00',
            durationMinutes: 45,
            rgpdConsent: { acceptedPrivacy: true },
          }),
        }),
        { params: { shopSlug: slug } }
      );
      expect(bRes.status).toBe(201);
      const bData = await bRes.json();

      const pubDuring = await (
        await bookingHandler(
          new Request(`http://localhost/api/shops/${slug}/public-state?date=2026-12-21&durationMinutes=30`),
          { params: { shopSlug: slug } }
        )
      ).json();
      expect(pubDuring.availability.find((s) => s.time === '10:30')?.available).toBe(false);
      expect(pubDuring.availability.find((s) => s.time === '10:45')?.available).toBe(true);

      // Finishing early releases 10:00/10:15/10:30 immediately
      await syncHandler(
        new Request(`http://localhost/api/shops/${slug}/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-shop-pin': '2023' },
          body: JSON.stringify({
            action: 'finish',
            payload: { appointmentId: bData.bookingId, serviceName: 'Corte', skipClientAppend: true },
          }),
        }),
        { params: { shopSlug: slug } }
      );

      const pubAfterFinish = await (
        await bookingHandler(
          new Request(`http://localhost/api/shops/${slug}/public-state?date=2026-12-21&durationMinutes=30`),
          { params: { shopSlug: slug } }
        )
      ).json();
      expect(pubAfterFinish.availability.find((s) => s.time === '10:30')?.available).toBe(true);
    });

    runner.it('H13: dispatchBarberAction update_shop_schedule persists marketingPromos locally & returns signed config for public-state', async () => {
      resetMemoryStore();
      const slug = 'joseh-barber';
      await getShopConfig(slug);
      const memStorage = (() => {
        const m = new Map();
        return {
          getItem: (k) => (m.has(k) ? m.get(k) : null),
          setItem: (k, v) => m.set(k, String(v)),
          removeItem: (k) => m.delete(k),
        };
      })();

      const promo = {
        id: 'promo-sync-1',
        title: 'Bono Black + Barba',
        price: '39€',
        detail: 'Válido este mes',
        cta: 'Reservar',
        imageUrl: `data:image/png;base64,${SAMPLE_PNG_BASE64}`,
        active: true,
      };
      const res = await dispatchBarberAction(
        slug,
        'update_shop_schedule',
        { marketingPromos: [promo] },
        '2023',
        (url, init) => syncHandler(new Request(`http://localhost${url}`, init), { params: { shopSlug: slug } }),
        memStorage
      );
      expect(res.remoteSynced).toBe(true);
      expect(res.serverData?.config?.marketingPromos?.length).toBe(1);
      expect(res.serverData.config.marketingPromos[0].imageUrl.includes('/api/shops/joseh-barber/media/')).toBe(true);
      expect(loadLocalShopState(slug, memStorage)?.config?.marketingPromos?.length).toBe(1);

      const pubRes = await bookingHandler(
        new Request(`http://localhost/api/shops/${slug}/public-state`),
        { params: { shopSlug: slug } }
      );
      const pubJson = await pubRes.json();
      expect(pubJson.shop.marketingPromos.length).toBe(1);
      expect(pubJson.shop.marketingPromos[0].title).toBe('Bono Black + Barba');
    });

    runner.it('H14: End-to-end Promo traceability, RGPD-safe lookup, 2h self-cancel guard, slot release & Owner live cancel ack', async () => {
      resetMemoryStore();
      const slug = 'joseh-barber';
      const shop = await getShopConfig(slug);

      // Open all days 00:00..23:59 at 15-min intervals so dynamic relative times always fit
      await syncHandler(
        new Request(`http://localhost/api/shops/${slug}/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-shop-pin': '2023' },
          body: JSON.stringify({
            action: 'update_shop_schedule',
            payload: {
              schedule: {
                workDays: [0, 1, 2, 3, 4, 5, 6],
                openTime: '00:00',
                closeTime: '23:59',
                slotMinutes: 15,
                // Per-day hours override openTime/closeTime, so pin them too (test must not depend on time of day)
                hoursByDay: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [String(d), { openTime: '00:00', closeTime: '23:59' }])),
              },
            },
          }),
        }),
        { params: { shopSlug: slug } }
      );

      // 1. Public-state exposes default 120 min cancellation minimum notice
      const pubInit = await (
        await bookingHandler(
          new Request(`http://localhost/api/shops/${slug}/public-state`),
          { params: { shopSlug: slug } }
        )
      ).json();
      expect(pubInit.shop?.cancelMinMinutes).toBe(120);

      // 2. Book +48h ahead with a Tablón Bono Promo -> stores promo, returns bookingCode & cancelToken
      const futureIso = getShopLocalDateTime(shop, new Date(Date.now() + 48 * 60 * 60 * 1000)).isoDate;
      const bFutureRes = await bookingHandler(
        new Request(`http://localhost/api/shops/${slug}/booking`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'appointment',
            clientName: 'Diego Bono',
            clientPhone: '655 111 222',
            date: futureIso,
            timeSlot: '12:00',
            durationMinutes: 30,
            serviceName: 'Skin Fade',
            notes: 'Promo / Producto: Bono Black 4 Cortes (50€)',
            promo: { id: 'promo-bono-4', title: 'Bono Black 4 Cortes', price: '50€' },
            rgpdConsent: { acceptedPrivacy: true },
          }),
        }),
        { params: { shopSlug: slug } }
      );
      expect(bFutureRes.status).toBe(201);
      const bFuture = await bFutureRes.json();
      expect(Boolean(bFuture.bookingCode && bFuture.bookingCode.length === 6)).toBe(true);
      expect(Boolean(bFuture.cancelToken && bFuture.cancelToken.length >= 12)).toBe(true);
      expect(bFuture.promo?.title).toBe('Bono Black 4 Cortes');

      // 3. RGPD privacy: lookup with phone alone (no bookingCode / tokens) returns empty
      const phoneOnlyLookup = await (
        await bookingHandler(
          new Request(`http://localhost/api/shops/${slug}/booking`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ type: 'lookup_my_bookings', phone: '655 111 222' }),
          }),
          { params: { shopSlug: slug } }
        )
      ).json();
      expect(phoneOnlyLookup.bookings.length).toBe(0);

      // Lookup by token AND by (phone + bookingCode) return active appointment without exposing cancelToken
      const tokenLookup = await (
        await bookingHandler(
          new Request(`http://localhost/api/shops/${slug}/booking`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ type: 'lookup_my_bookings', tokens: [bFuture.cancelToken] }),
          }),
          { params: { shopSlug: slug } }
        )
      ).json();
      expect(tokenLookup.bookings.length).toBe(1);
      expect(tokenLookup.bookings[0].canSelfCancel).toBe(true);
      expect(tokenLookup.bookings[0].promo?.title).toBe('Bono Black 4 Cortes');
      expect(tokenLookup.bookings[0].cancelToken).toBe(undefined);

      const codeLookup = await (
        await bookingHandler(
          new Request(`http://localhost/api/shops/${slug}/booking`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              type: 'lookup_my_bookings',
              phone: '655111222',
              bookingCode: bFuture.bookingCode,
            }),
          }),
          { params: { shopSlug: slug } }
        )
      ).json();
      expect(codeLookup.bookings.length).toBe(1);

      // 4. Approve attaches promo bono + note on client card and includes offer in WhatsApp confirmation
      const approveRes = await syncHandler(
        new Request(`http://localhost/api/shops/${slug}/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-shop-pin': '2023' },
          body: JSON.stringify({ action: 'approve', payload: { appointmentId: bFuture.bookingId } }),
        }),
        { params: { shopSlug: slug } }
      );
      expect(approveRes.status).toBe(200);
      const approveJson = await approveRes.json();
      expect(approveJson.matchedClient?.bonos?.some((b) => String(b.name).includes('Bono Black 4 Cortes'))).toBe(true);
      expect(decodeURIComponent(approveJson.whatsappUrl || '').includes('Bono Black 4 Cortes')).toBe(true);

      // GET /sync must never leak cancelToken back to dashboard state
      const syncGet = await (
        await syncHandler(
          new Request(`http://localhost/api/shops/${slug}/sync`, { headers: { 'x-shop-pin': '2023' } }),
          { params: { shopSlug: slug } }
        )
      ).json();
      expect(syncGet.appointments.some((a) => Boolean(a.cancelToken))).toBe(false);

      // 5. Client self-cancellations >= 120 min succeed, free the slot immediately, and notify owner
      const cancelOkRes = await bookingHandler(
        new Request(`http://localhost/api/shops/${slug}/booking`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'cancel_booking',
            bookingId: bFuture.bookingId,
            cancelToken: bFuture.cancelToken,
          }),
        }),
        { params: { shopSlug: slug } }
      );
      expect(cancelOkRes.status).toBe(200);
      const cancelOkJson = await cancelOkRes.json();
      expect(cancelOkJson.cancelledBy).toBe('client');

      const pubAfterCancel = await (
        await bookingHandler(
          new Request(`http://localhost/api/shops/${slug}/public-state?date=${futureIso}&durationMinutes=30`),
          { params: { shopSlug: slug } }
        )
      ).json();
      expect(pubAfterCancel.availability.find((s) => s.time === '12:00')?.available).toBe(true);

      // Owner ack_cancel clears alert flag
      const syncBeforeAck = await (
        await syncHandler(
          new Request(`http://localhost/api/shops/${slug}/sync`, { headers: { 'x-shop-pin': '2023' } }),
          { params: { shopSlug: slug } }
        )
      ).json();
      const cancelledApt = syncBeforeAck.appointments.find((a) => a.id === bFuture.bookingId);
      expect(cancelledApt?.cancelledBy).toBe('client');
      expect(cancelledApt?.cancelAlertSeen).toBe(false);

      await syncHandler(
        new Request(`http://localhost/api/shops/${slug}/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-shop-pin': '2023' },
          body: JSON.stringify({ action: 'ack_cancel', payload: { appointmentId: bFuture.bookingId } }),
        }),
        { params: { shopSlug: slug } }
      );
      const syncAfterAck = await (
        await syncHandler(
          new Request(`http://localhost/api/shops/${slug}/sync`, { headers: { 'x-shop-pin': '2023' } }),
          { params: { shopSlug: slug } }
        )
      ).json();
      expect(syncAfterAck.appointments.find((a) => a.id === bFuture.bookingId)?.cancelAlertSeen).toBe(true);

      // 6. Client self-cancellation < 120 min must be rejected with HTTP 400 cancel_too_late
      const probeMs = Date.now() + 30 * 60 * 1000;
      const probeLocal = getShopLocalDateTime(shop, new Date(probeMs));
      const useLateNextDay = probeLocal.totalMinutes >= 23 * 60;
      const lateLocal = useLateNextDay
        ? getShopLocalDateTime(shop, new Date(probeMs + 60 * 60 * 1000))
        : probeLocal;
      const roundedMins = Math.ceil(lateLocal.totalMinutes / 15) * 15;
      const lateSlot = `${String(Math.floor(roundedMins / 60)).padStart(2, '0')}:${String(roundedMins % 60).padStart(2, '0')}`;

      const bLateRes = await bookingHandler(
        new Request(`http://localhost/api/shops/${slug}/booking`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'appointment',
            clientName: 'Marcos Tarde',
            clientPhone: '655 999 888',
            date: lateLocal.isoDate,
            timeSlot: lateSlot,
            durationMinutes: 15,
            serviceName: 'Arreglo Barba',
            rgpdConsent: { acceptedPrivacy: true },
          }),
        }),
        { params: { shopSlug: slug } }
      );
      expect(bLateRes.status).toBe(201);
      const bLate = await bLateRes.json();

      const lateCancelRes = await bookingHandler(
        new Request(`http://localhost/api/shops/${slug}/booking`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'cancel_booking',
            bookingId: bLate.bookingId,
            cancelToken: bLate.cancelToken,
          }),
        }),
        { params: { shopSlug: slug } }
      );
      expect(lateCancelRes.status).toBe(400);
      const lateCancelJson = await lateCancelRes.json();
      expect(lateCancelJson.error).toBe('cancel_too_late');
      expect(lateCancelJson.cancelMinMinutes).toBe(120);
    });

    runner.it('H15: Slug hyphen typing, offline /admin auth rejection, RGPD marketing consent & offline QR generator', async () => {
      // 1. Live typing preserves trailing hyphen while final normalization trims it
      expect(sanitizeSlugInput('joseh-')).toBe('joseh-');
      expect(sanitizeSlugInput('Mi Barbería-')).toBe('mi-barberia-');
      expect(normalizeShopSlug('joseh-')).toBe('joseh');

      // 2. Super-Admin auth NEVER falls back to success: true offline
      const offlineAdmin = await fetchAdminShops('fake-offline-key', {
        fetch: () => Promise.reject(new Error('network_down')),
      });
      expect(offlineAdmin.success).toBe(false);
      expect(offlineAdmin.status).toBe(503);

      // 3. Marketing Studio honors client.consent.permissions.photosMarketing and t.name
      const photos = getClientMarketingPhotos({
        name: 'Carlos VIP',
        consent: { signed: true, permissions: { photosMarketing: true } },
        treatments: [{ name: 'Low Fade + Barba', photos: { before: 'b.jpg', after: 'a.jpg' } }],
      });
      expect(photos.hasMarketingConsent).toBe(true);
      expect(photos.serviceName).toBe('Low Fade + Barba');

      // 4. Local offline QR generator produces a real PNG Data URL
      const qr = await generateQrDataUrl('https://luminadesk-gary.netlify.app/r/joseh-barber');
      expect(qr.startsWith('data:image/png;base64,')).toBe(true);
      expect(qr.length > 200).toBe(true);
    });
  });
}
