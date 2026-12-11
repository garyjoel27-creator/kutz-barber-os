import crypto from 'node:crypto';
import {
  getShopConfig,
  getShopAppointments,
  setShopAppointments,
  getShopQueue,
  setShopQueue,
  getShopClients,
  normalizePhone,
  normalizePhoneKey,
  hashClientIp,
  getRateLimitState,
  setRateLimitState,
  withShopLock
} from './lib/blobsClient.js';

export const config = {
  path: [
    "/api/shops/:shopSlug/public-state",
    "/api/shops/:shopSlug/client-status",
    "/api/shops/:shopSlug/booking"
  ]
};

// Helper to convert time format (string HH:MM or number hours) to minutes
function getScheduleMinutes(timeVal, defaultVal) {
  if (typeof timeVal === 'number') {
    return timeVal * 60;
  }
  if (typeof timeVal === 'string' && timeVal.includes(':')) {
    const [h, m] = timeVal.split(':').map(Number);
    if (!isNaN(h) && !isNaN(m)) return h * 60 + m;
  }
  return defaultVal;
}

// Resolve local date & time in shop's timezone (Atlantic/Canary or Europe/Madrid)
function getShopLocalNow(shop = null, nowMs = Date.now()) {
  const dateObj = new Date(nowMs);
  const addressStr = String(shop?.address || '').toLowerCase();
  const isCanary =
    shop?.timezone === 'Atlantic/Canary' ||
    shop?.slug === 'joseh-barber' ||
    addressStr.includes('lanzarote') ||
    addressStr.includes('arrecife') ||
    addressStr.includes('canarias');
  const timeZone = shop?.timezone || (isCanary ? 'Atlantic/Canary' : 'Europe/Madrid');
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).formatToParts(dateObj);
    const map = {};
    for (const p of parts) map[p.type] = p.value;
    const h = Number(map.hour === '24' ? '0' : map.hour);
    const m = Number(map.minute);
    return {
      isoDate: `${map.year}-${map.month}-${map.day}`,
      totalMinutes: h * 60 + m,
      timeStr: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`,
      timeZone
    };
  } catch {
    const isoDate = dateObj.toISOString().split('T')[0];
    const h = dateObj.getUTCHours();
    const m = dateObj.getUTCMinutes();
    return {
      isoDate,
      totalMinutes: h * 60 + m,
      timeStr: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`,
      timeZone: 'UTC'
    };
  }
}

// Resolve effective duration of an appointment
function getAppointmentDuration(apt, shop) {
  if (apt?.durationMinutes && !isNaN(Number(apt.durationMinutes))) {
    return Math.max(15, Number(apt.durationMinutes));
  }
  if (apt?.serviceId && Array.isArray(shop?.services)) {
    const svc = shop.services.find(s => s.id === apt.serviceId || s.name === apt.serviceId);
    if (svc?.durationMinutes) return Math.max(15, Number(svc.durationMinutes));
  }
  return Number(shop?.schedule?.slotMinutes || shop?.schedule?.slotIntervalMinutes || 30);
}

const DEFAULT_CANCEL_MIN_MINUTES = 120;

function getShopCancelMinMinutes(shop) {
  if (shop?.schedule?.cancelMinMinutes !== undefined && !isNaN(Number(shop.schedule.cancelMinMinutes))) {
    return Math.max(0, Number(shop.schedule.cancelMinMinutes));
  }
  if (shop?.schedule?.cancelMinHours !== undefined && !isNaN(Number(shop.schedule.cancelMinHours))) {
    return Math.max(0, Math.round(Number(shop.schedule.cancelMinHours) * 60));
  }
  return DEFAULT_CANCEL_MIN_MINUTES;
}

function computeMinutesUntilAppointment(dateIso, timeSlot, localNow) {
  if (!dateIso || !timeSlot || !localNow?.isoDate) return -9999;
  const [ay, am, ad] = String(dateIso).split('-').map(Number);
  const [ny, nm, nd] = String(localNow.isoDate).split('-').map(Number);
  if ([ay, am, ad, ny, nm, nd].some(isNaN)) return -9999;
  const aptDayMs = Date.UTC(ay, am - 1, ad);
  const nowDayMs = Date.UTC(ny, nm - 1, nd);
  const diffDays = Math.round((aptDayMs - nowDayMs) / (24 * 60 * 60 * 1000));
  const slotMins = getScheduleMinutes(timeSlot, -1);
  if (slotMins < 0) return -9999;
  return diffDays * 1440 + (slotMins - Number(localNow.totalMinutes || 0));
}

function sanitizeBookingPromo(rawPromo, rawNotes) {
  if (rawPromo && typeof rawPromo === 'object' && String(rawPromo.title || '').trim()) {
    return {
      id: String(rawPromo.id || '').trim().slice(0, 64),
      title: String(rawPromo.title || '').trim().slice(0, 80),
      price: String(rawPromo.price || '').trim().slice(0, 24),
    };
  }
  const m = String(rawNotes || '').trim().match(/^Promo\s*\/\s*Producto:\s*([^·]+)/i);
  if (m) {
    const inside = m[1].trim();
    const p = inside.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
    return {
      id: '',
      title: (p ? p[1] : inside).trim().slice(0, 80),
      price: p ? p[2].trim().slice(0, 24) : '',
    };
  }
  return null;
}

const BOOKING_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateBookingCode() {
  const bytes = crypto.randomBytes(6);
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += BOOKING_CODE_ALPHABET[bytes[i] % BOOKING_CODE_ALPHABET.length];
  }
  return code;
}

function getFallbackBookingCode(apt) {
  if (apt?.bookingCode) {
    return String(apt.bookingCode).trim().toUpperCase().replace(/^#/, '');
  }
  return String(apt?.id || '')
    .replace(/[^A-Z0-9]/gi, '')
    .slice(-6)
    .toUpperCase();
}

function resolveDayBreakRange(daySchedule = {}, shopSchedule = {}) {
  const rawStart = daySchedule?.breakStart ?? shopSchedule?.breakStart;
  const rawEnd = daySchedule?.breakEnd ?? shopSchedule?.breakEnd;
  if (!rawStart || !rawEnd) return null;
  const start = getScheduleMinutes(rawStart, -1);
  const end = getScheduleMinutes(rawEnd, -1);
  if (start < 0 || end < 0 || end <= start) return null;
  return { start, end, startStr: String(rawStart), endStr: String(rawEnd) };
}

function overlapsBreak(slotStart, slotEnd, breakRange) {
  if (!breakRange) return false;
  return slotStart < breakRange.end && slotEnd > breakRange.start;
}

function matchesBookingCredentials(apt, { tokens = [], phoneKey = '', bookingCode = '' }) {
  if (!apt) return false;
  const aptToken = String(apt.cancelToken || '').trim();
  if (aptToken && Array.isArray(tokens) && tokens.some((t) => String(t || '').trim() === aptToken)) {
    return true;
  }
  const aptPhoneKey = normalizePhoneKey(apt.clientPhone || apt.rawPhone || apt.phone);
  const aptCode = getFallbackBookingCode(apt);
  if (phoneKey && bookingCode && aptPhoneKey && aptPhoneKey === phoneKey && aptCode === bookingCode) {
    return true;
  }
  return false;
}

// Checks whether an existing appointment applies to a specific barber
function appointmentMatchesBarber(apt, barberObj, allBarbers = []) {
  if (!apt) return false;
  // In a single-barber shop (e.g. joseh-barber), every appointment or block occupies the sole barber
  if (allBarbers.length <= 1) return true;
  if (apt.isBlock && (!apt.barberId || apt.barberId === 'any')) return true;
  const aptBarberId = String(apt.barberId || apt.barber || '').trim();
  const aptBarberName = String(apt.barberName || apt.barber || '').trim().toLowerCase();
  if (!aptBarberId || aptBarberId === 'any') return true;
  if (barberObj?.id && aptBarberId === String(barberObj.id)) return true;
  if (barberObj?.name && (aptBarberName === String(barberObj.name).toLowerCase() || aptBarberId.toLowerCase() === String(barberObj.name).toLowerCase())) {
    return true;
  }
  // If aptBarberId doesn't match any current barber ID in shop config (legacy migrated ID), treat as blocking first barber
  const matchesKnownBarber = allBarbers.some(
    b => String(b.id) === aptBarberId || String(b.name || '').toLowerCase() === aptBarberName
  );
  if (!matchesKnownBarber && allBarbers[0]?.id === barberObj?.id) {
    return true;
  }
  return false;
}

// Generates time slots between openTime and closeTime based on slotIntervalMinutes (with optional midday break)
function generateTimeSlots(openTime = '10:00', closeTime = '20:30', intervalMinutes = 30, breakRange = null) {
  const slots = [];
  const openMins = getScheduleMinutes(openTime, 10 * 60);
  const endMinutes = getScheduleMinutes(closeTime, 20 * 60 + 30);
  const step = Math.max(15, Math.min(180, Number(intervalMinutes) || 30));
  if (endMinutes <= openMins) return slots;
  let currentMinutes = openMins;

  while (currentMinutes + step <= endMinutes) {
    const insideBreak = Boolean(breakRange && currentMinutes >= breakRange.start && currentMinutes < breakRange.end);
    if (!insideBreak) {
      const h = String(Math.floor(currentMinutes / 60)).padStart(2, '0');
      const m = String(currentMinutes % 60).padStart(2, '0');
      slots.push(`${h}:${m}`);
    }
    currentMinutes += step;
  }
  return slots;
}

export default async function handler(request, context) {
  const url = new URL(request.url);
  const method = request.method;

  // Handle CORS preflight
  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-shop-pin, x-admin-key'
      }
    });
  }

  // Extract shopSlug from context params, url pathname, or query string
  let shopSlug = context?.params?.shopSlug;
  if (!shopSlug) {
    const match = url.pathname.match(/\/api\/shops\/([^/]+)/);
    shopSlug = match ? match[1] : (url.searchParams.get('shop') || url.searchParams.get('shopSlug'));
  }

  if (!shopSlug) {
    return new Response(JSON.stringify({ success: false, error: 'missing_shop_slug', message: 'Identificador de barbería no especificado.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  const shop = await getShopConfig(shopSlug);
  if (!shop) {
    return new Response(JSON.stringify({ success: false, error: 'shop_not_found', message: 'Esta barbería no existe.' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  if (String(shop.status || '').toLowerCase() === 'paused') {
    return new Response(JSON.stringify({
      success: false,
      error: 'shop_inactive',
      paused: true,
      message: 'Esta barbería está temporalmente en pausa.',
      shop: {
        slug: shop.slug,
        name: shop.name,
        subtitle: shop.subtitle || '',
        address: shop.address,
        phone: shop.phone,
        status: 'paused'
      }
    }), {
      status: 403,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  // --- ROUTE 0: GET/POST /api/shops/:shopSlug/client-status (RGPD-safe phone recognition) ---
  if (url.pathname.includes('/client-status') || url.searchParams.get('action') === 'client-status') {
    let rawPhone = url.searchParams.get('phone') || '';
    if (method === 'POST') {
      try {
        const body = await request.json();
        rawPhone = body?.phone || body?.clientPhone || rawPhone;
      } catch {
        // ignore invalid json
      }
    }
    const normPhoneKey = normalizePhoneKey(rawPhone);
    if (!normPhoneKey) {
      return new Response(JSON.stringify({
        success: true,
        recognized: false,
        hasActiveBono: false,
        isWalkInOnly: false
      }), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-store, max-age=0'
        }
      });
    }

    const ipHash = hashClientIp(request);
    const rlScope = `client_status_${ipHash}`;
    const now = Date.now();
    const rlState = (await getRateLimitState(shopSlug, rlScope)) || { attempts: 0, windowStart: now };
    if (rlState.windowStart && now - rlState.windowStart > 15 * 60 * 1000) {
      rlState.attempts = 0;
      rlState.windowStart = now;
    }
    if ((rlState.attempts || 0) >= 60) {
      return new Response(JSON.stringify({ success: false, error: 'rate_limited', recognized: false }), {
        status: 429,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
      });
    }
    await setRateLimitState(shopSlug, rlScope, {
      attempts: (rlState.attempts || 0) + 1,
      windowStart: rlState.windowStart || now
    });

    const shopClients = await getShopClients(shopSlug);
    const matched = Array.isArray(shopClients)
      ? shopClients.find((c) => normalizePhoneKey(c.phone) === normPhoneKey)
      : null;

    const hasActiveBono = Boolean(
      matched &&
      Array.isArray(matched.bonos) &&
      matched.bonos.some((b) => Number(b?.usedSessions ?? b?.used ?? 0) < Number(b?.totalSessions ?? b?.total ?? 0))
    );

    return new Response(JSON.stringify({
      success: true,
      recognized: Boolean(matched),
      hasActiveBono,
      isWalkInOnly: Boolean(matched && (matched.isWalkInOnly || Number(matched.noShowCount || 0) >= 2))
    }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store, max-age=0'
      }
    });
  }

  // --- ROUTE 1: GET /api/shops/:shopSlug/public-state ---
  if (method === 'GET' && (url.pathname.includes('/public-state') || url.searchParams.get('action') === 'public-state')) {
    const now = Date.now();
    const localNow = getShopLocalNow(shop, now);
    const targetDate = url.searchParams.get('date') || localNow.isoDate;
    const requestedServiceId = url.searchParams.get('serviceId');
    const requestedDurationParam = Number(url.searchParams.get('durationMinutes'));

    const appointments = await getShopAppointments(shopSlug);
    const queue = await getShopQueue(shopSlug);

    // Active appointments for target date: confirmed, seated, or unexpired pending holds
    const dayAppointments = appointments.filter(a => {
      if (a.date !== targetDate) return false;
      if (a.status === 'confirmed' || a.status === 'seated') return true;
      if (a.status === 'pending' && a.holdExpiresAt && a.holdExpiresAt > now) return true;
      return false;
    });

    const targetDateParts = String(targetDate).split('-').map(Number);
    const isValidTargetDate = targetDateParts.length === 3 && !targetDateParts.some(isNaN);
    const targetDayOfWeek = isValidTargetDate
      ? new Date(Date.UTC(targetDateParts[0], targetDateParts[1] - 1, targetDateParts[2])).getUTCDay()
      : new Date().getDay();

    const openDays = shop.schedule?.workDays || shop.schedule?.daysOpen || [1, 2, 3, 4, 5, 6];
    const daySchedule = shop.schedule?.hoursByDay?.[targetDayOfWeek] || shop.schedule?.hoursByDay?.[String(targetDayOfWeek)] || {};
    const isDayOpen =
      !daySchedule.closed &&
      (openDays.includes(targetDayOfWeek) || (targetDayOfWeek === 0 && openDays.includes(7)));

    const dayOpenTime = daySchedule.openTime ?? shop.schedule?.openTime ?? shop.schedule?.startHour ?? '10:00';
    const dayCloseTime = daySchedule.closeTime ?? shop.schedule?.closeTime ?? shop.schedule?.endHour ?? '20:30';
    const closeMinutes = getScheduleMinutes(dayCloseTime, 20 * 60 + 30);
    const defaultStep = Math.max(15, Math.min(180, Number(shop.schedule?.slotMinutes || shop.schedule?.slotIntervalMinutes || 30)));
    const breakRange = resolveDayBreakRange(daySchedule, shop.schedule);

    let effectiveReqDuration = defaultStep;
    if (!isNaN(requestedDurationParam) && requestedDurationParam >= 15) {
      effectiveReqDuration = requestedDurationParam;
    } else if (requestedServiceId && Array.isArray(shop.services)) {
      const matchedSvc = shop.services.find(s => s.id === requestedServiceId || s.name === requestedServiceId);
      if (matchedSvc?.durationMinutes) effectiveReqDuration = Number(matchedSvc.durationMinutes);
    }

    const timeSlots = isDayOpen
      ? generateTimeSlots(dayOpenTime, dayCloseTime, defaultStep, breakRange)
      : [];

    const configuredBarbers = Array.isArray(shop.barbers) && shop.barbers.length > 0
      ? shop.barbers
      : [{ id: 'b1', name: 'Barbero' }];
    const activeBarbers = configuredBarbers.filter(b => b && b.available !== false);
    const barbers = activeBarbers.length > 0 ? activeBarbers : configuredBarbers;

    const availability = timeSlots.map(time => {
      const slotStart = getScheduleMinutes(time, 0);
      const slotEnd = slotStart + effectiveReqDuration;
      const fitsBeforeClose = slotEnd <= closeMinutes;
      const fitsWithoutBreak = !overlapsBreak(slotStart, slotEnd, breakRange);
      const isPast = targetDate < localNow.isoDate || (targetDate === localNow.isoDate && slotStart <= localNow.totalMinutes);
      const slotEligible = !isPast && fitsBeforeClose && fitsWithoutBreak;

      const barberAvailability = barbers.map(b => {
        if (!slotEligible) {
          return { barberId: b.id, available: false };
        }
        const isBooked = dayAppointments.some(a => {
          if (!appointmentMatchesBarber(a, b, barbers)) return false;
          const aptTime = a.timeSlot || a.time;
          const aptStart = getScheduleMinutes(aptTime, -1);
          if (aptStart < 0) return false;
          const aptEnd = aptStart + getAppointmentDuration(a, shop);
          return slotStart < aptEnd && slotEnd > aptStart;
        });
        return { barberId: b.id, available: !isBooked };
      });
      const anyAvailable = slotEligible && barberAvailability.some(b => b.available);
      return {
        time,
        available: anyAvailable,
        isPast,
        barbers: barberAvailability
      };
    });

    // Anonymized busy intervals for instant client-side service duration recalculation (ZERO PII)
    const busyIntervals = dayAppointments.map(a => ({
      start: a.timeSlot || a.time,
      durationMinutes: getAppointmentDuration(a, shop),
      barberId: barbers.length <= 1 ? (barbers[0]?.id || 'any') : (a.barberId || 'any'),
      isBlock: Boolean(a.isBlock)
    }));

    // GDPR Boundary: Strict anonymization. Zero names, phone numbers, or recipes exposed
    const activeWaitingQueue = queue.filter(q => q.status === 'waiting');
    const anonymizedQueue = {
      count: activeWaitingQueue.length,
      waitMinutes: activeWaitingQueue.reduce((acc, q) => acc + (Number(q.waitMinutes) || 20), 0),
      entries: activeWaitingQueue.map((_q, idx) => ({
        position: idx + 1,
        waitMinutes: (idx + 1) * 20
      }))
    };

    const publicState = {
      success: true,
      shop: {
        slug: shop.slug,
        name: shop.name,
        subtitle: shop.subtitle || '',
        address: shop.address,
        phone: shop.phone,
        logo: shop.logo,
        status: shop.status || 'active',
        themeId: shop.themeId || 'urban-emerald',
        walkInOpen: shop.walkInOpen !== false,
        configVersion: shop.configVersion || 1,
        updatedAt: shop.updatedAt || 0,
        description: shop.description || '',
        instagramBarber: shop.instagramBarber || '',
        instagramSalon: shop.instagramSalon || '',
        googleReviewUrl: shop.googleReviewUrl || '',
        barbers,
        services: shop.services,
        schedule: shop.schedule,
        marketingPromos: Array.isArray(shop.marketingPromos)
          ? shop.marketingPromos.filter((p) => p && p.active !== false)
          : [],
        cancelMinMinutes: getShopCancelMinMinutes(shop)
      },
      date: targetDate,
      closedOnDate: !isDayOpen,
      availability,
      busyIntervals,
      queue: anonymizedQueue
    };

    return new Response(JSON.stringify(publicState), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store, max-age=0'
      }
    });
  }

  // --- ROUTE 2: POST /api/shops/:shopSlug/booking ---
  if (method === 'POST' && (url.pathname.includes('/booking') || url.searchParams.get('action') === 'booking')) {
    let body;
    try {
      body = await request.json();
    } catch {
      return new Response(JSON.stringify({ success: false, error: 'invalid_json', message: 'Cuerpo de solicitud inválido.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
      });
    }

    const { type, clientName, clientPhone, indicativeStyle } = body;

    // SELF-SERVICE LOOKUP: list active bookings authenticated by device token or phone + #code
    if (type === 'lookup_my_bookings') {
      const cleanTokens = Array.isArray(body.tokens) ? body.tokens.map((t) => String(t || '').trim()).filter(Boolean) : [];
      const cleanPhoneKey = normalizePhoneKey(body.phone || body.clientPhone || '');
      const cleanCode = String(body.bookingCode || '').trim().toUpperCase().replace(/^#/, '');
      const cancelMinMinutes = getShopCancelMinMinutes(shop);

      if (cleanTokens.length === 0 && (!cleanPhoneKey || !cleanCode)) {
        return new Response(JSON.stringify({ success: true, bookings: [], cancelMinMinutes }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store, max-age=0' }
        });
      }

      const ipHash = hashClientIp(request);
      const isManualCodeLookup = Boolean(cleanPhoneKey && cleanCode);
      const rlScope = isManualCodeLookup
        ? `my_bookings_code_${ipHash}_${cleanPhoneKey.slice(-6) || 'x'}`
        : `my_bookings_tok_${ipHash}`;
      const rlLimit = isManualCodeLookup ? 30 : 120;
      const rlNow = Date.now();
      const rlState = (await getRateLimitState(shopSlug, rlScope)) || { attempts: 0, windowStart: rlNow };
      if (rlState.windowStart && rlNow - rlState.windowStart > 15 * 60 * 1000) {
        rlState.attempts = 0;
        rlState.windowStart = rlNow;
      }
      if ((rlState.attempts || 0) >= rlLimit) {
        return new Response(JSON.stringify({ success: false, error: 'rate_limited', bookings: [] }), {
          status: 429,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }
      await setRateLimitState(shopSlug, rlScope, { attempts: (rlState.attempts || 0) + 1, windowStart: rlState.windowStart || rlNow });

      const localNow = getShopLocalNow(shop, rlNow);
      const appointments = await getShopAppointments(shopSlug);
      const matched = appointments
        .filter((apt) => {
          if (apt.status !== 'pending' && apt.status !== 'confirmed') return false;
          if (apt.status === 'pending' && apt.holdExpiresAt && apt.holdExpiresAt <= rlNow) return false;
          const minsUntil = computeMinutesUntilAppointment(apt.date, apt.timeSlot || apt.time, localNow);
          if (minsUntil < -60) return false;
          return matchesBookingCredentials(apt, { tokens: cleanTokens, phoneKey: cleanPhoneKey, bookingCode: cleanCode });
        })
        .map((apt) => {
          const minsUntil = computeMinutesUntilAppointment(apt.date, apt.timeSlot || apt.time, localNow);
          const promoObj = sanitizeBookingPromo(apt.promo, apt.notes);
          return {
            id: apt.id,
            bookingCode: getFallbackBookingCode(apt),
            date: apt.date,
            timeSlot: apt.timeSlot || apt.time,
            durationMinutes: getAppointmentDuration(apt, shop),
            serviceName: apt.serviceName || 'Servicio',
            barberName: apt.barberName || '',
            promo: promoObj,
            status: apt.status,
            minutesUntilStart: minsUntil,
            canSelfCancel: minsUntil >= cancelMinMinutes,
            cancelMinMinutes
          };
        })
        .sort((a, b) => `${a.date} ${a.timeSlot}`.localeCompare(`${b.date} ${b.timeSlot}`));

      return new Response(JSON.stringify({ success: true, bookings: matched, cancelMinMinutes }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store, max-age=0' }
      });
    }

    // SELF-SERVICE CANCELLATION (enforces >= cancelMinMinutes before appointment start)
    if (type === 'cancel_booking') {
      const ipHash = hashClientIp(request);
      const rlScope = `cancel_booking_${ipHash}`;
      const rlNow = Date.now();
      const rlState = (await getRateLimitState(shopSlug, rlScope)) || { attempts: 0, windowStart: rlNow };
      if (rlState.windowStart && rlNow - rlState.windowStart > 15 * 60 * 1000) {
        rlState.attempts = 0;
        rlState.windowStart = rlNow;
      }
      if ((rlState.attempts || 0) >= 30) {
        return new Response(JSON.stringify({ success: false, error: 'rate_limited', message: 'Demasiados intentos. Espera unos minutos.' }), {
          status: 429,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }
      await setRateLimitState(shopSlug, rlScope, { attempts: (rlState.attempts || 0) + 1, windowStart: rlState.windowStart || rlNow });

      const cleanId = String(body.bookingId || '').trim();
      const cleanToken = String(body.cancelToken || '').trim();
      const cleanPhoneKey = normalizePhoneKey(body.phone || body.clientPhone || '');
      const cleanCode = String(body.bookingCode || '').trim().toUpperCase().replace(/^#/, '');
      if (!cleanToken && (!cleanPhoneKey || !cleanCode)) {
        return new Response(JSON.stringify({
          success: false,
          error: 'unauthorized_cancel',
          message: 'Introduce tu teléfono y código de reserva para cancelar.'
        }), {
          status: 403,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }

      const cancelMinMinutes = getShopCancelMinMinutes(shop);
      return await withShopLock(shopSlug, async () => {
        const now = Date.now();
        const localNow = getShopLocalNow(shop, now);
        const appointments = await getShopAppointments(shopSlug);
        const idx = appointments.findIndex((a) => {
          const matchesId = cleanId ? String(a.id) === cleanId : getFallbackBookingCode(a) === cleanCode;
          return matchesId && matchesBookingCredentials(a, { tokens: cleanToken ? [cleanToken] : [], phoneKey: cleanPhoneKey, bookingCode: cleanCode });
        });
        if (idx === -1) {
          return new Response(JSON.stringify({
            success: false,
            error: 'booking_not_found',
            message: 'No encontramos esa reserva activa o el código no coincide.'
          }), {
            status: 404,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
          });
        }

        const target = appointments[idx];
        if (target.status === 'cancelled') {
          return new Response(JSON.stringify({
            success: true,
            alreadyCancelled: true,
            bookingId: target.id,
            status: 'cancelled'
          }), {
            status: 200,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
          });
        }
        if (target.status === 'rejected' || target.status === 'completed' || target.status === 'expired') {
          return new Response(JSON.stringify({
            success: false,
            error: 'cannot_cancel_status',
            message: 'Esta cita ya no está activa.'
          }), {
            status: 400,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
          });
        }

        const minsUntil = computeMinutesUntilAppointment(target.date, target.timeSlot || target.time, localNow);
        if (minsUntil < cancelMinMinutes) {
          const hrsLabel = cancelMinMinutes >= 60 && cancelMinMinutes % 60 === 0
            ? `${cancelMinMinutes / 60} horas`
            : `${cancelMinMinutes} minutos`;
          return new Response(JSON.stringify({
            success: false,
            error: 'cancel_too_late',
            minutesUntilStart: minsUntil,
            cancelMinMinutes,
            message: `Faltan menos de ${hrsLabel} para tu cita. Por respeto al hueco, avisa directamente por WhatsApp al salón.`
          }), {
            status: 400,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
          });
        }

        appointments[idx] = {
          ...target,
          status: 'cancelled',
          cancelledBy: 'client',
          cancelledAt: now,
          cancelAlertSeen: false,
          holdExpiresAt: null
        };
        await setShopAppointments(shopSlug, appointments);

        return new Response(JSON.stringify({
          success: true,
          bookingId: target.id,
          bookingCode: getFallbackBookingCode(target),
          status: 'cancelled',
          cancelledBy: 'client',
          date: target.date,
          timeSlot: target.timeSlot || target.time,
          message: 'Tu cita ha sido cancelada y el hueco ha quedado libre.'
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      });
    }

    const normalizedClientPhone = normalizePhone(clientPhone);
    const clientPhoneKey = normalizePhoneKey(clientPhone);
    const trimmedProvidedName = String(clientName || '').trim();

    const shopClients = clientPhoneKey ? await getShopClients(shopSlug) : [];
    const matchedClient =
      clientPhoneKey && Array.isArray(shopClients)
        ? shopClients.find((c) => normalizePhoneKey(c.phone) === clientPhoneKey)
        : null;

    if (!clientPhone || (!trimmedProvidedName && !matchedClient)) {
      return new Response(JSON.stringify({
        success: false,
        error: 'validation_error',
        message: !clientPhone
          ? 'El teléfono móvil es obligatorio.'
          : 'Nombre y teléfono son obligatorios en tu primera visita.'
      }), {
        status: 422,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
      });
    }

    if (body.rgpdConsent?.acceptedPrivacy !== true) {
      return new Response(JSON.stringify({
        success: false,
        error: 'rgpd_consent_required',
        message: 'Debes aceptar la política de privacidad para reservar.'
      }), {
        status: 422,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
      });
    }

    const rgpdConsentRecord = {
      acceptedPrivacy: true,
      acceptedWhatsapp: Boolean(body.rgpdConsent?.acceptedWhatsapp),
      acceptedAt: typeof body.rgpdConsent?.acceptedAt === 'string' && body.rgpdConsent.acceptedAt
        ? body.rgpdConsent.acceptedAt
        : new Date().toISOString(),
      policyVersion: String(body.rgpdConsent?.policyVersion || '2026.1')
    };

    const effectiveClientName = trimmedProvidedName || String(matchedClient?.name || 'Cliente habitual').trim();

    // MODE 1: APPOINTMENT (Día y Hora)
    if (type === 'appointment') {
      const { barberId, serviceId, date, timeSlot, time, notes } = body;
      const slotTime = timeSlot || time;
      if (!date || !slotTime) {
        return new Response(JSON.stringify({ success: false, error: 'missing_time_slot', message: 'Fecha y hora requeridas.' }), {
          status: 422,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }

      // Escudo Anti No-Show: si el teléfono tiene bloqueo isWalkInOnly, solo admite turno presencial
      if (matchedClient && (matchedClient.isWalkInOnly || Number(matchedClient.noShowCount || 0) >= 2)) {
        return new Response(JSON.stringify({
          success: false,
          error: 'walkin_only_client',
          message: 'Por ausencias previas sin aviso, este número solo puede solicitar turno presencial en el local.'
        }), {
          status: 403,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }

      // Schedule & Work Days Validation
      const openDays = shop.schedule?.workDays || shop.schedule?.daysOpen || [1, 2, 3, 4, 5, 6];
      const dateParts = String(date).split('-').map(Number);
      if (dateParts.length !== 3 || dateParts.some(isNaN)) {
        return new Response(JSON.stringify({
          success: false,
          error: 'shop_closed_on_date',
          message: 'Fecha inválida.'
        }), {
          status: 400,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }
      const dateObj = new Date(Date.UTC(dateParts[0], dateParts[1] - 1, dateParts[2]));
      if (isNaN(dateObj.getTime())) {
        return new Response(JSON.stringify({
          success: false,
          error: 'shop_closed_on_date',
          message: 'Fecha inválida.'
        }), {
          status: 400,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }
      const dayOfWeek = dateObj.getUTCDay(); // 0 is Sunday, 1..6 is Mon..Sat
      const dayHrs = shop.schedule?.hoursByDay?.[dayOfWeek] || shop.schedule?.hoursByDay?.[String(dayOfWeek)] || {};
      const isOpen = !dayHrs.closed && (openDays.includes(dayOfWeek) || (dayOfWeek === 0 && openDays.includes(7)));
      if (!isOpen) {
        return new Response(JSON.stringify({
          success: false,
          error: 'shop_closed_on_date',
          message: 'La barbería permanece cerrada este día.'
        }), {
          status: 400,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }

      // Operating Hours & Service Duration Validation
      const [sh, sm] = String(slotTime).split(':').map(Number);
      if (isNaN(sh) || isNaN(sm) || sh < 0 || sh > 23 || sm < 0 || sm > 59) {
        return new Response(JSON.stringify({ success: false, error: 'outside_business_hours', message: 'Formato de hora inválido.' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }

      const matchedService = Array.isArray(shop.services)
        ? shop.services.find(s => s.id === serviceId || s.name === serviceId)
        : null;
      const rawDuration = matchedService
        ? Number(matchedService.durationMinutes) || Number(shop.schedule?.slotMinutes || shop.schedule?.slotIntervalMinutes || 30)
        : Number(body.durationMinutes) || Number(shop.schedule?.slotMinutes || shop.schedule?.slotIntervalMinutes || 30);
      const durationMinutes = Math.max(15, Math.min(240, rawDuration));
      const authoritativePrice = matchedService && matchedService.price !== undefined
        ? Number(matchedService.price)
        : (body.price !== undefined && !isNaN(Number(body.price)) ? Number(body.price) : 20);

      const slotMinutes = sh * 60 + sm;
      const openMinutes = getScheduleMinutes(dayHrs.openTime ?? shop.schedule?.openTime ?? shop.schedule?.startHour, 10 * 60);
      const closeMinutes = getScheduleMinutes(dayHrs.closeTime ?? shop.schedule?.closeTime ?? shop.schedule?.endHour, 20 * 60 + 30);
      const breakRange = resolveDayBreakRange(dayHrs, shop.schedule);

      if (slotMinutes < openMinutes || slotMinutes >= closeMinutes || (slotMinutes + durationMinutes) > closeMinutes) {
        return new Response(JSON.stringify({
          success: false,
          error: 'outside_business_hours',
          message: (slotMinutes + durationMinutes) > closeMinutes && slotMinutes < closeMinutes
            ? `El servicio seleccionado (${durationMinutes} min) supera la hora de cierre (${dayHrs.closeTime || shop.schedule?.closeTime || '20:30'}).`
            : 'Horario fuera del horario comercial.'
        }), {
          status: 400,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }

      if (overlapsBreak(slotMinutes, slotMinutes + durationMinutes, breakRange)) {
        return new Response(JSON.stringify({
          success: false,
          error: 'outside_business_hours',
          message: `El horario coincide con el descanso de mediodía (${breakRange.startStr}–${breakRange.endStr}).`
        }), {
          status: 400,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }

      // Atomic lock per shop to prevent race conditions & double-booking
      return await withShopLock(shopSlug, async () => {
        const appointments = await getShopAppointments(shopSlug);
        const now = Date.now();
        const configuredBarbers = Array.isArray(shop.barbers) && shop.barbers.length > 0
          ? shop.barbers
          : [{ id: 'b1', name: 'Barbero' }];
        const activeBarbers = configuredBarbers.filter(b => b && b.available !== false);
        const barbers = activeBarbers.length > 0 ? activeBarbers : configuredBarbers;

        const reqStart = slotMinutes;
        const reqEnd = slotMinutes + durationMinutes;

        // Active appointments for target date
        const activeDayApts = appointments.filter(a => {
          if (a.date !== date) return false;
          if (a.status === 'confirmed' || a.status === 'seated') return true;
          if (a.status === 'pending' && a.holdExpiresAt && a.holdExpiresAt > now) return true;
          return false;
        });

        const overlapsApt = (a) => {
          const aptTime = a.timeSlot || a.time;
          const aptStart = getScheduleMinutes(aptTime, -1);
          if (aptStart < 0) return false;
          const aptEnd = aptStart + getAppointmentDuration(a, shop);
          return reqStart < aptEnd && reqEnd > aptStart;
        };

        let collision = false;
        let assignedBarber = null;

        if (barbers.length <= 1) {
          // Single-barber shop: any active overlapping appointment or block collides
          collision = activeDayApts.some(a => overlapsApt(a));
          assignedBarber = barbers[0];
        } else if (barberId && barberId !== 'any') {
          const targetBarber = barbers.find(b => b.id === barberId || b.name === barberId);
          if (!targetBarber) {
            return new Response(JSON.stringify({
              success: false,
              error: 'invalid_barber',
              message: 'El barbero seleccionado no está disponible en este salón.'
            }), {
              status: 400,
              headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
            });
          }
          assignedBarber = targetBarber;
          collision = activeDayApts.some(a => overlapsApt(a) && appointmentMatchesBarber(a, targetBarber, barbers));
        } else {
          // Multi-barber shop with barberId === 'any': find first free barber in that interval
          const globalCollision = activeDayApts.some(a => overlapsApt(a) && (!a.barberId || a.barberId === 'any'));
          if (globalCollision) {
            collision = true;
          } else {
            const freeBarber = barbers.find(b => !activeDayApts.some(a => overlapsApt(a) && appointmentMatchesBarber(a, b, barbers)));
            if (!freeBarber) {
              collision = true;
            } else {
              assignedBarber = freeBarber;
            }
          }
        }

        if (collision) {
          return new Response(JSON.stringify({
            success: false,
            error: 'slot_unavailable',
            message: 'El hueco seleccionado ya no está disponible o se solapa con otra cita.'
          }), {
            status: 409,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
          });
        }

        const holdDurationMs = 10 * 60 * 1000; // 10 minutes
        const resolvedBarberId = assignedBarber?.id || barbers[0]?.id || 'any';
        const resolvedBarberName = assignedBarber?.name || barbers[0]?.name || 'Barbero disponible';

        const newId = `apt-${now}-${crypto.randomBytes(3).toString('hex')}`;
        const bookingCode = generateBookingCode();
        const cancelToken = crypto.randomBytes(6).toString('hex');
        const promoRecord = sanitizeBookingPromo(body.promo, notes);

        const newAppointment = {
          id: newId,
          bookingCode,
          cancelToken,
          shopSlug,
          type: 'appointment',
          clientName: effectiveClientName,
          clientPhone: normalizedClientPhone,
          rawPhone: clientPhone,
          ...(matchedClient?.id ? { matchedClientId: matchedClient.id } : {}),
          barberId: resolvedBarberId,
          barberName: resolvedBarberName,
          serviceId: matchedService?.id || serviceId || 'skin-fade',
          serviceName: matchedService?.name || body.serviceName || serviceId || 'Skin Fade',
          durationMinutes,
          price: authoritativePrice,
          priceLabel: matchedService?.priceLabel || (matchedService?.price !== undefined ? `${matchedService.price}€` : ''),
          date,
          timeSlot: slotTime,
          time: slotTime,
          indicativeStyle: indicativeStyle || '',
          notes: notes || '',
          ...(promoRecord ? { promo: promoRecord } : {}),
          rgpdConsent: rgpdConsentRecord,
          status: 'pending',
          createdAt: now,
          holdExpiresAt: now + holdDurationMs
        };

        appointments.push(newAppointment);
        await setShopAppointments(shopSlug, appointments);

        const { cancelToken: _ct, ...safeAppointment } = newAppointment;
        const publicAppointment = {
          ...safeAppointment,
          clientName: trimmedProvidedName || 'Cliente habitual',
          matchedClientId: undefined
        };

        return new Response(JSON.stringify({
          success: true,
          bookingId: newAppointment.id,
          bookingCode,
          cancelToken,
          cancelMinMinutes: getShopCancelMinMinutes(shop),
          promo: promoRecord || null,
          status: 'pending',
          recognizedClient: Boolean(matchedClient),
          holdExpiresAt: newAppointment.holdExpiresAt,
          appointment: publicAppointment,
          message: 'Solicitud enviada con éxito. El barbero revisará tu reserva en unos instantes.'
        }), {
          status: 201,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      });
    }

    // MODE 2: LIVE QUEUE (Turno Rápido Hoy)
    if (type === 'walkin') {
      if (shop.walkInOpen === false) {
        return new Response(JSON.stringify({
          success: false,
          error: 'walkin_closed',
          message: 'Hoy solo atendemos con cita previa. Elige día y hora en la agenda.'
        }), {
          status: 403,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }
      const { barberId, serviceId } = body;
      return await withShopLock(shopSlug, async () => {
        const queue = await getShopQueue(shopSlug);
        const now = Date.now();
        const localNow = getShopLocalNow(shop, now);
        const waitingCount = queue.filter(q => q.status === 'waiting').length;
        const position = waitingCount + 1;
        const waitMinutes = position * 20;

        const newQueueItem = {
          id: `wq-${now}-${Math.random().toString(36).slice(2, 7)}`,
          shopSlug,
          type: 'walkin',
          name: effectiveClientName,
          phone: normalizedClientPhone,
          rawPhone: clientPhone,
          ...(matchedClient?.id ? { matchedClientId: matchedClient.id } : {}),
          barber: barberId || (shop.barbers?.length === 1 ? shop.barbers[0].name : 'Cualquiera'),
          service: serviceId || (shop.services?.[0]?.name || 'Skin Fade Express'),
          indicativeStyle: indicativeStyle || '',
          rgpdConsent: rgpdConsentRecord,
          position,
          waitMinutes,
          status: 'waiting',
          timeIn: localNow.timeStr,
          createdAt: now
        };

        queue.push(newQueueItem);
        await setShopQueue(shopSlug, queue);

        return new Response(JSON.stringify({
          success: true,
          bookingId: newQueueItem.id,
          status: 'waiting',
          recognizedClient: Boolean(matchedClient),
          position,
          waitMinutes,
          message: `¡Te has apuntado a la cola! Eres el número #${position} en turno (~${waitMinutes} min).`
        }), {
          status: 201,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      });
    }

    return new Response(JSON.stringify({ success: false, error: 'invalid_type', message: 'Tipo de reserva debe ser "appointment" o "walkin".' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  return new Response(JSON.stringify({ success: false, error: 'not_found' }), {
    status: 404,
    headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
  });
}
