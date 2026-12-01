import crypto from 'node:crypto';
import {
  getShopsIndex,
  setShopsIndex,
  getShopConfig,
  setShopConfig,
  setShopAppointments,
  setShopQueue,
  setShopClients,
  isBlobsConfigured,
  hashClientIp,
  getRateLimitState,
  setRateLimitState,
  clearRateLimitState,
  appendAuditLog,
  withShopLock
} from './lib/blobsClient.js';

export const config = {
  path: [
    "/api/admin/shops",
    "/api/admin/shops/:shopSlug",
    "/api/admin/shops/:shopSlug/status"
  ]
};

const ADMIN_MAX_FAILED_ATTEMPTS = 5;
const ADMIN_LOCKOUT_SECONDS = 900; // 15 minutes
const ADMIN_LOCKOUT_MS = ADMIN_LOCKOUT_SECONDS * 1000;

const LOCAL_TEST_ADMIN_KEYS = [
  'kutz-super-admin-2026',
  'kutz-superadmin-2026',
  'kutz-master-secret-2026',
  'kutz_super_admin_secret_2026'
];

function safeKeyEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isProductionMode() {
  if (isBlobsConfigured()) return true;
  if (typeof process !== 'undefined' && process.env) {
    if (process.env.CONTEXT === 'production' || process.env.NETLIFY === 'true') return true;
  }
  return false;
}

function sanitizeAdminShop(shop) {
  if (!shop || typeof shop !== 'object') return shop;
  const { pin, ownerPin, ...rest } = shop;
  return {
    ...rest,
    hasPin: Boolean(pin || shop.hasPin),
    hasOwnerPin: Boolean(ownerPin || shop.hasOwnerPin)
  };
}

export default async function handler(request, context) {
  const url = new URL(request.url);
  const method = request.method;

  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-admin-key'
      }
    });
  }

  const adminKey = String(request.headers.get('x-admin-key') || url.searchParams.get('adminKey') || '').trim();
  const ipHash = hashClientIp(request);

  const authFailure = await withShopLock(`ratelimit:__superadmin__:${ipHash}`, async () => {
    const now = Date.now();
    const rateState = await getRateLimitState('__superadmin__', ipHash);

    if (rateState?.blockedUntil && rateState.blockedUntil > now) {
      const retryAfterSeconds = Math.max(1, Math.ceil((rateState.blockedUntil - now) / 1000));
      return new Response(
        JSON.stringify({
          success: false,
          error: 'rate_limited',
          message: 'Demasiados intentos fallidos. Espera 15 minutos antes de volver a intentarlo.',
          retryAfterSeconds
        }),
        {
          status: 429,
          headers: {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*',
            'Retry-After': String(retryAfterSeconds)
          }
        }
      );
    }

    const envSecret = (typeof process !== 'undefined' && process.env?.ADMIN_SECRET)
      ? String(process.env.ADMIN_SECRET).trim()
      : '';

    if (isProductionMode() && !envSecret) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'admin_not_configured',
          message: 'ADMIN_SECRET no está configurado en el servidor.'
        }),
        {
          status: 503,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        }
      );
    }

    let isValid = false;
    if (adminKey) {
      if (envSecret && safeKeyEqual(adminKey, envSecret)) {
        isValid = true;
      } else if (!isProductionMode() && LOCAL_TEST_ADMIN_KEYS.some((k) => safeKeyEqual(adminKey, k))) {
        isValid = true;
      }
    }

    if (!isValid) {
      const expired = Boolean(rateState?.blockedUntil && rateState.blockedUntil <= now);
      const prevAttempts = rateState && !expired ? Number(rateState.attempts) || 0 : 0;
      const nextAttempts = prevAttempts + 1;

      if (nextAttempts >= ADMIN_MAX_FAILED_ATTEMPTS) {
        const blockedUntil = now + ADMIN_LOCKOUT_MS;
        await setRateLimitState('__superadmin__', ipHash, {
          attempts: nextAttempts,
          blockedUntil,
          updatedAt: now
        });
        await appendAuditLog('__superadmin__', 'admin_lockout', { ipHash, attempts: nextAttempts });
        return new Response(
          JSON.stringify({
            success: false,
            error: 'rate_limited',
            message: 'Demasiados intentos fallidos. Espera 15 minutos antes de volver a intentarlo.',
            retryAfterSeconds: ADMIN_LOCKOUT_SECONDS
          }),
          {
            status: 429,
            headers: {
              'Content-Type': 'application/json',
              'Access-Control-Allow-Origin': '*',
              'Retry-After': String(ADMIN_LOCKOUT_SECONDS)
            }
          }
        );
      }

      await setRateLimitState('__superadmin__', ipHash, {
        attempts: nextAttempts,
        blockedUntil: null,
        updatedAt: now
      });

      return new Response(
        JSON.stringify({
          success: false,
          error: 'unauthorized',
          message: 'Clave de Super-Admin requerida.',
          remainingAttempts: Math.max(0, ADMIN_MAX_FAILED_ATTEMPTS - nextAttempts)
        }),
        {
          status: 401,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        }
      );
    }

    if (rateState && (rateState.attempts > 0 || rateState.blockedUntil)) {
      await clearRateLimitState('__superadmin__', ipHash);
    }
    return null;
  });

  if (authFailure) {
    return authFailure;
  }

  // --- ROUTE 1: GET /api/admin/shops ---
  if (method === 'GET') {
    const index = await getShopsIndex();
    const rawShops = Array.isArray(index.shops) ? index.shops : [];
    const enrichedShops = await Promise.all(
      rawShops.map(async (s) => {
        const cfg = await getShopConfig(s.slug);
        if (!cfg) return sanitizeAdminShop(s);
        return sanitizeAdminShop({
          ...s,
          name: cfg.name || s.name,
          subtitle: cfg.subtitle || '',
          status: cfg.status || s.status || 'active',
          pin: cfg.pin || s.pin || '1234',
          ownerPin: cfg.ownerPin || '',
          phone: cfg.phone || s.phone || '',
          address: cfg.address || s.address || '',
          description: cfg.description || '',
          instagramBarber: cfg.instagramBarber || '',
          instagramSalon: cfg.instagramSalon || '',
          googleReviewUrl: cfg.googleReviewUrl || '',
          barberCount: Array.isArray(cfg.barbers) ? cfg.barbers.length : (s.barberCount || 1),
          servicesCount: Array.isArray(cfg.services) ? cfg.services.length : (s.servicesCount || 1),
          barbers: cfg.barbers || [],
          services: cfg.services || [],
          schedule: cfg.schedule || {}
        });
      })
    );
    return new Response(JSON.stringify({ success: true, shops: enrichedShops }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  // --- ROUTE 2: POST /api/admin/shops (Provision New Tenant) ---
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

    const { slug, name, pin, ownerPin, address, phone, barbers, services, schedule } = body;
    if (!slug || !name || !pin) {
      return new Response(JSON.stringify({ success: false, error: 'validation_error', message: 'Slug, nombre y PIN son campos obligatorios.' }), {
        status: 422,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
      });
    }

    const cleanPin = String(pin).trim();
    if (!/^\d{4}$/.test(cleanPin)) {
      return new Response(JSON.stringify({ success: false, error: 'invalid_pin', message: 'El PIN debe tener exactamente 4 dígitos numéricos.' }), {
        status: 422,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
      });
    }

    const cleanOwnerPin = ownerPin !== undefined && ownerPin !== null && String(ownerPin).trim() !== ''
      ? String(ownerPin).trim()
      : '';
    if (cleanOwnerPin && !/^\d{4}$/.test(cleanOwnerPin)) {
      return new Response(JSON.stringify({ success: false, error: 'invalid_owner_pin', message: 'El PIN privado de caja debe tener 4 dígitos.' }), {
        status: 422,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
      });
    }

    const cleanSlug = String(slug).toLowerCase().trim().replace(/[^a-z0-9-]/g, '-');
    const index = await getShopsIndex();
    if (index.shops.some(s => s.slug === cleanSlug)) {
      return new Response(JSON.stringify({ success: false, error: 'slug_exists', message: 'Ya existe una barbería con este slug.' }), {
        status: 409,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
      });
    }

    const newShop = {
      slug: cleanSlug,
      name: String(name).trim(),
      subtitle: body.subtitle ? String(body.subtitle).trim() : '',
      pin: cleanPin,
      ...(cleanOwnerPin ? { ownerPin: cleanOwnerPin } : {}),
      status: 'active',
      phone: phone || '',
      address: address || '',
      description: body.description || '',
      instagramBarber: body.instagramBarber || '',
      instagramSalon: body.instagramSalon || '',
      googleReviewUrl: body.googleReviewUrl || '',
      timezone: body.timezone || '',
      logo: body.logo || 'https://luminadesk-gary.netlify.app/pwa-192x192.png',
      barbers: Array.isArray(barbers) && barbers.length > 0 ? barbers : [
        { id: 'b1', name: 'Barbero 1', specialty: 'Degradados' }
      ],
      services: Array.isArray(services) && services.length > 0 ? services : [
        { id: 'corte', name: 'Corte Clásico', durationMinutes: 30, price: 15 }
      ],
      schedule: schedule || {
        openTime: '10:00',
        closeTime: '20:00',
        slotMinutes: 30,
        slotIntervalMinutes: 30,
        workDays: [1, 2, 3, 4, 5, 6],
        daysOpen: [1, 2, 3, 4, 5, 6]
      },
      createdAt: Date.now(),
      updatedAt: Date.now()
    };

    await setShopConfig(cleanSlug, newShop);
    await setShopAppointments(cleanSlug, []);
    await setShopQueue(cleanSlug, []);
    await setShopClients(cleanSlug, []);

    index.shops.push({
      slug: cleanSlug,
      name: newShop.name,
      status: newShop.status,
      hasPin: true,
      hasOwnerPin: Boolean(cleanOwnerPin),
      phone: newShop.phone,
      address: newShop.address,
      barberCount: newShop.barbers.length,
      servicesCount: newShop.services.length,
      createdAt: newShop.createdAt
    });
    await setShopsIndex(index);

    return new Response(JSON.stringify({ success: true, slug: cleanSlug, shop: sanitizeAdminShop(newShop) }), {
      status: 201,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  // --- ROUTE 3: PUT or PATCH /api/admin/shops/:shopSlug (Update Tenant or 1-Click Status) ---
  if (method === 'PUT' || method === 'PATCH') {
    let targetSlug = context?.params?.shopSlug;
    if (!targetSlug) {
      const match = url.pathname.match(/\/api\/admin\/shops\/([^/]+)/);
      targetSlug = match ? match[1] : null;
    }

    if (targetSlug === 'status') {
      const parts = url.pathname.split('/').filter(Boolean);
      const idx = parts.indexOf('shops');
      if (idx !== -1 && parts[idx + 1] && parts[idx + 1] !== 'status') {
        targetSlug = parts[idx + 1];
      }
    }

    if (!targetSlug) {
      return new Response(JSON.stringify({ success: false, error: 'missing_shop_slug' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
      });
    }

    const existingShop = await getShopConfig(targetSlug);
    if (!existingShop) {
      return new Response(JSON.stringify({ success: false, error: 'shop_not_found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
      });
    }

    let patch;
    try {
      patch = await request.json();
    } catch {
      return new Response(JSON.stringify({ success: false, error: 'invalid_json' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
      });
    }

    let nextPin = existingShop.pin;
    if (patch.pin !== undefined && String(patch.pin).trim() !== '') {
      const trimmedPin = String(patch.pin).trim();
      if (!/^\d{4}$/.test(trimmedPin)) {
        return new Response(JSON.stringify({ success: false, error: 'invalid_pin', message: 'El PIN debe tener exactamente 4 dígitos numéricos.' }), {
          status: 422,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }
      nextPin = trimmedPin;
    }

    let nextOwnerPin = existingShop.ownerPin;
    if (patch.ownerPin !== undefined) {
      const trimmedOwner = patch.ownerPin === null ? '' : String(patch.ownerPin).trim();
      if (trimmedOwner === '') {
        nextOwnerPin = undefined;
      } else if (!/^\d{4}$/.test(trimmedOwner)) {
        return new Response(JSON.stringify({ success: false, error: 'invalid_owner_pin', message: 'El PIN privado de caja debe tener 4 dígitos.' }), {
          status: 422,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      } else {
        nextOwnerPin = trimmedOwner;
      }
    }

    const mergedSchedule = patch.schedule
      ? {
          ...(existingShop.schedule || {}),
          ...patch.schedule,
          hoursByDay: {
            ...(existingShop.schedule?.hoursByDay || {}),
            ...(patch.schedule?.hoursByDay || {})
          }
        }
      : existingShop.schedule;

    const { pin: _discardPatchPin, ownerPin: _discardPatchOwnerPin, ...safePatch } = patch;
    const updatedShop = {
      ...existingShop,
      ...safePatch,
      pin: nextPin,
      ...(mergedSchedule ? { schedule: mergedSchedule } : {}),
      slug: existingShop.slug,
      updatedAt: Date.now()
    };
    if (nextOwnerPin) {
      updatedShop.ownerPin = nextOwnerPin;
    } else {
      delete updatedShop.ownerPin;
    }

    await setShopConfig(targetSlug, updatedShop);

    const index = await getShopsIndex();
    index.shops = index.shops.map(s => s.slug === targetSlug ? {
      ...s,
      name: updatedShop.name,
      status: updatedShop.status,
      hasPin: Boolean(updatedShop.pin),
      hasOwnerPin: Boolean(updatedShop.ownerPin),
      phone: updatedShop.phone,
      address: updatedShop.address,
      barberCount: updatedShop.barbers?.length || s.barberCount,
      servicesCount: updatedShop.services?.length || s.servicesCount
    } : s);
    await setShopsIndex(index);

    return new Response(JSON.stringify({ success: true, slug: targetSlug, shop: sanitizeAdminShop(updatedShop) }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  return new Response(JSON.stringify({ success: false, error: 'method_not_allowed' }), {
    status: 405,
    headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
  });
}
