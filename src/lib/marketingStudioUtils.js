/**
 * src/lib/marketingStudioUtils.js
 * Generador 100% local en HTML5 Canvas para Estudio Marketing 9:16 y 1:1 (KUTZ Barber).
 * Cero coste de servidor, cero APIs de Meta/TikTok, exportación PNG HD + Web Share API nativa.
 */

import { buildCustomerPortalUrl, normalizeShopSlug, DEFAULT_SHOP_SLUG } from './shopUtils.js';
import { generateQrDataUrl } from './qrGenerator.js';

export const MARKETING_RATIOS = {
  story: {
    id: 'story',
    label: '9:16 Stories / TikTok',
    shortLabel: '9:16',
    width: 1080,
    height: 1920,
  },
  post: {
    id: 'post',
    label: '1:1 Feed / WhatsApp',
    shortLabel: '1:1',
    width: 1080,
    height: 1080,
  },
};

export const MARKETING_TEMPLATES = [
  {
    id: 'before_after',
    label: 'Antes / Después',
    badge: 'CAMBIO DE LOOK',
    subtitle: 'Foto del corte lista para Stories o TikTok',
  },
  {
    id: 'bono_promo',
    label: 'Promo / Producto',
    badge: 'PROMO EXCLUSIVA',
    subtitle: 'Sube foto de producto o bono y publícala para reservar',
  },
  {
    id: 'free_slot',
    label: 'Hueco Libre',
    badge: 'DISPONIBLE HOY',
    subtitle: 'Rellena una cancelación al instante con QR',
  },
];

export const BARBER_BONO_PRESETS = [
  {
    id: 'bono-4-cortes',
    title: 'Bono 4 Cortes VIP',
    price: '65€',
    detail: '4 cortes completos · Ahorra 15€ · Válido 6 meses',
    cta: 'Pide tu bono en recepción o reserva online',
  },
  {
    id: 'pack-combo',
    title: 'Pack Corte + Barba',
    price: '32€',
    detail: 'Degradado Skin Fade + ritual de barba con toalla caliente',
    cta: 'Plazas limitadas esta semana · Reserva en 10 seg',
  },
  {
    id: 'gift-card',
    title: 'Tarjeta Regalo VIP',
    price: '50€',
    detail: 'El detalle perfecto para renovar su estilo en el sillón',
    cta: 'Disponible en el local o por WhatsApp',
  },
];

export const BARBER_SLOT_PRESETS = [
  {
    id: 'hoy-tarde',
    slotLabel: 'HOY · 17:30',
    serviceName: 'Skin Fade o Barba Ritual',
    note: '¡Último hueco libre de la tarde! El primero que reserve se lo queda.',
  },
  {
    id: 'manana-manana',
    slotLabel: 'MAÑANA · 11:00',
    serviceName: 'Corte + Perfilado',
    note: 'Hueco recién liberado en agenda. Reserva en 10 segundos sin llamar.',
  },
];

export function getCanvasDimensions(ratioId = 'story') {
  const ratio = MARKETING_RATIOS[ratioId] || MARKETING_RATIOS.story;
  return { width: ratio.width, height: ratio.height };
}

export function normalizeInstagramHandle(shop) {
  const raw = shop?.instagramBarber || shop?.instagram || '';
  const clean = String(raw).trim().replace(/^@+/, '');
  return clean ? `@${clean}` : '';
}

export function buildPublicBookingLink(shopSlug, origin = '') {
  const cleanSlug = normalizeShopSlug(shopSlug) || DEFAULT_SHOP_SLUG;
  const resolvedOrigin =
    origin || (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : 'https://luminadesk-gary.netlify.app');
  return buildCustomerPortalUrl(resolvedOrigin, cleanSlug);
}

export function buildPromoBookingLink(shopSlug, promoId = '', origin = '') {
  const base = buildPublicBookingLink(shopSlug, origin);
  const cleanId = String(promoId || '').trim();
  return cleanId ? `${base}?promo=${encodeURIComponent(cleanId)}` : base;
}

/**
 * Extrae las fotos y consentimiento RGPD de marketing de un cliente.
 */
export function getClientMarketingPhotos(client) {
  if (!client || typeof client !== 'object') {
    return {
      beforeUrl: '',
      afterUrl: '',
      serviceName: '',
      formula: '',
      hasMarketingConsent: false,
      hasAnyPhoto: false,
    };
  }
  const treatments = Array.isArray(client.treatments) ? client.treatments : [];
  let beforeUrl = '';
  let afterUrl = '';
  let serviceName = '';
  let formula = '';

  for (const t of treatments) {
    const b = t?.photos?.before || t?.beforePhoto || '';
    const a = t?.photos?.after || t?.afterPhoto || '';
    if (b || a) {
      beforeUrl = String(b || '').trim();
      afterUrl = String(a || '').trim();
      serviceName = String(t?.name || t?.service || t?.serviceName || '').trim();
      formula = String(t?.formula || t?.notes || '').trim();
      break;
    }
  }

  if (!afterUrl && !beforeUrl) {
    const portrait = String(client.avatar || client.photo || '').trim();
    if (portrait) afterUrl = portrait;
  }

  const hasMarketingConsent = Boolean(
    client.consent?.permissions?.photosMarketing === true ||
      client.rgpdConsent?.photosMarketing === true ||
      client.marketingConsent === true
  );

  return {
    beforeUrl,
    afterUrl,
    serviceName: serviceName || 'Skin Fade & Barba',
    formula,
    hasMarketingConsent,
    hasAnyPhoto: Boolean(beforeUrl || afterUrl),
  };
}

/**
 * Genera el texto (caption) listo para pegar en Instagram, TikTok o WhatsApp Status.
 * NUNCA incluye PINs ni enlaces internos con ?shop=.
 */
export function buildMarketingCaption({ templateId = 'before_after', shop = {}, shopSlug = '', origin = '', data = {} } = {}) {
  const shopName = String(shop?.name || 'KUTZ Barber').trim();
  const ig = normalizeInstagramHandle(shop);
  const bookingUrl = buildPublicBookingLink(shopSlug || shop?.slug, origin);

  if (templateId === 'bono_promo') {
    const title = String(data.title || 'Bono 4 Cortes VIP').trim();
    const price = String(data.price || '65€').trim();
    const detail = String(data.detail || '').trim();
    return [
      `🔥 ${title} · ${price} en ${shopName}`,
      detail ? `✂️ ${detail}` : '',
      `📲 Reserva online en 10 segundos: ${bookingUrl}`,
      ig ? `📸 Síguenos: ${ig}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  if (templateId === 'free_slot') {
    const slotLabel = String(data.slotLabel || 'HOY · 17:30').trim();
    const serviceName = String(data.serviceName || 'Corte & Barba').trim();
    const note = String(data.note || '').trim();
    return [
      `⚡ ¡HUECO LIBRE ${slotLabel}! (${shopName})`,
      `✂️ Disponible para: ${serviceName}`,
      note || '',
      `📲 Resérvalo al instante aquí: ${bookingUrl}`,
    ]
      .filter(Boolean)
      .join('\n');
  }

  // before_after
  const serviceName = String(data.serviceName || 'Skin Fade & Barba').trim();
  const detail = String(data.detail || '').trim();
  return [
    `✂️ Antes y Después en ${shopName}: ${serviceName}`,
    detail ? `💈 ${detail}` : '',
    `📲 Reserva tu sillón online: ${bookingUrl}`,
    ig ? `📸 ${ig}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildMarketingFilename(templateId = 'before_after', ratioId = 'story', shopSlug = 'kutz') {
  const cleanSlug =
    String(shopSlug || 'kutz')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'kutz';
  const ratioTag = ratioId === 'post' ? '1x1' : '9x16';
  const tplTag = String(templateId || 'promo').replace(/[^a-z0-9_-]/gi, '-');
  return `${cleanSlug}-${tplTag}-${ratioTag}.png`;
}

function loadCanvasImage(src, timeoutMs = 4500) {
  return new Promise((resolve) => {
    if (!src || typeof Image === 'undefined') return resolve(null);
    let settled = false;
    const done = (val) => {
      if (!settled) {
        settled = true;
        resolve(val);
      }
    };
    const timer = setTimeout(() => done(null), timeoutMs);
    const img = new Image();
    if (/^https?:\/\//i.test(src)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      clearTimeout(timer);
      done(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      done(null);
    };
    img.src = src;
  });
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawCoverImage(ctx, img, x, y, w, h) {
  const imgRatio = img.width / img.height;
  const boxRatio = w / h;
  let sx = 0;
  let sy = 0;
  let sw = img.width;
  let sh = img.height;

  if (imgRatio > boxRatio) {
    sw = img.height * boxRatio;
    sx = (img.width - sw) / 2;
  } else {
    sh = img.width / boxRatio;
    sy = (img.height - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

function wrapTextLines(ctx, text, maxWidth, maxLines = 3) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines = [];
  let current = words[0];
  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) break;
    }
  }
  lines.push(current);
  return lines.slice(0, maxLines);
}

function stripUrlProtocol(url) {
  return String(url || '').replace(/^https?:\/\//i, '').replace(/\/$/, '');
}

/**
 * Renderiza el cartel publicitario HD en Canvas HTML5 (1080×1920 o 1080×1080).
 */
export async function renderMarketingPosterCanvas({
  templateId = 'before_after',
  ratioId = 'story',
  shop = {},
  shopSlug = '',
  origin = '',
  data = {},
  includeQr = true,
} = {}) {
  if (typeof document === 'undefined') {
    throw new Error('Canvas no disponible en este entorno');
  }

  const { width: W, height: H } = getCanvasDimensions(ratioId);
  const isPost = ratioId === 'post';
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  const accent = '#10B981';
  const gold = '#F59E0B';
  const shopName = String(shop?.name || 'KUTZ Barber').trim();
  const ig = normalizeInstagramHandle(shop);
  const bookingUrl = buildPublicBookingLink(shopSlug || shop?.slug, origin);
  const shortUrl = stripUrlProtocol(bookingUrl);

  // Fondo Obsidian Editorial
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#090C11');
  bg.addColorStop(0.55, '#111722');
  bg.addColorStop(1, '#07090D');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Halo luminoso superior
  const haloColor = templateId === 'bono_promo' ? 'rgba(245, 158, 11, 0.20)' : 'rgba(16, 185, 129, 0.22)';
  const halo = ctx.createRadialGradient(W * 0.5, H * 0.14, 30, W * 0.5, H * 0.14, W * 0.72);
  halo.addColorStop(0, haloColor);
  halo.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, W, H * 0.65);

  // Marco sutil
  ctx.strokeStyle = 'rgba(255,255,255,0.09)';
  ctx.lineWidth = 3;
  drawRoundedRect(ctx, 32, 32, W - 64, H - 64, 36);
  ctx.stroke();

  if (templateId === 'before_after') {
    const [beforeImg, afterImg] = await Promise.all([
      loadCanvasImage(data.beforeUrl),
      loadCanvasImage(data.afterUrl),
    ]);

    // Cabecera
    ctx.textAlign = 'left';
    ctx.fillStyle = accent;
    ctx.font = '800 24px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('ANTES Y DESPUÉS · BARBER STUDIO', 68, 98);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 44px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText(shopName.slice(0, 30), 68, 154);

    if (ig) {
      ctx.fillStyle = '#9CA3AF';
      ctx.font = '600 24px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(ig, 68, 194);
    }

    const padX = 64;
    const areaW = W - padX * 2;
    const topY = ig ? 228 : 196;
    const footerH = isPost ? 185 : 230;
    const areaH = H - topY - footerH - 56;
    const hasBoth = Boolean(beforeImg && afterImg);

    const drawPhotoBox = (img, x, y, w, h, label, isHighlight) => {
      ctx.save();
      drawRoundedRect(ctx, x, y, w, h, 30);
      ctx.clip();
      if (img) {
        drawCoverImage(ctx, img, x, y, w, h);
      } else {
        ctx.fillStyle = '#161C27';
        ctx.fillRect(x, y, w, h);
        ctx.fillStyle = '#6B7280';
        ctx.textAlign = 'center';
        ctx.font = '700 28px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.fillText('Sube o elige una foto del corte', x + w / 2, y + h / 2);
        ctx.textAlign = 'left';
      }
      ctx.restore();

      ctx.strokeStyle = isHighlight ? accent : 'rgba(255,255,255,0.16)';
      ctx.lineWidth = isHighlight ? 5 : 2.5;
      drawRoundedRect(ctx, x, y, w, h, 30);
      ctx.stroke();

      const pillW = isHighlight ? 186 : 154;
      ctx.fillStyle = isHighlight ? accent : 'rgba(9,12,17,0.85)';
      drawRoundedRect(ctx, x + 22, y + 22, pillW, 50, 14);
      ctx.fill();
      ctx.fillStyle = isHighlight ? '#07090C' : '#FFFFFF';
      ctx.font = '800 23px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(label, x + 22 + pillW / 2, y + 55);
      ctx.textAlign = 'left';
    };

    if (hasBoth) {
      if (isPost) {
        const gap = 20;
        const boxW = (areaW - gap) / 2;
        drawPhotoBox(beforeImg, padX, topY, boxW, areaH, 'ANTES', false);
        drawPhotoBox(afterImg, padX + boxW + gap, topY, boxW, areaH, 'DESPUÉS', true);
      } else {
        const gap = 24;
        const boxH = (areaH - gap) / 2;
        drawPhotoBox(beforeImg, padX, topY, areaW, boxH, 'ANTES', false);
        drawPhotoBox(afterImg, padX, topY + boxH + gap, areaW, boxH, 'DESPUÉS', true);
      }
    } else {
      const single = afterImg || beforeImg;
      drawPhotoBox(single, padX, topY, areaW, areaH, afterImg ? 'RESULTADO' : 'ANTES', true);
    }

    // Pie con servicio + reserva
    const footerY = H - footerH - 40;
    ctx.fillStyle = '#141A24';
    drawRoundedRect(ctx, padX, footerY, areaW, footerH, 28);
    ctx.fill();
    ctx.strokeStyle = 'rgba(16,185,129,0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 36px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText(String(data.serviceName || 'Skin Fade & Barba').slice(0, 36), padX + 32, footerY + 60);

    if (data.detail) {
      ctx.fillStyle = '#34D399';
      ctx.font = '600 24px "Plus Jakarta Sans", system-ui, sans-serif';
      const detailLines = wrapTextLines(ctx, data.detail, areaW - 64, 2);
      detailLines.forEach((line, i) => {
        ctx.fillText(line, padX + 32, footerY + 102 + i * 32);
      });
    }

    ctx.fillStyle = '#9CA3AF';
    ctx.font = '700 22px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(`Reserva 24h: ${shortUrl}`.slice(0, 58), padX + 32, footerY + footerH - 28);
  } else if (templateId === 'bono_promo') {
    const centerX = W / 2;
    ctx.textAlign = 'center';
    const promoImg = data.promoImageUrl ? await loadCanvasImage(data.promoImageUrl) : null;

    // Etiqueta superior
    ctx.fillStyle = 'rgba(245, 158, 11, 0.16)';
    drawRoundedRect(ctx, centerX - 240, isPost ? 60 : 108, 480, 54, 27);
    ctx.fill();
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#FBBF24';
    ctx.font = '800 23px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(
      promoImg ? '★  PROMOCIÓN & PRODUCTO DESTACADO  ★' : '★  BONO EXCLUSIVO DEL LOCAL  ★',
      centerX,
      isPost ? 96 : 144
    );

    // Nombre del local
    ctx.fillStyle = '#D1D5DB';
    ctx.font = '700 30px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText(shopName.toUpperCase().slice(0, 34), centerX, isPost ? 160 : 226);

    // Tarjeta central del Bono / Producto
    const cardX = 72;
    const cardW = W - 144;
    const cardY = isPost ? 192 : 276;
    const cardH = isPost ? 645 : 1220;

    const cardGrad = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY + cardH);
    cardGrad.addColorStop(0, '#161D2A');
    cardGrad.addColorStop(1, '#0E131C');
    ctx.fillStyle = cardGrad;
    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 40);
    ctx.fill();
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
    ctx.lineWidth = 3;
    ctx.stroke();

    if (promoImg) {
      // Diseño con foto protagonista del producto o promoción
      const imgPad = 28;
      const imgW = cardW - imgPad * 2;
      const imgH = isPost ? 320 : 620;
      const imgX = cardX + imgPad;
      const imgY = cardY + imgPad;

      ctx.save();
      drawRoundedRect(ctx, imgX, imgY, imgW, imgH, 28);
      ctx.clip();
      drawCoverImage(ctx, promoImg, imgX, imgY, imgW, imgH);
      ctx.restore();
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
      ctx.lineWidth = 2.5;
      drawRoundedRect(ctx, imgX, imgY, imgW, imgH, 28);
      ctx.stroke();

      // Etiqueta flotante de precio sobre la esquina de la foto
      if (String(data.price || '').trim()) {
        const pW = 240;
        const pH = 88;
        const pX = imgX + imgW - pW - 22;
        const pY = imgY + imgH - pH - 22;
        const pGrad = ctx.createLinearGradient(pX, pY, pX + pW, pY + pH);
        pGrad.addColorStop(0, gold);
        pGrad.addColorStop(1, '#D97706');
        ctx.fillStyle = pGrad;
        drawRoundedRect(ctx, pX, pY, pW, pH, 24);
        ctx.fill();
        ctx.fillStyle = '#090C11';
        ctx.font = '900 50px "Space Grotesk", system-ui, sans-serif';
        ctx.fillText(String(data.price).slice(0, 12), pX + pW / 2, pY + 62);
      }

      // Título debajo de la foto
      const textStartY = imgY + imgH + (isPost ? 72 : 110);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = isPost ? '800 48px "Space Grotesk", system-ui, sans-serif' : '800 64px "Space Grotesk", system-ui, sans-serif';
      const titleLines = wrapTextLines(ctx, data.title || 'Promoción Especial', cardW - 84, 2);
      titleLines.forEach((line, idx) => {
        ctx.fillText(line, centerX, textStartY + idx * (isPost ? 56 : 74));
      });

      // Detalle
      const detY = textStartY + titleLines.length * (isPost ? 56 : 74) + (isPost ? 18 : 34);
      ctx.fillStyle = '#D1D5DB';
      ctx.font = isPost ? '600 25px "Plus Jakarta Sans", system-ui, sans-serif' : '600 31px "Plus Jakarta Sans", system-ui, sans-serif';
      const detailLines = wrapTextLines(ctx, data.detail || '', cardW - 96, 3);
      detailLines.forEach((line, idx) => {
        ctx.fillText(line, centerX, detY + idx * (isPost ? 34 : 44));
      });

      const ctaY = cardY + cardH - (isPost ? 32 : 56);
      ctx.fillStyle = '#34D399';
      ctx.font = '700 25px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(String(data.cta || 'Pica el enlace y resérvalo al instante').slice(0, 50), centerX, ctaY);
    } else {
      // Diseño tipográfico clásico sin foto
      ctx.fillStyle = '#FFFFFF';
      ctx.font = isPost ? '800 62px "Space Grotesk", system-ui, sans-serif' : '800 76px "Space Grotesk", system-ui, sans-serif';
      const titleLines = wrapTextLines(ctx, data.title || 'Bono 4 Cortes VIP', cardW - 96, 2);
      const titleStartY = isPost ? cardY + 125 : cardY + 220;
      titleLines.forEach((line, idx) => {
        ctx.fillText(line, centerX, titleStartY + idx * (isPost ? 72 : 88));
      });

      const priceY = isPost ? cardY + 295 : cardY + 510;
      const pillW = 360;
      const pillH = isPost ? 124 : 156;
      const priceGrad = ctx.createLinearGradient(centerX - pillW / 2, priceY, centerX + pillW / 2, priceY + pillH);
      priceGrad.addColorStop(0, gold);
      priceGrad.addColorStop(1, '#D97706');
      ctx.fillStyle = priceGrad;
      drawRoundedRect(ctx, centerX - pillW / 2, priceY, pillW, pillH, 32);
      ctx.fill();

      ctx.fillStyle = '#090C11';
      ctx.font = isPost ? '900 76px "Space Grotesk", system-ui, sans-serif' : '900 94px "Space Grotesk", system-ui, sans-serif';
      ctx.fillText(String(data.price || '65€').slice(0, 12), centerX, priceY + (isPost ? 88 : 110));

      ctx.fillStyle = '#E5E7EB';
      ctx.font = isPost ? '600 28px "Plus Jakarta Sans", system-ui, sans-serif' : '600 34px "Plus Jakarta Sans", system-ui, sans-serif';
      const detailLines = wrapTextLines(
        ctx,
        data.detail || '4 cortes completos · Ahorra 15€ · Válido 6 meses',
        cardW - 110,
        3
      );
      const detailY = priceY + pillH + (isPost ? 62 : 95);
      detailLines.forEach((line, idx) => {
        ctx.fillText(line, centerX, detailY + idx * (isPost ? 40 : 48));
      });

      const ctaY = cardY + cardH - (isPost ? 42 : 76);
      ctx.fillStyle = '#34D399';
      ctx.font = '700 26px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(String(data.cta || 'Pide tu bono en recepción o reserva online').slice(0, 50), centerX, ctaY);
    }

    // Pie de reserva
    const footerBaseY = isPost ? H - 150 : H - 275;
    ctx.fillStyle = accent;
    drawRoundedRect(ctx, 110, footerBaseY, W - 220, 74, 22);
    ctx.fill();
    ctx.fillStyle = '#07090C';
    ctx.font = '800 26px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(`RESERVA ONLINE · ${shortUrl}`.slice(0, 48), centerX, footerBaseY + 46);

    if (ig || shop?.phone) {
      ctx.fillStyle = '#9CA3AF';
      ctx.font = '600 24px "Plus Jakarta Sans", system-ui, sans-serif';
      const meta = [ig, shop?.phone ? `Tel: ${shop.phone}` : ''].filter(Boolean).join('  ·  ');
      ctx.fillText(meta.slice(0, 56), centerX, footerBaseY + 124);
    }
  } else {
    // free_slot (Hueco Libre + QR escaneable si hay red)
    const centerX = W / 2;
    ctx.textAlign = 'center';

    let qrImg = null;
    if (includeQr) {
      const localQrDataUrl = await generateQrDataUrl(bookingUrl, { width: 280, margin: 2 });
      if (localQrDataUrl) {
        qrImg = await loadCanvasImage(localQrDataUrl, 2200);
      }
    }

    // Pill superior
    ctx.fillStyle = 'rgba(16, 185, 129, 0.18)';
    drawRoundedRect(ctx, centerX - 245, isPost ? 66 : 128, 490, 58, 29);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.fillStyle = '#34D399';
    ctx.font = '800 24px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('●  HUECO LIBRE DISPONIBLE', centerX, isPost ? 104 : 166);

    ctx.fillStyle = '#E5E7EB';
    ctx.font = '700 32px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText(shopName.slice(0, 34), centerX, isPost ? 178 : 254);

    // Bloque horario protagonista
    const slotBoxY = isPost ? 216 : 318;
    const slotBoxH = isPost ? 290 : 420;
    ctx.fillStyle = '#141B26';
    drawRoundedRect(ctx, 76, slotBoxY, W - 152, slotBoxH, 38);
    ctx.fill();
    ctx.strokeStyle = 'rgba(16, 185, 129, 0.5)';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = '#10B981';
    ctx.font = isPost ? '900 84px "Space Grotesk", system-ui, sans-serif' : '900 102px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText(String(data.slotLabel || 'HOY · 17:30').slice(0, 18), centerX, slotBoxY + (isPost ? 128 : 178));

    ctx.fillStyle = '#FFFFFF';
    ctx.font = isPost ? '700 34px "Plus Jakarta Sans", system-ui, sans-serif' : '700 40px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(String(data.serviceName || 'Skin Fade o Barba Ritual').slice(0, 36), centerX, slotBoxY + (isPost ? 196 : 264));

    ctx.fillStyle = '#9CA3AF';
    ctx.font = '600 25px "Plus Jakarta Sans", system-ui, sans-serif';
    const noteLines = wrapTextLines(
      ctx,
      data.note || '¡Último hueco libre de la tarde! Reserva en 10 segundos.',
      W - 220,
      2
    );
    noteLines.forEach((line, idx) => {
      ctx.fillText(line, centerX, slotBoxY + (isPost ? 242 : 330) + idx * 34);
    });

    // Bloque QR real (si cargó) o CTA destacado
    const lowerY = slotBoxY + slotBoxH + (isPost ? 42 : 76);
    if (qrImg) {
      const qrSize = isPost ? 240 : 340;
      const qrBoxPad = 24;
      const boxSize = qrSize + qrBoxPad * 2;
      ctx.fillStyle = '#FFFFFF';
      drawRoundedRect(ctx, centerX - boxSize / 2, lowerY, boxSize, boxSize, 28);
      ctx.fill();
      ctx.drawImage(qrImg, centerX - qrSize / 2, lowerY + qrBoxPad, qrSize, qrSize);

      ctx.fillStyle = '#D1D5DB';
      ctx.font = '700 24px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText('Escanea para reservar este hueco al instante', centerX, lowerY + boxSize + 48);
    } else {
      ctx.fillStyle = 'rgba(16, 185, 129, 0.14)';
      drawRoundedRect(ctx, 96, lowerY + 20, W - 192, isPost ? 160 : 240, 32);
      ctx.fill();
      ctx.strokeStyle = 'rgba(16, 185, 129, 0.45)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 36px "Space Grotesk", system-ui, sans-serif';
      ctx.fillText('RESERVA ONLINE EN 10 SEGUNDOS', centerX, lowerY + (isPost ? 88 : 124));
      ctx.fillStyle = '#34D399';
      ctx.font = '700 28px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(shortUrl.slice(0, 44), centerX, lowerY + (isPost ? 142 : 186));
    }

    // Pie de enlace
    const footY = H - (isPost ? 72 : 126);
    ctx.fillStyle = '#10B981';
    ctx.font = '700 25px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(shortUrl.slice(0, 52), centerX, footY);

    if (ig || shop?.address) {
      ctx.fillStyle = '#9CA3AF';
      ctx.font = '600 22px "Plus Jakarta Sans", system-ui, sans-serif';
      const bottomLine = [ig, shop?.address ? String(shop.address).split(',')[0] : ''].filter(Boolean).join('  ·  ');
      ctx.fillText(bottomLine.slice(0, 62), centerX, footY + 38);
    }
  }

  const filename = buildMarketingFilename(templateId, ratioId, shopSlug || shop?.slug);
  const dataUrl = canvas.toDataURL('image/png');
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));

  return { blob, dataUrl, filename, width: W, height: H };
}

/**
 * Comparte la imagen PNG directamente en Instagram Stories / TikTok / WhatsApp mediante Web Share API nativa,
 * o la descarga en PNG HD si el navegador no soporta compartir archivos.
 */
export async function shareOrDownloadMarketingPoster({
  blob,
  dataUrl,
  filename = 'promo-kutz.png',
  title = 'KUTZ Barber',
  text = '',
  preferShare = true,
} = {}) {
  if (preferShare && blob && typeof navigator !== 'undefined' && typeof File !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const file = new File([blob], filename, { type: 'image/png' });
      if (!navigator.canShare || navigator.canShare({ files: [file] })) {
        await navigator.share({
          title,
          text,
          files: [file],
        });
        return { shared: true, downloaded: false, cancelled: false, filename };
      }
    } catch (err) {
      if (err?.name === 'AbortError') {
        return { shared: false, downloaded: false, cancelled: true, filename };
      }
      // Fallback a descarga directa
    }
  }

  const downloadUrl = blob ? URL.createObjectURL(blob) : dataUrl;
  const a = document.createElement('a');
  a.href = downloadUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  if (blob) {
    setTimeout(() => URL.revokeObjectURL(downloadUrl), 1500);
  }
  return { shared: false, downloaded: true, cancelled: false, filename };
}
