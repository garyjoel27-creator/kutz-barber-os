import crypto from 'node:crypto';
import {
  getShopConfig,
  setShopConfig,
  getShopAppointments,
  setShopAppointments,
  getShopQueue,
  setShopQueue,
  getShopClients,
  setShopClients,
  getShopSales,
  setShopSales,
  hashClientIp,
  getRateLimitState,
  setRateLimitState,
  clearRateLimitState,
  appendAuditLog,
  normalizePhone,
  upsertClientRecord,
  withShopLock,
  getShopVersion,
  verifyMediaToken,
  getMediaBlob,
  offloadClientMedia,
  refreshClientMediaSignatures,
  cleanupOrphanedClientMedia,
  offloadMarketingPromosMedia,
  cleanupOrphanedPromoMedia,
  maybeCreateDailySnapshot,
  listShopBackups,
  restoreShopBackup,
  normalizeBono
} from './lib/blobsClient.js';

const PIN_MAX_FAILED_ATTEMPTS = 5;
const PIN_LOCKOUT_SECONDS = 900; // 15 minutes
const PIN_LOCKOUT_MS = PIN_LOCKOUT_SECONDS * 1000;

export const config = {
  path: ['/api/shops/:shopSlug/sync', '/api/shops/:shopSlug/media/:mediaId']
};

function safePinEqual(a, b) {
  const sA = String(a || '');
  const sB = String(b || '');
  if (!sA || !sB || sA.length !== sB.length) return false;
  return crypto.timingSafeEqual(Buffer.from(sA, 'utf8'), Buffer.from(sB, 'utf8'));
}

function extractPromoDetails(apt) {
  if (apt?.promo?.title) return apt.promo;
  const m = String(apt?.notes || '').match(/^Promo\s*\/\s*Producto:\s*([^·]+)/i);
  if (!m) return null;
  const inside = m[1].trim();
  const p = inside.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
  return { title: (p ? p[1] : inside).trim(), price: p ? p[2].trim() : '' };
}

function attachPromoToClientOnApprove(client, target) {
  const promo = extractPromoDetails(target);
  if (!promo?.title || !client) return { changed: false, promo: null };
  let changed = false;
  const label = `${promo.title}${promo.price ? ` (${promo.price})` : ''}`;
  if (!Array.isArray(client.treatments)) client.treatments = [];
  if (client.treatments[0] && String(client.treatments[0].date) === String(target.date)) {
    if (!String(client.treatments[0].notes || '').includes(promo.title)) {
      client.treatments[0].notes = client.treatments[0].notes
        ? `${client.treatments[0].notes} · Oferta: ${label}`
        : `Oferta: ${label}`;
      changed = true;
    }
  } else {
    client.treatments.unshift({
      id: `t-promo-${target.id}`,
      name: target.serviceName || promo.title,
      date: target.date || '',
      timestamp: Date.now(),
      formula: client.treatments[0]?.formula || target.indicativeStyle || 'Visita con oferta del tablón',
      notes: `Oferta del tablón aplicada: ${label}`,
    });
    changed = true;
  }

  if (/\b(?:bono|pack|sesiones)\b/i.test(promo.title)) {
    if (!Array.isArray(client.bonos)) client.bonos = [];
    const already = client.bonos.some((b) => String(b.appointmentId || '') === String(target.id));
    if (!already) {
      const numMatch = promo.title.match(/(\d+)\s*(?:cortes?|sesiones?|citas?|servicios?|usos?)/i);
      const totalSessions = numMatch ? Math.max(2, Math.min(20, Number(numMatch[1]))) : 4;
      client.bonos.unshift(normalizeBono({
        id: `bono-qr-${target.id}`,
        appointmentId: target.id,
        name: promo.title,
        title: promo.title,
        totalSessions,
        total: totalSessions,
        usedSessions: 1,
        used: 1,
        status: 'active',
        source: 'promo_qr',
        createdAt: Date.now(),
      }));
      changed = true;
    }
  }
  return { changed, promo };
}

async function verifyOwnerPinWithLockout(shopSlug, shop, providedOwnerPin, ipHash) {
  const bucketSlug = `ownerpin_${shopSlug}`;
  const expected = String(shop?.ownerPin || shop?.pin || '');
  return await withShopLock(`ratelimit:${bucketSlug}:${ipHash}`, async () => {
    const now = Date.now();
    const rateState = await getRateLimitState(bucketSlug, ipHash);

    if (rateState?.blockedUntil && rateState.blockedUntil > now) {
      const retryAfterSeconds = Math.max(1, Math.ceil((rateState.blockedUntil - now) / 1000));
      return {
        ok: false,
        response: new Response(JSON.stringify({
          success: false,
          error: 'too_many_attempts',
          message: 'Demasiados intentos en Caja. Espera 15 minutos antes de volver a intentarlo.',
          retryAfterSeconds
        }), {
          status: 429,
          headers: {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*',
            'Retry-After': String(retryAfterSeconds)
          }
        })
      };
    }

    if (!safePinEqual(providedOwnerPin, expected)) {
      const expired = Boolean(rateState?.blockedUntil && rateState.blockedUntil <= now);
      const prev = rateState && !expired ? Number(rateState.attempts) || 0 : 0;
      const next = prev + 1;
      if (next >= PIN_MAX_FAILED_ATTEMPTS) {
        await setRateLimitState(bucketSlug, ipHash, {
          attempts: next,
          blockedUntil: now + PIN_LOCKOUT_MS,
          updatedAt: now
        });
        await appendAuditLog(shopSlug, 'owner_pin_lockout', { ipHash, attempts: next });
        return {
          ok: false,
          response: new Response(JSON.stringify({
            success: false,
            error: 'too_many_attempts',
            message: 'Demasiados intentos en Caja. Espera 15 minutos antes de volver a intentarlo.',
            retryAfterSeconds: PIN_LOCKOUT_SECONDS
          }), {
            status: 429,
            headers: {
              'Content-Type': 'application/json',
              'Access-Control-Allow-Origin': '*',
              'Retry-After': String(PIN_LOCKOUT_SECONDS)
            }
          })
        };
      }
      await setRateLimitState(bucketSlug, ipHash, { attempts: next, blockedUntil: null, updatedAt: now });
      return {
        ok: false,
        response: new Response(JSON.stringify({
          success: false,
          error: 'invalid_owner_pin',
          message: 'PIN de caja incorrecto.',
          remainingAttempts: Math.max(0, PIN_MAX_FAILED_ATTEMPTS - next)
        }), {
          status: 401,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        })
      };
    }

    if (rateState && (rateState.attempts > 0 || rateState.blockedUntil)) {
      await clearRateLimitState(bucketSlug, ipHash);
    }
    return { ok: true };
  });
}

// Normalizes Spanish 9-digit phones with '34' country code prefix for WhatsApp wa.me links
export function formatWhatsAppNumber(phone) {
  if (!phone) return null;
  const digits = String(phone).replace(/\D/g, '');
  if (!digits || digits.length < 9) return null;
  if (digits.length === 9) {
    return `34${digits}`;
  }
  return digits;
}

function parseSlotMinutes(timeVal) {
  if (typeof timeVal === 'string' && timeVal.includes(':')) {
    const [h, m] = timeVal.split(':').map(Number);
    if (!isNaN(h) && !isNaN(m)) return h * 60 + m;
  }
  return -1;
}

function isSlotTakenByOtherActive(appointments, target, shop, now) {
  const targetStart = parseSlotMinutes(target?.timeSlot || target?.time);
  if (targetStart < 0 || !target?.date) return false;
  const targetDur = Math.max(15, Number(target.durationMinutes) || Number(shop?.schedule?.slotMinutes || 30));
  const targetEnd = targetStart + targetDur;
  const barbersCount = Array.isArray(shop?.barbers) ? shop.barbers.length : 1;

  return appointments.some((other) => {
    if (!other || String(other.id) === String(target.id)) return false;
    if (other.date !== target.date) return false;
    const isActive =
      other.status === 'confirmed' ||
      other.status === 'seated' ||
      (other.status === 'pending' && other.holdExpiresAt && other.holdExpiresAt > now);
    if (!isActive) return false;
    if (
      barbersCount > 1 &&
      target.barberId &&
      target.barberId !== 'any' &&
      other.barberId &&
      other.barberId !== 'any' &&
      String(other.barberId) !== String(target.barberId)
    ) {
      return false;
    }
    const otherStart = parseSlotMinutes(other.timeSlot || other.time);
    if (otherStart < 0) return false;
    const otherDur = Math.max(15, Number(other.durationMinutes) || Number(shop?.schedule?.slotMinutes || 30));
    const otherEnd = otherStart + otherDur;
    return targetStart < otherEnd && targetEnd > otherStart;
  });
}

export default async function handler(request, context) {
  const url = new URL(request.url);
  const method = request.method;

  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-shop-pin, If-None-Match',
        'Access-Control-Expose-Headers': 'ETag'
      }
    });
  }

  let shopSlug = context?.params?.shopSlug;
  if (!shopSlug) {
    const match = url.pathname.match(/\/api\/shops\/([^/]+)/);
    shopSlug = match ? match[1] : (url.searchParams.get('shop') || url.searchParams.get('shopSlug'));
  }

  if (!shopSlug) {
    return new Response(JSON.stringify({ success: false, error: 'missing_shop_slug' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  const shop = await getShopConfig(shopSlug);
  if (!shop) {
    return new Response(JSON.stringify({ success: false, error: 'shop_not_found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  // --- PRIVATE HMAC-SIGNED MEDIA ROUTE: GET /api/shops/:shopSlug/media/:mediaId?sig=... ---
  const mediaMatch = url.pathname.match(/\/api\/shops\/[^/]+\/media\/([a-f0-9]+)/i);
  const mediaId = context?.params?.mediaId || (mediaMatch ? mediaMatch[1] : null) || url.searchParams.get('mediaId');
  if (method === 'GET' && mediaId) {
    const sig = url.searchParams.get('sig') || '';
    if (!verifyMediaToken(shopSlug, mediaId, sig, shop.pin)) {
      return new Response(JSON.stringify({ success: false, error: 'forbidden_media' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
      });
    }
    const media = await getMediaBlob(shopSlug, mediaId);
    if (!media) {
      return new Response(JSON.stringify({ success: false, error: 'media_not_found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
      });
    }
    return new Response(media.buffer, {
      status: 200,
      headers: {
        'Content-Type': media.mimeType,
        'Cache-Control': 'private, max-age=86400',
        'X-Content-Type-Options': 'nosniff',
        'Access-Control-Allow-Origin': '*'
      }
    });
  }

  // --- PIN AUTHENTICATION WITH ANTI BRUTE-FORCE RATE LIMITING (5 fails -> 15 min block) ---
  const ipHash = hashClientIp(request);
  const providedPin = request.headers.get('x-shop-pin') || url.searchParams.get('pin');

  const authFailureResponse = await withShopLock(`ratelimit:${shopSlug}:${ipHash}`, async () => {
    const authNow = Date.now();
    const rateLimitState = await getRateLimitState(shopSlug, ipHash);

    if (rateLimitState?.blockedUntil && rateLimitState.blockedUntil > authNow) {
      const retryAfterSeconds = Math.max(1, Math.ceil((rateLimitState.blockedUntil - authNow) / 1000));
      return new Response(JSON.stringify({
        success: false,
        error: 'too_many_attempts',
        message: 'Demasiados intentos fallidos. Espera 15 minutos antes de volver a intentarlo.',
        retryAfterSeconds
      }), {
        status: 429,
        headers: {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*',
          'Retry-After': String(retryAfterSeconds)
        }
      });
    }

    if (!providedPin || String(providedPin) !== String(shop.pin)) {
      const isExpiredLockout = Boolean(rateLimitState?.blockedUntil && rateLimitState.blockedUntil <= authNow);
      const prevAttempts =
        rateLimitState && !isExpiredLockout
          ? Number(rateLimitState.attempts) || 0
          : 0;
      const nextAttempts = prevAttempts + 1;

      if (nextAttempts >= PIN_MAX_FAILED_ATTEMPTS) {
        const blockedUntil = authNow + PIN_LOCKOUT_MS;
        await setRateLimitState(shopSlug, ipHash, {
          attempts: nextAttempts,
          blockedUntil,
          updatedAt: authNow
        });
        await appendAuditLog(shopSlug, 'pin_lockout', {
          ipHash,
          attempts: nextAttempts,
          lockDurationSeconds: PIN_LOCKOUT_SECONDS
        });
        return new Response(JSON.stringify({
          success: false,
          error: 'too_many_attempts',
          message: 'Demasiados intentos fallidos. Espera 15 minutos antes de volver a intentarlo.',
          retryAfterSeconds: PIN_LOCKOUT_SECONDS
        }), {
          status: 429,
          headers: {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*',
            'Retry-After': String(PIN_LOCKOUT_SECONDS)
          }
        });
      }

      await setRateLimitState(shopSlug, ipHash, {
        attempts: nextAttempts,
        blockedUntil: null,
        updatedAt: authNow
      });

      return new Response(JSON.stringify({
        success: false,
        error: 'unauthorized',
        message: 'PIN incorrecto o no suministrado.',
        remainingAttempts: Math.max(0, PIN_MAX_FAILED_ATTEMPTS - nextAttempts)
      }), {
        status: 401,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
      });
    }

    // Valid PIN: reset brute-force counter immediately
    if (rateLimitState && (rateLimitState.attempts > 0 || rateLimitState.blockedUntil)) {
      await clearRateLimitState(shopSlug, ipHash);
    }
    return null;
  });

  if (authFailureResponse) {
    return authFailureResponse;
  }

  const { pin: _omittedPin, ownerPin: _omittedOwnerPin, ...restShopConfig } = shop;
  const safeShopConfig = {
    ...restShopConfig,
    hasOwnerPin: Boolean(shop?.ownerPin)
  };

  // --- ROUTE 1: GET /api/shops/:shopSlug/sync ---
  if (method === 'GET') {
    const shopVersion = await getShopVersion(shopSlug);
    const etag = shopVersion > 0 ? `"v-${shopVersion}"` : null;
    const ifNoneMatch = request.headers.get('if-none-match');
    const sinceParam = url.searchParams.get('since');
    const now = Date.now();

    let appointments = await getShopAppointments(shopSlug);

    // Auto-expire pending holds older than 10 mins BEFORE evaluating 304 Not Modified
    let hasExpiredChanges = false;
    appointments = appointments.map(a => {
      if (a.status === 'pending' && a.holdExpiresAt && a.holdExpiresAt <= now) {
        hasExpiredChanges = true;
        return { ...a, status: 'expired' };
      }
      return a;
    });

    if (!hasExpiredChanges && etag && (ifNoneMatch === etag || (sinceParam && String(sinceParam) === String(shopVersion)))) {
      return new Response(null, {
        status: 304,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Expose-Headers': 'ETag',
          ETag: etag,
          'Cache-Control': 'no-cache'
        }
      });
    }

    const queue = await getShopQueue(shopSlug);
    const rawClients = await getShopClients(shopSlug);
    const clients = refreshClientMediaSignatures(shopSlug, rawClients, shop.pin);
    const dailySales = await getShopSales(shopSlug);

    let activeVersion = shopVersion;
    let activeEtag = etag;
    if (hasExpiredChanges) {
      await setShopAppointments(shopSlug, appointments);
      const nextVersion = await getShopVersion(shopSlug);
      if (nextVersion > 0) {
        activeVersion = nextVersion;
        activeEtag = `"v-${nextVersion}"`;
      }
    }

    // Connect phone matching data for barber glanceability
    const enrichedAppointments = appointments.map(apt => {
      const { cancelToken: _ct, ...safeApt } = apt;
      const normPhone = normalizePhone(apt.clientPhone || apt.phone);
      const matchedClient = normPhone ? clients.find(c => normalizePhone(c.phone) === normPhone) : null;
      return {
        ...safeApt,
        matchedClientId: matchedClient ? matchedClient.id : null,
        hasExistingCard: Boolean(matchedClient),
        latestFormula: matchedClient?.treatments?.[0]?.formula || null
      };
    });

    return new Response(JSON.stringify({
      success: true,
      shopSlug,
      timestamp: now,
      syncVersion: activeVersion,
      config: safeShopConfig,
      appointments: enrichedAppointments,
      queue,
      clients,
      dailySales
    }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Expose-Headers': 'ETag',
        ...(activeEtag ? { ETag: activeEtag } : {}),
        'Cache-Control': 'no-store, max-age=0'
      }
    });
  }

  // --- ROUTE 2: POST /api/shops/:shopSlug/sync ---
  if (method === 'POST') {
    let body;
    try {
      body = await request.json();
    } catch {
      return new Response(JSON.stringify({ success: false, error: 'invalid_json' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
      });
    }

    const { action, payload = {} } = body;

    return await withShopLock(shopSlug, async () => {
      const appointments = await getShopAppointments(shopSlug);
      const queue = await getShopQueue(shopSlug);
      const clients = await getShopClients(shopSlug);

      // 1-TOUCH ACTION: APPROVE APPOINTMENT
      if (action === 'approve') {
        const appointmentId = payload?.appointmentId || payload?.id;
        const targetIndex = appointments.findIndex(a => a.id === appointmentId);
        if (targetIndex === -1) {
          return new Response(JSON.stringify({ success: false, error: 'appointment_not_found' }), {
            status: 404,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
          });
        }

        const target = appointments[targetIndex];
        const approveNow = Date.now();
        const wasExpired =
          target.status === 'expired' ||
          (target.status === 'pending' && target.holdExpiresAt && target.holdExpiresAt <= approveNow);
        if (wasExpired && isSlotTakenByOtherActive(appointments, target, shop, approveNow)) {
          return new Response(JSON.stringify({
            success: false,
            error: 'slot_expired_or_taken',
            message: 'Esta reserva expiró y el hueco ya ha sido ocupado por otra cita.'
          }), {
            status: 409,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
          });
        }
        target.status = 'confirmed';
        target.holdExpiresAt = null;
        target.confirmedAt = approveNow;

        // Automated Phone Matching & 3D Recetas Connection
        const normPhone = normalizePhone(target.clientPhone || target.phone);
        let matchedClient =
          (target.matchedClientId && clients.find(c => String(c.id) === String(target.matchedClientId))) ||
          (normPhone && normPhone.length >= 9 ? clients.find(c => normalizePhone(c.phone) === normPhone) : null);

        let clientsUpdated = false;
        if (!matchedClient) {
          // Create fresh 3D client profile automatically with deterministic QR ID
          matchedClient = {
            id: `c-qr-${target.id}`,
            name: target.clientName,
            phone: target.clientPhone || target.phone,
            avatar: '',
            indicativeStyle: target.indicativeStyle || 'Skin Fade',
            treatment: target.serviceName || (target.indicativeStyle ? `Corte ${target.indicativeStyle}` : 'Corte Inicial'),
            lastVisit: 'Alta QR',
            treatments: [
              {
                id: `t-${Date.now()}`,
                name: target.serviceName || (target.indicativeStyle ? `Estilo ${target.indicativeStyle}` : 'Corte Inicial'),
                date: target.date,
                timestamp: Date.now(),
                formula: `Estilo inicial: ${target.indicativeStyle || 'Skin Fade'} (Guardar peines tras corte)`,
                notes: target.notes || 'Alta automática desde reserva online QR'
              }
            ],
            reliabilityScore: 100,
            noShowCount: 0,
            bonos: []
          };
          clients.push(matchedClient);
          clientsUpdated = true;
        }

        const promoResult = attachPromoToClientOnApprove(matchedClient, target);
        if (promoResult.changed) clientsUpdated = true;
        if (clientsUpdated) {
          await setShopClients(shopSlug, clients);
        }

        if (!target.clientName && matchedClient?.name) {
          target.clientName = matchedClient.name;
        }
        target.matchedClientId = matchedClient.id;
        appointments[targetIndex] = target;
        await setShopAppointments(shopSlug, appointments);
        await maybeCreateDailySnapshot(shopSlug).catch(() => {});

        // WhatsApp Click-to-Chat confirmation link
        const clientRawPhone = target.rawPhone || target.clientPhone || target.phone || '';
        const waPhone = formatWhatsAppNumber(clientRawPhone);
        const targetTime = target.timeSlot || target.time;
        const promoText = promoResult.promo?.title ? `\n🎟️ Oferta aplicada: ${promoResult.promo.title}${promoResult.promo.price ? ` (${promoResult.promo.price})` : ''}` : '';
        const waMsg = `¡Buenas ${target.clientName}! 💈 Tu cita en ${shop.name} ha sido CONFIRMADA para el ${target.date} a las ${targetTime} con ${target.barberName || target.barberId || 'tu barbero'}.${promoText} ¡Te esperamos en ${shop.address}!`;
        const whatsappUrl = waPhone
          ? `https://wa.me/${waPhone}?text=${encodeURIComponent(waMsg)}`
          : null;

        const { cancelToken: _ct, ...safeTarget } = target;
        return new Response(JSON.stringify({
          success: true,
          action: 'approve',
          appointment: safeTarget,
          matchedClient,
          whatsappUrl
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }

      // ACK CLIENT CANCELLATION ALERT
      if (action === 'ack_cancel') {
        const appointmentId = payload?.appointmentId || payload?.id;
        const ackAll = Boolean(payload?.all);
        let changed = false;
        const nextApts = appointments.map((a) => {
          if (a.status === 'cancelled' && (ackAll || String(a.id) === String(appointmentId))) {
            changed = true;
            return { ...a, cancelAlertSeen: true };
          }
          return a;
        });
        if (changed) await setShopAppointments(shopSlug, nextApts);
        return new Response(JSON.stringify({ success: true, action: 'ack_cancel' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }

      // 1-TOUCH ACTION: REJECT APPOINTMENT
      if (action === 'reject') {
        const appointmentId = payload?.appointmentId || payload?.id;
        const alternativeSlot = payload?.alternativeSlot;
        const targetIndex = appointments.findIndex(a => a.id === appointmentId);
        if (targetIndex === -1) {
          return new Response(JSON.stringify({ success: false, error: 'appointment_not_found' }), {
            status: 404,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
          });
        }

        const target = appointments[targetIndex];
        target.status = 'rejected';
        target.holdExpiresAt = null;
        appointments[targetIndex] = target;
        await setShopAppointments(shopSlug, appointments);

        const clientRawPhone = target.rawPhone || target.clientPhone || target.phone || '';
        const waPhone = formatWhatsAppNumber(clientRawPhone);
        const altText = alternativeSlot ? ` ¿Te vendría bien moverla a las ${alternativeSlot}?` : ' Por favor, revisa otros horarios disponibles en la web.';
        const targetTime = target.timeSlot || target.time;
        const waMsg = `Buenas ${target.clientName}, no podemos atender tu cita para el ${target.date} a las ${targetTime}.${altText}`;
        const whatsappUrl = waPhone
          ? `https://wa.me/${waPhone}?text=${encodeURIComponent(waMsg)}`
          : null;

        return new Response(JSON.stringify({
          success: true,
          action: 'reject',
          appointmentId,
          whatsappUrl
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }

      // 1-TOUCH ACTION: SEAT IN CHAIR
      if (action === 'seat') {
        const { queueId, chairId, appointmentId } = payload;
        let updatedQueue = queue;
        if (queueId) {
          updatedQueue = queue.filter(q => q.id !== queueId);
          await setShopQueue(shopSlug, updatedQueue);
        }
        if (appointmentId) {
          const aptIndex = appointments.findIndex(a => a.id === appointmentId);
          if (aptIndex !== -1) {
            appointments[aptIndex].status = 'seated';
            appointments[aptIndex].chairId = chairId;
            await setShopAppointments(shopSlug, appointments);
          }
        }

        return new Response(JSON.stringify({
          success: true,
          action: 'seat',
          chairId,
          queueId,
          appointmentId
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }

      // 1-TOUCH ACTION: FINISH SERVICE
      if (action === 'finish') {
        const { chairId, clientId, appointmentId, serviceName, formulaNotes, skipClientAppend } = payload;
        if (appointmentId) {
          const aptIndex = appointments.findIndex(a => String(a.id) === String(appointmentId));
          if (aptIndex !== -1) {
            appointments[aptIndex] = {
              ...appointments[aptIndex],
              status: 'completed',
              completedAt: Date.now()
            };
            await setShopAppointments(shopSlug, appointments);
          }
        }
        if (!skipClientAppend && clientId && (formulaNotes || serviceName)) {
          const clientIndex = clients.findIndex(c => String(c.id) === String(clientId));
          if (clientIndex !== -1) {
            const client = clients[clientIndex];
            const visitDate = new Date().toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
            client.treatments = [
              {
                id: `t-${Date.now()}`,
                name: serviceName || 'Corte en Sillón',
                formula: formulaNotes || '',
                date: visitDate,
                timestamp: Date.now()
              },
              ...(client.treatments || [])
            ];
            client.lastVisit = visitDate;
            if (serviceName) client.treatment = serviceName;
            client.completedVisits = (client.completedVisits || 0) + 1;
            client.updatedAt = Date.now();
            clients[clientIndex] = client;
            await setShopClients(shopSlug, clients);
          }
        }

        return new Response(JSON.stringify({
          success: true,
          action: 'finish',
          chairId,
          appointmentId: appointmentId || null
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }

      // 1-TOUCH ACTION: UPDATE APPOINTMENT DURATION MANUALLY (-15m / +15m)
      if (action === 'update_duration') {
        const appointmentId = payload?.appointmentId || payload?.id;
        const clamped = Math.max(15, Math.min(180, Number(payload?.durationMinutes) || 60));
        const idx = appointments.findIndex(a => a.id === appointmentId);
        if (idx !== -1) {
          appointments[idx].durationMinutes = clamped;
          appointments[idx].updatedAt = Date.now();
          await setShopAppointments(shopSlug, appointments);
        }
        return new Response(JSON.stringify({
          success: true,
          action: 'update_duration',
          appointmentId,
          durationMinutes: clamped
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }

      // 1-TOUCH ACTION: RESCHEDULE (DRAG, RESIZE OR EDIT ON VISUAL TIMELINE)
      if (action === 'reschedule') {
        const appointmentId = payload?.appointmentId || payload?.id;
        const idx = appointments.findIndex(a => a.id === appointmentId);
        if (idx !== -1) {
          if (payload?.timeSlot) {
            appointments[idx].timeSlot = payload.timeSlot;
            appointments[idx].time = payload.timeSlot;
          }
          if (payload?.date) {
            appointments[idx].date = payload.date;
          }
          if (payload?.durationMinutes) {
            appointments[idx].durationMinutes = Math.max(15, Math.min(240, Number(payload.durationMinutes)));
          }
          if (payload?.clientName !== undefined) {
            appointments[idx].clientName = payload.clientName;
          }
          if (payload?.clientPhone !== undefined) {
            appointments[idx].clientPhone = payload.clientPhone;
          }
          if (payload?.serviceId !== undefined) {
            appointments[idx].serviceId = payload.serviceId;
          }
          if (payload?.serviceName !== undefined) {
            appointments[idx].serviceName = payload.serviceName;
          }
          if (payload?.barberId !== undefined) {
            appointments[idx].barberId = payload.barberId;
          }
          if (payload?.barberName !== undefined) {
            appointments[idx].barberName = payload.barberName;
          }
          if (payload?.price !== undefined) {
            appointments[idx].price = payload.price;
          }
          if (payload?.isBlock !== undefined) {
            appointments[idx].isBlock = Boolean(payload.isBlock);
          }
          appointments[idx].updatedAt = Date.now();
          await setShopAppointments(shopSlug, appointments);
        }
        return new Response(JSON.stringify({
          success: true,
          action: 'reschedule',
          appointmentId,
          appointment: idx !== -1 ? appointments[idx] : null
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }

      // 1-TOUCH ACTION: ADD MANUAL APPOINTMENT OR TIME BLOCK FROM VISUAL TIMELINE
      if (action === 'add_appointment') {
        const defaultBarber = shop.barbers?.[0];
        const newApt = {
          ...payload,
          id: payload?.id || `apt-man-${Date.now()}`,
          shopSlug,
          type: 'appointment',
          barberId: payload?.barberId || defaultBarber?.id || 'any',
          barberName: payload?.barberName || defaultBarber?.name || 'Barbero',
          durationMinutes: Math.max(15, Math.min(240, Number(payload?.durationMinutes) || 60)),
          status: payload?.status || 'confirmed',
          createdAt: payload?.createdAt || Date.now()
        };
        const existingIdx = appointments.findIndex(a => a.id === newApt.id);
        if (existingIdx !== -1) {
          appointments[existingIdx] = newApt;
        } else {
          appointments.push(newApt);
        }
        await setShopAppointments(shopSlug, appointments);
        await maybeCreateDailySnapshot(shopSlug).catch(() => {});
        return new Response(JSON.stringify({
          success: true,
          action: 'add_appointment',
          appointment: newApt
        }), {
          status: 201,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }

      // 1-TOUCH ACTION: DELETE APPOINTMENT OR TIME BLOCK
      if (action === 'delete_appointment') {
        const appointmentId = payload?.appointmentId || payload?.id;
        const updatedAppointments = appointments.filter(a => String(a.id) !== String(appointmentId));
        await setShopAppointments(shopSlug, updatedAppointments);
        return new Response(JSON.stringify({
          success: true,
          action: 'delete_appointment',
          appointmentId
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }

      // 1-TOUCH ACTION: ADD WALK-IN TO LIVE QUEUE
      if (action === 'add_walkin') {
        const item = {
          ...payload,
          id: payload?.id || `wq-${Date.now()}`,
          shopSlug,
          status: payload?.status || 'waiting',
          createdAt: payload?.createdAt || Date.now()
        };
        if (!queue.some(q => q.id === item.id)) {
          queue.push(item);
          await setShopQueue(shopSlug, queue);
        }
        return new Response(JSON.stringify({
          success: true,
          action: 'add_walkin',
          item
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }

      // 1-TOUCH ACTION: REMOVE WALK-IN FROM LIVE QUEUE
      if (action === 'remove_walkin') {
        const queueId = payload?.queueId || payload?.id;
        const updatedQueue = queue.filter(q => String(q.id) !== String(queueId));
        await setShopQueue(shopSlug, updatedQueue);
        return new Response(JSON.stringify({
          success: true,
          action: 'remove_walkin',
          queueId
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }

      // 1-TOUCH ACTION: UPSERT 3D CLIENT CARD (offloads Base64 photos into segregated private media blobs)
      if (action === 'upsert_client') {
        const rawClientObj = payload?.client || payload;
        if (!rawClientObj || !rawClientObj.id) {
          return new Response(JSON.stringify({ success: false, error: 'missing_client_id' }), {
            status: 400,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
          });
        }
        const clientObj = await offloadClientMedia(shopSlug, rawClientObj, shop.pin);
        const upserted = upsertClientRecord(clients, clientObj);
        const savedClient = upserted.client || clientObj;
        await setShopClients(shopSlug, upserted.clients);
        await maybeCreateDailySnapshot(shopSlug).catch(() => {});
        await appendAuditLog(shopSlug, 'upsert_client', {
          clientId: String(savedClient.id),
          consentSigned: Boolean(savedClient.consent?.signed),
          revokedAt: savedClient.consent?.revokedAt || null,
          mergedByPhone: Boolean(upserted.merged && String(savedClient.id) !== String(clientObj.id))
        });
        return new Response(JSON.stringify({
          success: true,
          action: 'upsert_client',
          client: savedClient,
          merged: Boolean(upserted.merged)
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }

      // 1-TOUCH ACTION: DELETE 3D CLIENT CARD (with Art. 17 RGPD orphaned photo blob erasure)
      if (action === 'delete_client') {
        const clientId = payload?.clientId || payload?.id;
        const removedClient = clients.find(c => String(c.id) === String(clientId)) || null;
        const updatedClients = clients.filter(c => String(c.id) !== String(clientId));
        await setShopClients(shopSlug, updatedClients);
        if (removedClient) {
          await cleanupOrphanedClientMedia(shopSlug, removedClient, updatedClients).catch(() => {});
        }
        await maybeCreateDailySnapshot(shopSlug).catch(() => {});
        await appendAuditLog(shopSlug, 'delete_client', {
          clientId: String(clientId || '')
        });
        return new Response(JSON.stringify({
          success: true,
          action: 'delete_client',
          clientId
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }

      // 1-TOUCH ACTION: RECORD INTERNAL CASH SALE (Non-fiscal operational control)
      if (action === 'record_sale') {
        const saleObj = payload?.sale || payload;
        if (!saleObj || !saleObj.id) {
          return new Response(JSON.stringify({ success: false, error: 'missing_sale_id' }), {
            status: 400,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
          });
        }
        const sales = await getShopSales(shopSlug);
        const normalizedSale = {
          ...saleObj,
          id: String(saleObj.id),
          shopSlug,
          timestamp: Number(saleObj.timestamp) || Date.now()
        };
        const existingIdx = sales.findIndex(s => String(s.id) === normalizedSale.id);
        if (existingIdx !== -1) {
          sales[existingIdx] = { ...sales[existingIdx], ...normalizedSale };
        } else {
          sales.unshift(normalizedSale);
        }
        await setShopSales(shopSlug, sales);
        await maybeCreateDailySnapshot(shopSlug).catch(() => {});
        return new Response(JSON.stringify({
          success: true,
          action: 'record_sale',
          sale: normalizedSale
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }

      // 1-TOUCH ACTION: VERIFY OWNER PIN FOR CASH BOX & BACKUPS
      if (action === 'verify_owner_pin') {
        const authRes = await verifyOwnerPinWithLockout(shopSlug, shop, payload?.ownerPin, ipHash);
        if (!authRes.ok) return authRes.response;
        return new Response(JSON.stringify({
          success: true,
          action: 'verify_owner_pin',
          verified: true,
          hasCustomOwnerPin: Boolean(shop?.ownerPin)
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }

      // 1-TOUCH ACTION: UPDATE SEPARATE OWNER PIN FOR CASH BOX
      if (action === 'update_owner_pin') {
        const authRes = await verifyOwnerPinWithLockout(shopSlug, shop, payload?.currentOwnerPin, ipHash);
        if (!authRes.ok) return authRes.response;

        const nextPin = payload?.newOwnerPin === null || payload?.newOwnerPin === undefined
          ? ''
          : String(payload.newOwnerPin).trim();
        if (nextPin !== '' && !/^\d{4}$/.test(nextPin)) {
          return new Response(JSON.stringify({
            success: false,
            error: 'invalid_owner_pin',
            message: 'El nuevo PIN privado de caja debe tener 4 dígitos (o déjalo vacío para usar el PIN del local).'
          }), {
            status: 422,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
          });
        }

        const updatedShop = { ...shop, updatedAt: Date.now() };
        if (nextPin) {
          updatedShop.ownerPin = nextPin;
        } else {
          delete updatedShop.ownerPin;
        }
        await setShopConfig(shopSlug, updatedShop);
        await appendAuditLog(shopSlug, 'update_owner_pin', { hasCustomOwnerPin: Boolean(nextPin) });
        const { pin: _p, ownerPin: _op, ...restCfg } = updatedShop;
        return new Response(JSON.stringify({
          success: true,
          action: 'update_owner_pin',
          hasOwnerPin: Boolean(nextPin),
          config: { ...restCfg, hasOwnerPin: Boolean(nextPin) }
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }

      // 1-TOUCH ACTION: LIST 14-DAY ROLLING CLOUD BACKUPS (OWNER PIN REQUIRED)
      if (action === 'list_backups') {
        const authRes = await verifyOwnerPinWithLockout(shopSlug, shop, payload?.ownerPin, ipHash);
        if (!authRes.ok) return authRes.response;
        const backups = await listShopBackups(shopSlug);
        return new Response(JSON.stringify({
          success: true,
          action: 'list_backups',
          backups
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }

      // 1-TOUCH ACTION: RESTORE DAILY CLOUD BACKUP (OWNER PIN REQUIRED)
      if (action === 'restore_backup') {
        const authRes = await verifyOwnerPinWithLockout(shopSlug, shop, payload?.ownerPin, ipHash);
        if (!authRes.ok) return authRes.response;
        const restored = await restoreShopBackup(shopSlug, payload?.date);
        if (!restored) {
          return new Response(JSON.stringify({
            success: false,
            error: 'backup_not_found',
            message: 'No se encontró copia de seguridad para esa fecha.'
          }), {
            status: 404,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
          });
        }
        await appendAuditLog(shopSlug, 'restore_backup', { date: restored.date });
        return new Response(JSON.stringify({
          success: true,
          action: 'restore_backup',
          ...restored
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }

      // 1-TOUCH ACTION: UPDATE SHOP SCHEDULE / HOURS BY DAY / SERVICES / MARKETING PROMOS
      if (action === 'update_shop_schedule') {
        const nextMarketingPromos = Array.isArray(payload.marketingPromos)
          ? await offloadMarketingPromosMedia(shopSlug, payload.marketingPromos, shop.pin)
          : undefined;
        const updatedShop = {
          ...shop,
          ...(payload.schedule
            ? {
                schedule: {
                  ...(shop.schedule || {}),
                  ...payload.schedule,
                  hoursByDay: {
                    ...(shop.schedule?.hoursByDay || {}),
                    ...(payload.schedule?.hoursByDay || {})
                  }
                }
              }
            : {}),
          ...(Array.isArray(payload.services) ? { services: payload.services } : {}),
          ...(Array.isArray(payload.barbers) && payload.barbers.length > 0 ? { barbers: payload.barbers } : {}),
          ...(nextMarketingPromos !== undefined ? { marketingPromos: nextMarketingPromos } : {}),
          ...(payload.walkInOpen !== undefined ? { walkInOpen: Boolean(payload.walkInOpen) } : {}),
          ...(typeof payload.themeId === 'string' && payload.themeId.trim() ? { themeId: payload.themeId.trim() } : {}),
          updatedAt: Date.now()
        };
        await setShopConfig(shopSlug, updatedShop);
        if (nextMarketingPromos !== undefined && Array.isArray(shop.marketingPromos)) {
          await cleanupOrphanedPromoMedia(shopSlug, shop.marketingPromos, nextMarketingPromos).catch(() => {});
        }
        await maybeCreateDailySnapshot(shopSlug).catch(() => {});
        await appendAuditLog(shopSlug, 'update_shop_schedule', {
          walkInOpen: updatedShop.walkInOpen !== false,
          servicesCount: Array.isArray(updatedShop.services) ? updatedShop.services.length : 0,
          barbersCount: Array.isArray(updatedShop.barbers) ? updatedShop.barbers.length : 0
        });
        const { pin: _p, ownerPin: _op, ...safeUpdated } = updatedShop;
        return new Response(JSON.stringify({
          success: true,
          action: 'update_shop_schedule',
          config: { ...safeUpdated, hasOwnerPin: Boolean(updatedShop.ownerPin) }
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }

      return new Response(JSON.stringify({ success: false, error: 'unknown_action' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
      });
    });
  }

  return new Response(JSON.stringify({ success: false, error: 'method_not_allowed' }), {
    status: 405,
    headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
  });
}
