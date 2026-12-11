import { getStore } from '@netlify/blobs';
import crypto from 'node:crypto';

// Memory store fallback for local tests and environments without Netlify credentials
const memoryStore = new Map();
const memoryEtags = new Map();
let memoryEtagSeq = 0;

function nextMemEtag() {
  memoryEtagSeq += 1;
  return `"mem-${memoryEtagSeq}"`;
}

export const STORE_NAME = 'kutz_platform';
export const DEFAULT_SHOP_SLUG = 'kutz-madrid';

export const DEFAULT_SHOP_CONFIG = {
  slug: 'kutz-madrid',
  name: 'KUTZ // BARBER STUDIO',
  pin: '1234',
  status: 'active',
  phone: '+34 912 345 678',
  address: 'Calle de Fuencarral 42, Madrid',
  logo: 'https://luminadesk-gary.netlify.app/pwa-192x192.png',
  barbers: [
    { id: 'rex', name: 'REX', specialty: 'Degradados & Skin Fade', avatar: 'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?auto=format&fit=crop&q=80&w=300' },
    { id: 'kiko', name: 'KIKO', specialty: 'Corte & Street', avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&q=80&w=300' },
    { id: 'nico', name: 'NICO', specialty: 'Barba & Tijera', avatar: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&q=80&w=300' }
  ],
  services: [
    { id: 'skin-fade', name: 'Skin Fade #000 + Navaja', durationMinutes: 30, price: 18, description: 'Degradado afeitado a cero con navaja y acabado mate' },
    { id: 'taper-fade', name: 'Low Taper + Ritual Toalla', durationMinutes: 35, price: 20, description: 'Taper bajo pulido con toalla caliente infusionada' },
    { id: 'beard-ritual', name: 'Barba & Vapor de Ozono', durationMinutes: 25, price: 15, description: 'Afeitado clásico con vaporizador y bálsamo' },
    { id: 'full-combo', name: 'Full Combo (Corte + Barba)', durationMinutes: 50, price: 30, description: 'Servicio completo de corte degradado y arreglo de barba' }
  ],
  schedule: {
    openTime: '10:00',
    closeTime: '20:30',
    slotIntervalMinutes: 30,
    workDays: [1, 2, 3, 4, 5, 6],
    daysOpen: [1, 2, 3, 4, 5, 6] // Mon-Sat
  },
  createdAt: 1763000000000,
  updatedAt: 1763000000000
};

export const DEFAULT_CLIENTS = [
  {
    id: '1',
    name: 'Marcos Varela',
    phone: '+34 611 223 344',
    treatment: 'Mid Fade + Barba',
    treatments: [
      {
        id: 't-1',
        name: 'Mid Fade + Barba',
        formula: 'Base #0.5 → Peine #1.5 palanca abierta. Barba perfilada con navaja',
        notes: 'Remolino en coronilla derecha; peinar hacia adelante',
        date: '28 Oct 2026',
        timestamp: 1761609600000
      }
    ],
    reliabilityScore: 100,
    noShowCount: 0
  },
  {
    id: '2',
    name: 'Dani Morales',
    phone: '+34 633 445 566',
    treatment: 'Low Taper + Ritual Toalla',
    treatments: [
      {
        id: 't-2',
        name: 'Low Taper + Ritual Toalla',
        formula: 'Taper bajo en patillas y nuca. Tijera texturizada superior',
        notes: 'Piel sensible en cuello; usar loción sin alcohol',
        date: '29 Oct 2026',
        timestamp: 1761696000000
      }
    ],
    reliabilityScore: 95,
    noShowCount: 0
  },
  {
    id: '3',
    name: 'Álex Rivera',
    phone: '+34 622 334 455',
    treatment: 'Skin Fade #000 + Navaja',
    treatments: [
      {
        id: 't-3',
        name: 'Skin Fade #000 + Navaja',
        formula: 'Base Shaver #000 → #0.5 → #1.5. Acabado mate polvo volumen',
        notes: 'Pelo grueso muy denso. Pulir bien zona occipital',
        date: '29 Oct 2026',
        timestamp: 1761696000000
      }
    ],
    reliabilityScore: 100,
    noShowCount: 0
  }
];

export function isBlobsConfigured() {
  if (typeof process === 'undefined' || !process.env) return false;
  return Boolean(
    process.env.NETLIFY_BLOBS_CONTEXT ||
    (process.env.NETLIFY_SITE_ID && process.env.NETLIFY_TOKEN) ||
    (process.env.NETLIFY && process.env.NETLIFY_SITE_ID)
  );
}

export function resetMemoryStore() {
  memoryStore.clear();
  memoryEtags.clear();
  memoryEtagSeq = 0;
  resetShopLocks();
}

export function getKutzStore() {
  let realStore = null;
  if (isBlobsConfigured()) {
    try {
      realStore = getStore({
        name: STORE_NAME,
        consistency: 'strong'
      });
    } catch (err) {
      console.warn('[BlobsClient] Netlify Blobs init fallback to memory:', err?.message);
    }
  }

  const normalizeWriteResult = (res) => {
    if (res && typeof res === 'object' && 'modified' in res) {
      return { etag: res.etag ?? null, modified: Boolean(res.modified) };
    }
    return { etag: res?.etag ?? null, modified: true };
  };

  const memAdapter = {
    async get(key, options = {}) {
      const val = memoryStore.get(key);
      if (val === undefined || val === null) return null;
      if (options.type === 'json') {
        try {
          return typeof val === 'string' ? JSON.parse(val) : val;
        } catch {
          return null;
        }
      }
      return val;
    },
    async getWithMetadata(key, options = {}) {
      const val = memoryStore.get(key);
      if (val === undefined || val === null) return null;
      let data = val;
      if (options.type === 'json') {
        try {
          data = typeof val === 'string' ? JSON.parse(val) : val;
        } catch {
          return null;
        }
      }
      return { data, etag: memoryEtags.get(key) || null, metadata: {} };
    },
    async getJSON(key) {
      const val = memoryStore.get(key);
      if (val === undefined || val === null) return null;
      try {
        return typeof val === 'string' ? JSON.parse(val) : val;
      } catch {
        return null;
      }
    },
    async set(key, value, options = {}) {
      const exists = memoryStore.has(key);
      const currentEtag = memoryEtags.get(key) || null;
      if (options?.onlyIfNew && exists) {
        return { etag: currentEtag, modified: false };
      }
      if (options?.onlyIfMatch && (!exists || currentEtag !== options.onlyIfMatch)) {
        return { etag: currentEtag, modified: false };
      }
      memoryStore.set(key, typeof value === 'string' ? value : JSON.stringify(value));
      const etag = nextMemEtag();
      memoryEtags.set(key, etag);
      return { etag, modified: true };
    },
    async setJSON(key, value, options = {}) {
      return this.set(key, JSON.stringify(value), options);
    },
    async delete(key) {
      memoryStore.delete(key);
      memoryEtags.delete(key);
    },
    async list(options = {}) {
      const prefix = options.prefix || '';
      const blobs = [];
      for (const [k] of memoryStore.entries()) {
        if (k.startsWith(prefix)) {
          blobs.push({ key: k });
        }
      }
      return { blobs };
    }
  };

  if (!realStore) return memAdapter;

  return {
    async get(key, options = {}) {
      try {
        return await realStore.get(key, options);
      } catch (err) {
        if (isBlobsConfigured()) throw err;
        return memAdapter.get(key, options);
      }
    },
    async getWithMetadata(key, options = {}) {
      if (typeof realStore.getWithMetadata === 'function') {
        return await realStore.getWithMetadata(key, options);
      }
      const data = await this.get(key, options);
      return data === null ? null : { data, etag: null, metadata: {} };
    },
    async getJSON(key) {
      try {
        if (typeof realStore.getJSON === 'function') {
          return await realStore.getJSON(key);
        }
        return await realStore.get(key, { type: 'json' });
      } catch (err) {
        if (isBlobsConfigured()) throw err;
        return memAdapter.getJSON(key);
      }
    },
    async set(key, value, options) {
      const serialized = typeof value === 'string' ? value : JSON.stringify(value);
      try {
        const rawRes = await realStore.set(key, serialized, options);
        const result = normalizeWriteResult(rawRes);
        if (result.modified) {
          memoryStore.set(key, serialized);
          if (result.etag) memoryEtags.set(key, result.etag);
        }
        return result;
      } catch (err) {
        if (options?.onlyIfMatch || options?.onlyIfNew || isBlobsConfigured()) throw err;
        return await memAdapter.set(key, serialized, options);
      }
    },
    async setJSON(key, value, options) {
      const serialized = JSON.stringify(value);
      try {
        const rawRes =
          typeof realStore.setJSON === 'function'
            ? await realStore.setJSON(key, value, options)
            : await realStore.set(key, serialized, options);
        const result = normalizeWriteResult(rawRes);
        if (result.modified) {
          memoryStore.set(key, serialized);
          if (result.etag) memoryEtags.set(key, result.etag);
        }
        return result;
      } catch (err) {
        if (options?.onlyIfMatch || options?.onlyIfNew || isBlobsConfigured()) throw err;
        return await memAdapter.setJSON(key, value, options);
      }
    },
    async delete(key) {
      try {
        await realStore.delete(key);
      } catch (err) {
        if (isBlobsConfigured()) throw err;
      }
      await memAdapter.delete(key);
    },
    async list(options = {}) {
      try {
        return await realStore.list(options);
      } catch (err) {
        if (isBlobsConfigured()) throw err;
        return memAdapter.list(options);
      }
    }
  };
}

// Phone normalization helper (last 9 digits)
export function normalizePhone(phone) {
  if (!phone) return '';
  const digits = String(phone).replace(/\D/g, '');
  return digits.length >= 9 ? digits.slice(-9) : digits;
}

export function normalizePhoneKey(phone) {
  const norm = normalizePhone(phone);
  return norm.length >= 9 ? norm : '';
}

function isGenericClientName(name) {
  const clean = String(name || '').trim().toLowerCase();
  return !clean || clean === 'cliente' || clean === 'cliente habitual' || clean === 'cliente en salón' || clean === 'clienta en salón';
}

function mergeClientTreatmentsList(existingList = [], incomingList = []) {
  const byKey = new Map();
  const pushItem = (t, preferIncoming = false) => {
    if (!t || typeof t !== 'object') return;
    const key = t.id ? `id:${String(t.id)}` : `sig:${t.date || ''}|${t.name || ''}|${t.formula || ''}`;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, { ...t });
    } else {
      const merged = preferIncoming ? { ...prev, ...t } : { ...t, ...prev };
      const mergedBefore = t.beforePhoto || t.photos?.before || prev.beforePhoto || prev.photos?.before || '';
      const mergedAfter = t.afterPhoto || t.photos?.after || prev.afterPhoto || prev.photos?.after || '';
      merged.beforePhoto = mergedBefore;
      merged.afterPhoto = mergedAfter;
      merged.photo = t.photo || prev.photo || '';
      if (t.photos || prev.photos || mergedBefore || mergedAfter) {
        merged.photos = {
          ...(prev.photos || {}),
          ...(t.photos || {}),
          ...(mergedBefore ? { before: mergedBefore } : {}),
          ...(mergedAfter ? { after: mergedAfter } : {})
        };
      }
      byKey.set(key, merged);
    }
  };
  (Array.isArray(existingList) ? existingList : []).forEach((t) => pushItem(t, false));
  (Array.isArray(incomingList) ? incomingList : []).forEach((t) => pushItem(t, true));
  return Array.from(byKey.values()).sort((a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0));
}

export function normalizeBono(b) {
  if (!b || typeof b !== 'object') return b;
  const label = String(b.title || b.name || 'Bono VIP').trim();
  const total = Math.max(1, Number(b.total ?? b.totalSessions ?? 4) || 4);
  const used = Math.max(0, Math.min(total, Number(b.used ?? b.usedSessions ?? 0) || 0));
  return {
    ...b,
    title: label,
    name: label,
    total,
    used,
    totalSessions: total,
    usedSessions: used
  };
}

function mergeClientBonosList(existingList = [], incomingList = []) {
  const byKey = new Map();
  const pushBono = (raw) => {
    if (!raw || typeof raw !== 'object') return;
    const b = normalizeBono(raw);
    const key = b.id ? `id:${String(b.id)}` : `title:${String(b.title || b.name || '')}`;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, b);
    } else {
      const total = Math.max(Number(prev.total || 0), Number(b.total || 0));
      const used = Math.min(total, Math.max(Number(prev.used || 0), Number(b.used || 0)));
      byKey.set(key, {
        ...prev,
        ...b,
        total,
        used,
        totalSessions: total,
        usedSessions: used
      });
    }
  };
  (Array.isArray(existingList) ? existingList : []).forEach(pushBono);
  (Array.isArray(incomingList) ? incomingList : []).forEach(pushBono);
  return Array.from(byKey.values());
}

function mergeClientConsent(existingConsent, incomingConsent) {
  if (incomingConsent?.revokedAt) return incomingConsent;
  if (existingConsent?.revokedAt && !incomingConsent?.signedAt) return existingConsent;
  if (existingConsent?.signed && !incomingConsent?.signed) return existingConsent;
  return incomingConsent || existingConsent;
}

export function mergeClientRecords(existing, incoming, { isSameId = false } = {}) {
  if (!existing) return incoming;
  if (!incoming) return existing;

  const sameId = isSameId || String(existing.id) === String(incoming.id);
  const now = Date.now();

  if (sameId) {
    return {
      ...existing,
      ...incoming,
      id: String(existing.id),
      name: !isGenericClientName(incoming.name) ? incoming.name : (existing.name || incoming.name || ''),
      phone: incoming.phone || existing.phone || '',
      avatar: incoming.avatar || existing.avatar || '',
      photo: incoming.photo || existing.photo || '',
      treatments: Array.isArray(incoming.treatments) ? incoming.treatments : (existing.treatments || []),
      bonos: Array.isArray(incoming.bonos) ? incoming.bonos : (existing.bonos || []),
      consent: mergeClientConsent(existing.consent, incoming.consent),
      updatedAt: Math.max(Number(existing.updatedAt || 0), Number(incoming.updatedAt || 0), now),
    };
  }

  // Phone-collision merge between distinct records: preserve canonical ID & all existing history/bonos
  const existingLast = String(existing.lastVisit || '').trim();
  const incomingLast = String(incoming.lastVisit || '').trim();
  const isWeakLast = (v) => !v || v === 'Alta QR' || v === 'Alta nueva';
  const mergedLastVisit = !isWeakLast(existingLast)
    ? existingLast
    : (!isWeakLast(incomingLast) ? incomingLast : existingLast || incomingLast);

  return {
    ...incoming,
    ...existing,
    id: String(existing.id),
    name: !isGenericClientName(existing.name) ? existing.name : (incoming.name || existing.name || ''),
    phone: existing.phone || incoming.phone || '',
    email: existing.email || incoming.email || '',
    avatar: existing.avatar || incoming.avatar || '',
    photo: existing.photo || incoming.photo || '',
    indicativeStyle: existing.indicativeStyle || incoming.indicativeStyle || '',
    treatment: existing.treatment || incoming.treatment || '',
    formula: existing.formula || incoming.formula || '',
    notes: existing.notes || incoming.notes || '',
    lastVisit: mergedLastVisit,
    noShowCount: Math.max(Number(existing.noShowCount || 0), Number(incoming.noShowCount || 0)),
    completedVisits: Math.max(Number(existing.completedVisits || 0), Number(incoming.completedVisits || 0)),
    isWalkInOnly: Boolean(existing.isWalkInOnly || incoming.isWalkInOnly),
    reliabilityScore:
      existing.reliabilityScore !== undefined
        ? Number(existing.reliabilityScore)
        : (incoming.reliabilityScore !== undefined ? Number(incoming.reliabilityScore) : 100),
    bonos: mergeClientBonosList(existing.bonos, incoming.bonos),
    treatments: mergeClientTreatmentsList(existing.treatments, incoming.treatments),
    consent: mergeClientConsent(existing.consent, incoming.consent),
    updatedAt: Math.max(Number(existing.updatedAt || 0), Number(incoming.updatedAt || 0), now),
  };
}

export function dedupeClientsByPhone(list = []) {
  if (!Array.isArray(list)) return [];
  const result = [];
  const idxById = new Map();
  const idxByPhone = new Map();

  for (const item of list) {
    if (!item || !item.id) continue;
    const idStr = String(item.id);
    const phoneKey = normalizePhoneKey(item.phone);

    let matchIdx = idxById.get(idStr);
    let matchedSameId = matchIdx !== undefined;
    if (matchIdx === undefined && phoneKey) {
      matchIdx = idxByPhone.get(phoneKey);
      matchedSameId = false;
    }

    if (matchIdx !== undefined) {
      const merged = mergeClientRecords(result[matchIdx], item, { isSameId: matchedSameId });
      result[matchIdx] = merged;
      idxById.set(String(merged.id), matchIdx);
      const mergedPhoneKey = normalizePhoneKey(merged.phone);
      if (mergedPhoneKey) idxByPhone.set(mergedPhoneKey, matchIdx);
    } else {
      const nextIdx = result.length;
      result.push(item);
      idxById.set(idStr, nextIdx);
      if (phoneKey) idxByPhone.set(phoneKey, nextIdx);
    }
  }
  return result;
}

export function upsertClientRecord(list = [], incomingClient) {
  const cleanList = dedupeClientsByPhone(Array.isArray(list) ? list : []);
  if (!incomingClient || !incomingClient.id) {
    return { clients: cleanList, client: incomingClient || null, merged: false };
  }
  const incomingId = String(incomingClient.id);
  const incomingPhoneKey = normalizePhoneKey(incomingClient.phone);

  let idx = cleanList.findIndex((c) => String(c.id) === incomingId);
  let isSameId = idx !== -1;
  if (idx === -1 && incomingPhoneKey) {
    idx = cleanList.findIndex((c) => normalizePhoneKey(c.phone) === incomingPhoneKey);
    isSameId = false;
  }

  if (idx !== -1) {
    const mergedClient = mergeClientRecords(cleanList[idx], incomingClient, { isSameId });
    const nextList = cleanList.map((c, i) => (i === idx ? mergedClient : c));
    const finalClients = dedupeClientsByPhone(nextList);
    const canonical = finalClients.find((c) => String(c.id) === String(mergedClient.id)) || mergedClient;
    return { clients: finalClients, client: canonical, merged: true };
  }

  const finalClients = dedupeClientsByPhone([incomingClient, ...cleanList]);
  const canonical = finalClients.find((c) => String(c.id) === incomingId) || incomingClient;
  return { clients: finalClients, client: canonical, merged: false };
}

// Shop Config Accessor with auto-seed fallback
export async function getShopConfig(shopSlug) {
  const store = getKutzStore();
  const key = `shops/${shopSlug}/config`;
  let config = await store.getJSON(key);
  if (!config && (shopSlug === DEFAULT_SHOP_SLUG || shopSlug === 'default')) {
    config = { ...DEFAULT_SHOP_CONFIG, slug: shopSlug };
    await store.setJSON(key, config);
  } else if (!config && shopSlug === 'barberia-rex') {
    config = {
      ...DEFAULT_SHOP_CONFIG,
      slug: 'barberia-rex',
      name: 'KUTZ // Barbería Rex',
      pin: '7890',
      address: 'Avenida Gran Vía 45, Valencia',
      phone: '+34 611 998 877'
    };
    await store.setJSON(key, config);
  } else if (shopSlug === 'joseh-barber' && (!config || Number(config.configVersion || 1) < 2)) {
    config = {
      ...(config || {}),
      slug: 'joseh-barber',
      name: "CM Salón D’ Campodónico",
      subtitle: 'Joseh_barber.style · Master Barber',
      pin: config?.pin || '2023',
      timezone: 'Atlantic/Canary',
      logo: 'https://luminadesk-gary.netlify.app/pwa-192x192.png',
      address: 'Av. Alcalde Ginés de la Hoz, 2, Bajo Izq., 35500 Arrecife, Lanzarote',
      phone: '689 014 014',
      description:
        'Barbero profesional con más de 10 años de experiencia 🌟🌟🌟🌟🌟 (4.8/5 en Arrecife). Especialista en degradados de alta precisión (Skin Fade & Taper), visagismo, perfilado de barba a navaja, colorimetría masculina y asesoramiento de imagen VIP.',
      instagramBarber: 'joseh_barber.style',
      instagramSalon: 'cm.salondcampodonico',
      googleReviewUrl:
        "https://www.google.com/maps/search/?api=1&query=CM+Sal%C3%B3n+D%27+Campod%C3%B3nico+Av.+Alcalde+Gin%C3%A9s+de+la+Hoz+2+Arrecife",
      status: 'active',
      configVersion: 2,
      barbers: [
        {
          id: 'joseh',
          name: 'José (Joseh_barber.style)',
          role: 'Master Barber · +10 años exp. 🌟🌟🌟🌟🌟',
          specialty: 'Degradados, Barba & Color',
          available: true
        }
      ],
      services: [
        { id: 's1', name: 'Lunes a jueves Corte (incluye cejas)', durationMinutes: 60, price: 20, priceLabel: '20€', dayGroup: 'mon-thu' },
        { id: 's2', name: 'Viernes y Sábado Corte', durationMinutes: 60, price: 20, priceLabel: '20€', dayGroup: 'fri-sat' },
        { id: 's3', name: 'Viernes y Sábado Corte y cejas', durationMinutes: 60, price: 23, priceLabel: '23€', dayGroup: 'fri-sat' },
        { id: 's4', name: 'Corte y barba (incluye cejas)', durationMinutes: 60, price: 30, priceLabel: '30€', dayGroup: 'all' },
        { id: 's5', name: 'Barba (incluye contornos y cejas)', durationMinutes: 30, price: 15, priceLabel: '15€', dayGroup: 'all' },
        { id: 's6', name: 'Cejas', durationMinutes: 15, price: 5, priceLabel: '5€', dayGroup: 'all' },
        { id: 's7', name: 'Lavado cabello', durationMinutes: 15, price: 5, priceLabel: '5€', dayGroup: 'all' },
        { id: 's8', name: 'Perfilados (incluye cejas)', durationMinutes: 30, price: 10, priceLabel: '10€', dayGroup: 'all' },
        { id: 's9', name: 'Tinte semipermanente en cejas', durationMinutes: 15, price: 5, priceLabel: '5€', dayGroup: 'all' },
        { id: 's10', name: 'Tinte semipermanente en barba', durationMinutes: 30, price: 10, priceLabel: '10€', dayGroup: 'all' },
        { id: 's11', name: 'Mascarilla facial con exfoliante', durationMinutes: 30, price: 15, priceLabel: '15€', dayGroup: 'all' },
        { id: 's12', name: 'Mechas o mechón', durationMinutes: 60, price: 20, priceLabel: 'desde 20€/35€', dayGroup: 'all' },
        { id: 's13', name: 'Mechas o mechón blanco', durationMinutes: 90, price: 40, priceLabel: '40€/50€', dayGroup: 'all' },
        { id: 's14', name: 'Tinte superior', durationMinutes: 60, price: 25, priceLabel: 'desde 25€/45€', dayGroup: 'all' },
        { id: 's15', name: 'Tinte completo blanco', durationMinutes: 120, price: 60, priceLabel: 'desde 60€/70€/80€/100€', dayGroup: 'all' },
        { id: 's16', name: 'Color semipermanente añadido', durationMinutes: 15, price: 5, priceLabel: '5€ cada uno', dayGroup: 'all' }
      ],
      schedule: {
        startHour: 9,
        endHour: 20,
        openTime: '10:00',
        closeTime: '18:00',
        slotMinutes: 60,
        slotIntervalMinutes: 60,
        workDays: [1, 2, 3, 4, 5, 6],
        hoursByDay: {
          1: { openTime: '10:00', closeTime: '18:00' },
          2: { openTime: '10:00', closeTime: '18:00' },
          3: { openTime: '10:00', closeTime: '18:00' },
          4: { openTime: '10:00', closeTime: '18:00' },
          5: { openTime: '09:00', closeTime: '20:30' },
          6: { openTime: '09:00', closeTime: '15:00' }
        }
      },
      updatedAt: Date.now()
    };
    await store.setJSON(key, config);
  }
  return config;
}

export async function setShopConfig(shopSlug, config) {
  const store = getKutzStore();
  await store.setJSON(`shops/${shopSlug}/config`, config);
  await bumpShopVersion(shopSlug);
}

// Appointments Accessor
export async function getShopAppointments(shopSlug) {
  const store = getKutzStore();
  const appointments = await store.getJSON(`shops/${shopSlug}/appointments`);
  return Array.isArray(appointments) ? appointments : [];
}

export async function setShopAppointments(shopSlug, appointments) {
  const store = getKutzStore();
  await store.setJSON(`shops/${shopSlug}/appointments`, appointments);
  await bumpShopVersion(shopSlug);
}

// Queue Accessor
export async function getShopQueue(shopSlug) {
  const store = getKutzStore();
  const queue = await store.getJSON(`shops/${shopSlug}/queue`);
  return Array.isArray(queue) ? queue : [];
}

export async function setShopQueue(shopSlug, queue) {
  const store = getKutzStore();
  await store.setJSON(`shops/${shopSlug}/queue`, queue);
  await bumpShopVersion(shopSlug);
}

// Clients Accessor
export async function getShopClients(shopSlug) {
  const store = getKutzStore();
  const key = `shops/${shopSlug}/clients`;
  let clients = await store.getJSON(key);
  if (!clients && (shopSlug === DEFAULT_SHOP_SLUG || shopSlug === 'default')) {
    clients = DEFAULT_CLIENTS;
    await store.setJSON(key, clients);
  } else if (Array.isArray(clients) && shopSlug !== DEFAULT_SHOP_SLUG && shopSlug !== 'default') {
    // Strip any accidentally seeded Madrid demo clients from real tenant shops
    const demoNames = new Set(['Marcos Varela', 'Dani Morales', 'Álex Rivera', 'Mateo "El Flaco" Vargas']);
    const cleaned = clients.filter(c => !(demoNames.has(c?.name) && (String(c?.id) === '1' || String(c?.id) === '2' || String(c?.id) === '3')));
    if (cleaned.length !== clients.length) {
      clients = cleaned;
      await store.setJSON(key, clients);
    }
  }
  return Array.isArray(clients) ? clients : [];
}

export async function setShopClients(shopSlug, clients) {
  const store = getKutzStore();
  const deduped = dedupeClientsByPhone(Array.isArray(clients) ? clients : []);
  await store.setJSON(`shops/${shopSlug}/clients`, deduped);
  await bumpShopVersion(shopSlug);
}

// Master Index Accessor
export async function getShopsIndex() {
  const store = getKutzStore();
  let index = await store.getJSON('shops/index');
  if (!index || !Array.isArray(index.shops)) {
    index = {
      shops: [
        {
          slug: DEFAULT_SHOP_SLUG,
          name: DEFAULT_SHOP_CONFIG.name,
          status: 'active',
          barberCount: DEFAULT_SHOP_CONFIG.barbers.length,
          createdAt: DEFAULT_SHOP_CONFIG.createdAt
        }
      ]
    };
    await store.setJSON('shops/index', index);
  }
  return index;
}

export async function setShopsIndex(index) {
  const store = getKutzStore();
  await store.setJSON('shops/index', index);
}

// Per-shop asynchronous mutex queue for atomic serialized mutations
const shopLocks = new Map();

export async function withShopLock(shopSlug, fn) {
  const currentKey = shopSlug || 'global';
  const prevPromise = shopLocks.get(currentKey) || Promise.resolve();

  let release;
  const lockPromise = new Promise((resolve) => {
    release = resolve;
  });

  // Atomically replace the tail of the per-shop queue
  shopLocks.set(currentKey, lockPromise);

  try {
    // Wait for the previous lock holder to finish (catch any previous errors so queue doesn't hang)
    await prevPromise.catch(() => {});
    return await fn();
  } finally {
    release();
    if (shopLocks.get(currentKey) === lockPromise) {
      shopLocks.delete(currentKey);
    }
  }
}

export function resetShopLocks() {
  shopLocks.clear();
}

// Privacy-preserving IP hash for anti brute-force rate limiting (never stores raw IP)
export function hashClientIp(request) {
  let rawIp = 'unknown';
  try {
    if (request?.headers && typeof request.headers.get === 'function') {
      const nfIp = request.headers.get('x-nf-client-connection-ip');
      const xff = request.headers.get('x-forwarded-for');
      const clientIp = request.headers.get('client-ip');
      rawIp = (nfIp || (xff ? xff.split(',')[0] : '') || clientIp || 'unknown').trim();
    }
  } catch {
    rawIp = 'unknown';
  }
  return crypto.createHash('sha256').update(String(rawIp || 'unknown')).digest('hex').slice(0, 16);
}

// Persistent PIN Brute-Force Rate Limit Accessor (key: ratelimit_<shopSlug>_<ipHash>)
export async function getRateLimitState(shopSlug, ipHash) {
  const store = getKutzStore();
  return await store.getJSON(`ratelimit_${shopSlug}_${ipHash}`);
}

export async function setRateLimitState(shopSlug, ipHash, state) {
  const store = getKutzStore();
  await store.setJSON(`ratelimit_${shopSlug}_${ipHash}`, state);
}

export async function clearRateLimitState(shopSlug, ipHash) {
  const store = getKutzStore();
  await store.delete(`ratelimit_${shopSlug}_${ipHash}`);
}

// Lightweight per-shop RGPD Audit Log (Art. 32 RGPD traceability, capped at last 100 events, zero plaintext PINs)
export async function getAuditLog(shopSlug) {
  const store = getKutzStore();
  const entries = await store.getJSON(`audit_${shopSlug}`);
  return Array.isArray(entries) ? entries : [];
}

export async function appendAuditLog(shopSlug, action, detail = {}) {
  const store = getKutzStore();
  const key = `audit_${shopSlug}`;
  const existing = await store.getJSON(key);
  const list = Array.isArray(existing) ? existing : [];
  const safeDetail = detail && typeof detail === 'object' ? { ...detail } : { info: String(detail || '') };
  delete safeDetail.pin;
  delete safeDetail.providedPin;
  delete safeDetail.password;
  const entry = {
    ts: new Date().toISOString(),
    action: String(action || 'unknown'),
    detail: safeDetail
  };
  const next = [...list, entry].slice(-100);
  await store.setJSON(key, next);
  return entry;
}

// Internal Cash Register Sales Accessor (non-fiscal internal operational control)
export async function getShopSales(shopSlug) {
  const store = getKutzStore();
  const sales = await store.getJSON(`shops/${shopSlug}/sales`);
  return Array.isArray(sales) ? sales : [];
}

export async function setShopSales(shopSlug, sales) {
  const store = getKutzStore();
  const safeSales = Array.isArray(sales) ? sales.slice(0, 500) : [];
  await store.setJSON(`shops/${shopSlug}/sales`, safeSales);
  await bumpShopVersion(shopSlug);
}

// ============================================================================
// Distributed Atomic CAS Updates, Monotonic Sync Version, Signed Media & Backups
// ============================================================================

export async function updateJSONAtomic(key, fallbackDefault, mutatorFn, options = {}) {
  const store = options?.store || getKutzStore();
  const maxAttempts = Math.max(1, Number(options?.maxAttempts) || 6);
  if (typeof store.getWithMetadata === 'function') {
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const res = await store.getWithMetadata(key, { type: 'json' });
      const current = res?.data ?? fallbackDefault;
      const nextVal = await mutatorFn(current);
      const writeOpts = res?.etag ? { onlyIfMatch: res.etag } : { onlyIfNew: true };
      try {
        const writeRes = await store.setJSON(key, nextVal, writeOpts);
        if (!writeRes || writeRes.modified !== false) {
          return nextVal;
        }
        if (attempt === maxAttempts - 1) {
          throw new Error(`atomic_cas_conflict:${key}`);
        }
      } catch (err) {
        if (attempt === maxAttempts - 1) throw err;
      }
      const backoffMs = 20 * (attempt + 1) + Math.floor(Math.random() * 15);
      await new Promise((r) => setTimeout(r, backoffMs));
    }
  }
  return await withShopLock(`blob:${key}`, async () => {
    const current = (await store.getJSON(key)) ?? fallbackDefault;
    const nextVal = await mutatorFn(current);
    await store.setJSON(key, nextVal);
    return nextVal;
  });
}

export async function getShopVersion(shopSlug) {
  const store = getKutzStore();
  const meta = await store.getJSON(`shops/${shopSlug}/meta`);
  return Number(meta?.version) || 0;
}

export async function bumpShopVersion(shopSlug) {
  if (!shopSlug) return 0;
  const store = getKutzStore();
  const metaKey = `shops/${shopSlug}/meta`;
  const prev = await store.getJSON(metaKey);
  const now = Date.now();
  const nextVersion = Math.max(now, (Number(prev?.version) || 0) + 1);
  await store.setJSON(metaKey, { version: nextVersion, updatedAt: now });
  return nextVersion;
}

function getMediaSigningSecret(shopPin) {
  const serverSecret = (typeof process !== 'undefined' && process.env?.ADMIN_SECRET) || 'local-dev-media-key';
  return crypto.createHmac('sha256', serverSecret).update(String(shopPin || '0000')).digest();
}

export function signMediaToken(shopSlug, mediaId, shopPin) {
  const key = getMediaSigningSecret(shopPin);
  return crypto
    .createHmac('sha256', key)
    .update(`${String(shopSlug)}:${String(mediaId)}`)
    .digest('hex')
    .slice(0, 32);
}

export function verifyMediaToken(shopSlug, mediaId, sig, shopPin) {
  if (!sig || !shopSlug || !mediaId) return false;
  const expected = signMediaToken(shopSlug, mediaId, shopPin);
  const a = Buffer.from(String(sig), 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function buildSignedMediaUrl(shopSlug, mediaId, shopPin) {
  const sig = signMediaToken(shopSlug, mediaId, shopPin);
  return `/api/shops/${encodeURIComponent(shopSlug)}/media/${mediaId}?sig=${sig}`;
}

export async function putMediaDataUrl(shopSlug, dataUrl) {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) return null;
  const match = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) return null;
  const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const base64Clean = match[2].replace(/\s+/g, '');
  const approxBytes = Math.floor((base64Clean.length * 3) / 4);
  if (approxBytes > 2.5 * 1024 * 1024) return null;

  const mediaId = crypto.createHash('sha256').update(base64Clean).digest('hex').slice(0, 24);
  const store = getKutzStore();
  await store.setJSON(`shops/${shopSlug}/media/${mediaId}`, {
    mimeType,
    base64: base64Clean,
    updatedAt: Date.now()
  });
  return { mediaId, mimeType };
}

export async function getMediaBlob(shopSlug, mediaId) {
  if (!mediaId || !/^[a-f0-9]{16,64}$/i.test(String(mediaId))) return null;
  const store = getKutzStore();
  const rec = await store.getJSON(`shops/${shopSlug}/media/${mediaId}`);
  if (!rec || !rec.base64) return null;
  return {
    mimeType: rec.mimeType || 'image/jpeg',
    buffer: Buffer.from(rec.base64, 'base64')
  };
}

export async function deleteMediaBlob(shopSlug, mediaId) {
  if (!mediaId || !/^[a-f0-9]{16,64}$/i.test(String(mediaId))) return;
  const store = getKutzStore();
  await store.delete(`shops/${shopSlug}/media/${mediaId}`);
}

const MEDIA_PATH_RE = /^\/api\/shops\/[^/]+\/media\/([a-f0-9]{16,64})/i;

export function extractMediaIdsFromClient(client) {
  const ids = new Set();
  if (!client || typeof client !== 'object') return ids;
  const inspect = (val) => {
    if (typeof val !== 'string') return;
    const m = val.match(MEDIA_PATH_RE);
    if (m?.[1]) ids.add(m[1]);
  };
  inspect(client.avatar);
  inspect(client.photo);
  inspect(client.consent?.signatureDataUrl);
  if (Array.isArray(client.treatments)) {
    for (const t of client.treatments) {
      inspect(t?.beforePhoto);
      inspect(t?.afterPhoto);
      inspect(t?.photo);
      inspect(t?.photos?.before);
      inspect(t?.photos?.after);
    }
  }
  if (Array.isArray(client.gallery)) {
    for (const g of client.gallery) {
      if (typeof g === 'string') inspect(g);
      else if (g && typeof g === 'object') {
        inspect(g.url);
        inspect(g.beforePhoto);
        inspect(g.afterPhoto);
      }
    }
  }
  return ids;
}

export async function offloadClientMedia(shopSlug, clientObj, shopPin) {
  if (!clientObj || typeof clientObj !== 'object') return clientObj;
  const clone = { ...clientObj };
  const convertField = async (val) => {
    if (typeof val !== 'string') return val;
    if (val.startsWith('data:image/')) {
      const saved = await putMediaDataUrl(shopSlug, val);
      if (saved) return buildSignedMediaUrl(shopSlug, saved.mediaId, shopPin);
    }
    const existingMatch = val.match(MEDIA_PATH_RE);
    if (existingMatch?.[1]) {
      return buildSignedMediaUrl(shopSlug, existingMatch[1], shopPin);
    }
    return val;
  };

  if (clone.avatar) clone.avatar = await convertField(clone.avatar);
  if (clone.photo) clone.photo = await convertField(clone.photo);
  if (clone.consent && typeof clone.consent === 'object' && clone.consent.signatureDataUrl) {
    clone.consent = {
      ...clone.consent,
      signatureDataUrl: await convertField(clone.consent.signatureDataUrl)
    };
  }
  if (Array.isArray(clone.treatments)) {
    clone.treatments = await Promise.all(
      clone.treatments.map(async (t) => {
        if (!t || typeof t !== 'object') return t;
        const copy = { ...t };
        if (copy.beforePhoto) copy.beforePhoto = await convertField(copy.beforePhoto);
        if (copy.afterPhoto) copy.afterPhoto = await convertField(copy.afterPhoto);
        if (copy.photo) copy.photo = await convertField(copy.photo);
        if (copy.photos && typeof copy.photos === 'object') {
          const nextPhotos = { ...copy.photos };
          if (nextPhotos.before) nextPhotos.before = await convertField(nextPhotos.before);
          if (nextPhotos.after) nextPhotos.after = await convertField(nextPhotos.after);
          copy.photos = nextPhotos;
        }
        return copy;
      })
    );
  }
  if (Array.isArray(clone.gallery)) {
    clone.gallery = await Promise.all(
      clone.gallery.map(async (g) => {
        if (typeof g === 'string') return await convertField(g);
        if (g && typeof g === 'object') {
          return {
            ...g,
            ...(g.url ? { url: await convertField(g.url) } : {}),
            ...(g.beforePhoto ? { beforePhoto: await convertField(g.beforePhoto) } : {}),
            ...(g.afterPhoto ? { afterPhoto: await convertField(g.afterPhoto) } : {})
          };
        }
        return g;
      })
    );
  }
  return clone;
}

export function refreshClientMediaSignatures(shopSlug, clients, shopPin) {
  if (!Array.isArray(clients)) return [];
  const resign = (val) => {
    if (typeof val !== 'string') return val;
    const m = val.match(MEDIA_PATH_RE);
    if (!m?.[1]) return val;
    return buildSignedMediaUrl(shopSlug, m[1], shopPin);
  };
  return clients.map((c) => {
    if (!c || typeof c !== 'object') return c;
    const next = { ...c };
    if (next.avatar) next.avatar = resign(next.avatar);
    if (next.photo) next.photo = resign(next.photo);
    if (next.consent && typeof next.consent === 'object' && next.consent.signatureDataUrl) {
      next.consent = {
        ...next.consent,
        signatureDataUrl: resign(next.consent.signatureDataUrl)
      };
    }
    if (Array.isArray(next.treatments)) {
      next.treatments = next.treatments.map((t) =>
        t && typeof t === 'object'
          ? {
              ...t,
              ...(t.beforePhoto ? { beforePhoto: resign(t.beforePhoto) } : {}),
              ...(t.afterPhoto ? { afterPhoto: resign(t.afterPhoto) } : {}),
              ...(t.photo ? { photo: resign(t.photo) } : {}),
              ...(t.photos && typeof t.photos === 'object'
                ? {
                    photos: {
                      ...t.photos,
                      ...(t.photos.before ? { before: resign(t.photos.before) } : {}),
                      ...(t.photos.after ? { after: resign(t.photos.after) } : {})
                    }
                  }
                : {})
            }
          : t
      );
    }
    if (Array.isArray(next.gallery)) {
      next.gallery = next.gallery.map((g) => {
        if (typeof g === 'string') return resign(g);
        if (g && typeof g === 'object') {
          return {
            ...g,
            ...(g.url ? { url: resign(g.url) } : {}),
            ...(g.beforePhoto ? { beforePhoto: resign(g.beforePhoto) } : {}),
            ...(g.afterPhoto ? { afterPhoto: resign(g.afterPhoto) } : {})
          };
        }
        return g;
      });
    }
    return next;
  });
}

export async function cleanupOrphanedClientMedia(shopSlug, deletedClient, remainingClients) {
  const deletedIds = extractMediaIdsFromClient(deletedClient);
  if (deletedIds.size === 0) return [];
  const activeIds = new Set();
  for (const c of Array.isArray(remainingClients) ? remainingClients : []) {
    for (const id of extractMediaIdsFromClient(c)) activeIds.add(id);
  }
  const removed = [];
  for (const id of deletedIds) {
    if (!activeIds.has(id)) {
      await deleteMediaBlob(shopSlug, id);
      removed.push(id);
    }
  }
  return removed;
}

export async function offloadMarketingPromosMedia(shopSlug, promos, shopPin) {
  if (!Array.isArray(promos)) return [];
  const cleanList = promos.filter((p) => p && typeof p === 'object').slice(0, 8);
  const out = [];
  for (const p of cleanList) {
    let imageUrl = typeof p.imageUrl === 'string' ? p.imageUrl.trim() : '';
    if (imageUrl.startsWith('data:image/')) {
      const saved = await putMediaDataUrl(shopSlug, imageUrl);
      if (saved) imageUrl = buildSignedMediaUrl(shopSlug, saved.mediaId, shopPin);
    } else if (imageUrl) {
      const m = imageUrl.match(MEDIA_PATH_RE);
      if (m?.[1]) imageUrl = buildSignedMediaUrl(shopSlug, m[1], shopPin);
    }
    out.push({
      id: String(p.id || `promo-${Date.now()}-${out.length}`).slice(0, 48),
      title: String(p.title || 'Promoción').trim().slice(0, 60),
      price: String(p.price || '').trim().slice(0, 20),
      detail: String(p.detail || '').trim().slice(0, 140),
      cta: String(p.cta || 'Reservar ahora').trim().slice(0, 80),
      serviceId: String(p.serviceId || '').trim().slice(0, 48),
      imageUrl,
      active: p.active !== false,
      createdAt: Number(p.createdAt) || Date.now()
    });
  }
  return out;
}

export async function cleanupOrphanedPromoMedia(shopSlug, prevPromos, nextPromos) {
  const extract = (list) => {
    const ids = new Set();
    for (const p of Array.isArray(list) ? list : []) {
      const m = typeof p?.imageUrl === 'string' ? p.imageUrl.match(MEDIA_PATH_RE) : null;
      if (m?.[1]) ids.add(m[1]);
    }
    return ids;
  };
  const oldIds = extract(prevPromos);
  const keepIds = extract(nextPromos);
  const removed = [];
  for (const id of oldIds) {
    if (!keepIds.has(id)) {
      await deleteMediaBlob(shopSlug, id);
      removed.push(id);
    }
  }
  return removed;
}

export async function maybeCreateDailySnapshot(shopSlug, { force = false } = {}) {
  if (!shopSlug) return { created: false };
  const store = getKutzStore();
  const today = new Date().toISOString().slice(0, 10);
  const indexKey = `shops/${shopSlug}/backups/index`;
  const existing = await store.getJSON(indexKey);
  const list = Array.isArray(existing) ? existing : [];

  if (!force && list.some((b) => b.date === today)) {
    return { created: false, date: today };
  }

  const [appointments, queue, clients, dailySales] = await Promise.all([
    getShopAppointments(shopSlug),
    getShopQueue(shopSlug),
    getShopClients(shopSlug),
    getShopSales(shopSlug)
  ]);

  const counts = {
    clients: clients.length,
    appointments: appointments.length,
    queue: queue.length,
    sales: dailySales.length
  };

  await store.setJSON(`shops/${shopSlug}/backups/${today}`, {
    date: today,
    createdAt: Date.now(),
    appointments,
    queue,
    clients,
    dailySales
  });

  const filtered = list.filter((b) => b.date !== today);
  const nextIndex = [{ date: today, createdAt: Date.now(), counts }, ...filtered]
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));

  const kept = nextIndex.slice(0, 14);
  const pruned = nextIndex.slice(14);
  await store.setJSON(indexKey, kept);
  for (const old of pruned) {
    if (old?.date) await store.delete(`shops/${shopSlug}/backups/${old.date}`);
  }
  return { created: true, date: today, counts };
}

export async function listShopBackups(shopSlug) {
  const store = getKutzStore();
  const list = await store.getJSON(`shops/${shopSlug}/backups/index`);
  return Array.isArray(list) ? list : [];
}

export async function restoreShopBackup(shopSlug, dateKey) {
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey))) return null;
  const store = getKutzStore();
  const snapshot = await store.getJSON(`shops/${shopSlug}/backups/${dateKey}`);
  if (!snapshot) return null;

  await setShopAppointments(shopSlug, Array.isArray(snapshot.appointments) ? snapshot.appointments : []);
  await setShopQueue(shopSlug, Array.isArray(snapshot.queue) ? snapshot.queue : []);
  await setShopClients(shopSlug, Array.isArray(snapshot.clients) ? snapshot.clients : []);
  await setShopSales(shopSlug, Array.isArray(snapshot.dailySales) ? snapshot.dailySales : []);

  return {
    restored: true,
    date: dateKey,
    counts: {
      clients: Array.isArray(snapshot.clients) ? snapshot.clients.length : 0,
      appointments: Array.isArray(snapshot.appointments) ? snapshot.appointments.length : 0,
      queue: Array.isArray(snapshot.queue) ? snapshot.queue.length : 0,
      sales: Array.isArray(snapshot.dailySales) ? snapshot.dailySales.length : 0
    }
  };
}
