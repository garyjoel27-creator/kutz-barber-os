import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { saveClientsToStorage, loadClientsFromStorage, safeGetItem, safeSetItem, STORAGE_KEYS } from '../lib/storage';
import { ShopContext } from './ShopContext';
import { DEFAULT_SHOP_SLUG, buildWhatsAppUrl, isPublicBookingPath } from '../lib/shopUtils';
import { dispatchBarberAction, getShopStorageKeys, recordLocalDeletion } from '../lib/syncService';

const ClientContext = createContext();

export const useClients = () => useContext(ClientContext);

/**
 * Normaliza cadenas de texto para búsquedas insensibles a mayúsculas y acentos
 */
export function normalizeText(text) {
  if (!text) return '';
  return String(text)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

/**
 * Normaliza fechas procedentes de cadenas en español, ISO o timestamps numéricos
 */
export function parseTreatmentDate(dateValue, timestampValue) {
  if (timestampValue !== undefined && timestampValue !== null && !isNaN(Number(timestampValue))) {
    return new Date(Number(timestampValue));
  }
  if (!dateValue) return new Date();
  if (dateValue instanceof Date) return dateValue;
  if (typeof dateValue === 'number') return new Date(dateValue);

  const strVal = String(dateValue).trim();

  if (/^\d{10,}$/.test(strVal)) {
    return new Date(Number(strVal));
  }

  if (/^\d{4}-\d{2}-\d{2}/.test(strVal)) {
    const parsedIso = new Date(strVal);
    if (!isNaN(parsedIso.getTime())) return parsedIso;
  }

  const spanishMonths = {
    ene: 0, enero: 0,
    feb: 1, febrero: 1,
    mar: 2, marzo: 2,
    abr: 3, abril: 3,
    may: 4, mayo: 4,
    jun: 5, junio: 5,
    jul: 6, julio: 6,
    ago: 7, agosto: 7,
    sep: 8, sept: 8, septiembre: 8, setiembre: 8,
    oct: 9, octubre: 9,
    nov: 10, noviembre: 10,
    dic: 11, diciembre: 11
  };

  const cleanStr = strVal.toLowerCase().replace(/,/g, '').replace(/\bde\b/g, '').trim();
  const parts = cleanStr.split(/\s+/);
  if (parts.length >= 3) {
    const day = parseInt(parts[0], 10);
    const monthPrefix = parts[1].slice(0, 3);
    const year = parseInt(parts[2], 10);
    if (!isNaN(day) && spanishMonths[monthPrefix] !== undefined && !isNaN(year)) {
      return new Date(year, spanishMonths[monthPrefix], day);
    }
  }

  const parsed = new Date(strVal);
  return isNaN(parsed.getTime()) ? new Date() : parsed;
}

/**
 * Motor de retención de barbería KUTZ (Ciclo de repaso 15–21 días para Fade, Corte & Barba)
 */
export function calculateRetentionInsights(client, referenceDate = Date.now(), shopName = 'nuestra barbería') {
  if (!client || !Array.isArray(client.treatments) || client.treatments.length === 0) {
    return [];
  }

  const refTime =
    referenceDate instanceof Date
      ? referenceDate.getTime()
      : typeof referenceDate === 'number'
      ? referenceDate
      : referenceDate
      ? new Date(referenceDate).getTime()
      : Date.now();

  const sortedTreatments = [...client.treatments].sort(
    (a, b) => parseTreatmentDate(b.date, b.timestamp).getTime() - parseTreatmentDate(a.date, a.timestamp).getTime()
  );

  const latest = sortedTreatments[0];
  if (!latest) return [];

  const treatmentTime = parseTreatmentDate(latest.date, latest.timestamp).getTime();
  const elapsedDays = Math.max(0, Math.floor((refTime - treatmentTime) / (1000 * 60 * 60 * 24)));
  const thresholdDays = 15;

  if (elapsedDays < thresholdDays) return [];

  const urgency = elapsedDays >= 21 ? 'high' : 'upcoming';
  const statusLabel = elapsedDays >= 21 ? `Toca repaso (+${elapsedDays}d)` : `Ventana repaso (${elapsedDays}d)`;
  const firstName = (client.name || '').split(' ')[0] || 'amigo';
  const message = `Han pasado ${elapsedDays} días desde su último ${latest.name || 'corte'}. Es el momento ideal para ofrecerle un repaso rápido y mantener el degradado y la barba limpios.`;
  const whatsappDraft = `¡Qué pasa ${firstName}! 💈 Te escribimos desde ${shopName}. Ya hace ${elapsedDays} días de tu último ${latest.name || 'corte'}. Tenemos tu receta guardada en tu ficha, ¿te guardamos hueco esta semana?`;

  return [
    {
      id: `retention-barber-${client.id}-${latest.id}`,
      type: 'barber',
      title: 'Toca repaso de corte y barba',
      treatmentName: latest.name || 'Corte en sillón',
      lastDate: latest.date || '',
      elapsedDays,
      thresholdDays,
      urgency,
      urgencyLevel: elapsedDays >= 21 ? 'alta' : 'sugerida',
      statusLabel,
      message,
      suggestedAction: 'Registrar repaso hoy',
      suggestedTreatmentName: `Repaso ${latest.name || 'Corte'}`,
      suggestedActionObj: {
        type: 'rebook',
        treatmentName: `Repaso ${latest.name || 'Corte'}`,
        actionLabel: 'Registrar repaso hoy'
      },
      whatsappDraft
    }
  ];
}

/**
 * Motor de alerta de degradado y ciclo de retoque urbano (15–21 días)
 */
export function getFadeAlert(client, referenceDate = new Date()) {
  if (!client) {
    return {
      alertLevel: 'normal',
      label: 'Sin datos',
      daysRemaining: 21,
      elapsedDays: 0,
      daysElapsed: 0,
      badgeColor: '#10B981',
      requiresRetouch: false
    };
  }

  const refTime =
    referenceDate instanceof Date
      ? referenceDate.getTime()
      : typeof referenceDate === 'number'
      ? referenceDate
      : referenceDate
      ? new Date(referenceDate).getTime()
      : Date.now();
  const treatments = Array.isArray(client.treatments) ? client.treatments : [];

  if (treatments.length === 0) {
    return {
      alertLevel: 'normal',
      label: 'Cliente nuevo',
      daysRemaining: 15,
      elapsedDays: 0,
      daysElapsed: 0,
      badgeColor: '#10B981',
      requiresRetouch: false
    };
  }

  const sorted = [...treatments].sort((a, b) => {
    const tA = parseTreatmentDate(a.date, a.timestamp).getTime();
    const tB = parseTreatmentDate(b.date, b.timestamp).getTime();
    return tB - tA;
  });

  const latest = sorted[0];
  const lastTime = parseTreatmentDate(latest.date, latest.timestamp).getTime();
  const elapsedDays = Math.max(0, Math.floor((refTime - lastTime) / (1000 * 60 * 60 * 24)));

  if (elapsedDays >= 21) {
    return {
      alertLevel: 'urgent',
      label: `Repaso pendiente (+${elapsedDays}d)`,
      daysRemaining: 0,
      elapsedDays,
      daysElapsed: elapsedDays,
      badgeColor: '#EF4444',
      requiresRetouch: true
    };
  }
  if (elapsedDays >= 15) {
    const remaining = 21 - elapsedDays;
    return {
      alertLevel: 'warning',
      label: remaining <= 2 ? `Repaso en ${remaining} días` : `Ventana repaso (${remaining}d)`,
      daysRemaining: remaining,
      elapsedDays,
      daysElapsed: elapsedDays,
      badgeColor: '#F59E0B',
      requiresRetouch: true
    };
  }

  const remaining = 15 - elapsedDays;
  return {
    alertLevel: 'normal',
    label: remaining <= 2 ? `Repaso en ${remaining} días` : 'Corte reciente',
    daysRemaining: remaining,
    elapsedDays,
    daysElapsed: elapsedDays,
    badgeColor: '#10B981',
    requiresRetouch: false
  };
}

/**
 * Configuración pura de Barbería KUTZ
 */
export const BUSINESS_MODES = {
  barber: {
    id: 'barber',
    shortName: 'KUTZ Barber',
    badge: 'Barbería & Fade Studio',
    heroTitle: 'Panel de Sillón & Barbería',
    heroSubtitle: 'Control diario de sillones, recetas de corte (#000 a #3), bonos VIP y fotos Antes/Después.',
    clientSingular: 'Cliente',
    clientPlural: 'Clientes',
    directoryTitle: 'Directorio de Clientes',
    sessionButtonLabel: 'Registrar corte',
    sessionModalTitle: 'Registrar corte y foto',
    formulaLabel: 'Peines y detalle del corte',
    formulaPlaceholder: 'Ej. Shaver #000 → #0.5 → #1.5 · Tijera arriba · Barba a navaja',
    allergyLabel: 'Piel sensible o avisos',
    allergyPlaceholder: 'Ej. Piel sensible en cuello al pasar shaver, remolino en coronilla...',
    notesLabel: 'Nota rápida del cliente',
    notesPlaceholder: 'Ej. Remolino en coronilla, usa polvos mate, café solo...',
    quickTreatments: [
      'Skin Fade',
      'Low Taper Fade',
      'Corte + Barba',
      'Corte Clásico',
      'Solo Barba',
      'Perfilado + Cejas'
    ],
    rgpdBadge: 'RGPD & Derechos de Imagen',
    rgpdCustodyText: 'Durante relación activa con la barbería (Borrado inmediato disponible)',
    rgpdTreatmentClause:
      'Autorizo la apertura de mi ficha de cliente en la barbería, el registro de notas sobre sensibilidad en piel o preferencias de corte, y la realización de los servicios solicitados.'
  }
};

export const INITIAL_BARBER_CLIENTS = [
  {
    id: '1',
    name: 'Mateo Vargas',
    avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&q=80&w=600',
    photo: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&q=80&w=600',
    phone: '+34 600 123 456',
    email: '@mateovargas',
    allergies: 'Sensibilidad leve en nuca con shaver en seco. Usar gel pre-shave.',
    notes: 'Mid Drop Fade detrás de la oreja + polvos mate. Agua fría.',
    lastVisit: '08 Oct 2026',
    treatment: 'Mid Drop Fade + Crop',
    bonos: [
      {
        id: 'b-101',
        name: 'Bono 4 Cortes Skin/Mid Fade',
        totalSessions: 4,
        usedSessions: 3,
        price: '68€',
        notes: 'Mantenimiento quincenal de degradado.',
        createdAt: '2026-08-10',
        status: 'active'
      }
    ],
    treatments: [
      {
        id: 1,
        date: '08 Oct 2026',
        timestamp: new Date('2026-10-08T17:00:00Z').getTime(),
        name: 'Mid Drop Fade + Crop',
        formula: '#000 Shaver → #0.5 → #1.5 abierta | Superior: Crop a tijera + Polvos mate',
        notes: 'Degradado en caída detrás del occipital respetando remolino.',
        photos: {
          before: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&q=80&w=800',
          after: 'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?auto=format&fit=crop&q=80&w=800'
        }
      }
    ],
    consent: {
      signed: true,
      signedAt: '2026-10-08T17:00:00Z',
      formattedDate: '08 Oct 2026, 17:00',
      permissions: {
        treatment: true,
        photosPrivate: true,
        photosMarketing: true,
        communications: true
      },
      legalNoticeVersion: 'RGPD-2026-v2.1',
      legalCustodian: 'KUTZ Barber Studio'
    }
  },
  {
    id: '2',
    name: 'Dani Morales',
    avatar: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&q=80&w=600',
    photo: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&q=80&w=600',
    phone: '+34 611 987 321',
    email: '@danimorales',
    allergies: 'Evitar ceras con brillo excesivo.',
    notes: 'Burst Fade / Mullet con nuca texturizada. Spray de sal marina.',
    lastVisit: '18 Oct 2026',
    treatment: 'Burst Fade Mullet',
    bonos: [
      {
        id: 'b-201',
        name: 'Pack 3 Cortes + Barba',
        totalSessions: 3,
        usedSessions: 2,
        price: '75€',
        notes: 'Incluye lavado y cejas.',
        createdAt: '2026-07-20',
        status: 'active'
      }
    ],
    treatments: [
      {
        id: 201,
        date: '18 Oct 2026',
        timestamp: new Date('2026-10-18T12:30:00Z').getTime(),
        name: 'Burst Fade Mullet',
        formula: '#000 en contornos → #0.5 a #2 en sienes | Nuca larga a tijera',
        notes: 'Movimiento arriba con difusor y sea salt spray.',
        photos: {
          before: 'https://images.unsplash.com/photo-1492562080023-ab3db95bfbce?auto=format&fit=crop&q=80&w=800',
          after: 'https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?auto=format&fit=crop&q=80&w=800'
        }
      }
    ],
    consent: {
      signed: true,
      signedAt: '2026-10-18T12:20:00Z',
      formattedDate: '18 Oct 2026, 12:20',
      permissions: {
        treatment: true,
        photosPrivate: true,
        photosMarketing: true,
        communications: true
      },
      legalNoticeVersion: 'RGPD-2026-v2.1',
      legalCustodian: 'KUTZ Barber Studio'
    }
  },
  {
    id: '3',
    name: 'Álex Rivera',
    isVip: true,
    avatar: 'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?auto=format&fit=crop&q=80&w=600',
    photo: 'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?auto=format&fit=crop&q=80&w=600',
    phone: '+34 622 456 789',
    email: '@alexrivera',
    allergies: 'Piel sensible en cuello bajo con navaja; usar piedra de alumbre y bálsamo sin alcohol.',
    notes: 'Remolino en coronilla derecha (dejar peso). Café solo con hielo.',
    lastVisit: '10 Oct 2026',
    treatment: 'Skin Fade + Barba',
    bonos: [
      {
        id: 'b-301',
        name: 'Bono VIP 4 Cortes + Barba',
        totalSessions: 4,
        usedSessions: 1,
        price: '95€',
        notes: 'Corte degradado a piel + perfilado de barba con toalla caliente.',
        createdAt: '2026-10-10',
        status: 'active'
      }
    ],
    treatments: [
      {
        id: 301,
        date: '10 Oct 2026',
        timestamp: new Date('2026-10-10T16:00:00Z').getTime(),
        name: 'Skin Fade + Barba',
        formula: '#000 Shaver → #0.5 → #1.5 media | Barba #0.5 a #2 + Navaja + Toalla caliente',
        notes: 'Degradado limpio pulido con shaver. Polvos mate y aceite de cedro en barba.',
        photos: {
          before: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&q=80&w=800',
          after: 'https://images.unsplash.com/photo-1621607512214-68297480165e?auto=format&fit=crop&q=80&w=800'
        }
      },
      {
        id: 302,
        date: '22 Sep 2026',
        timestamp: new Date('2026-09-22T11:00:00Z').getTime(),
        name: 'Low Taper Fade + Barba',
        formula: '#000 en nuca y patillas → #1.5 | Barba #2 + Vapor + Aceite argán',
        notes: 'Mantenimiento de contornos y nutrición de barba.',
        photos: {
          before: 'https://images.unsplash.com/photo-1492562080023-ab3db95bfbce?auto=format&fit=crop&q=80&w=800',
          after: 'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?auto=format&fit=crop&q=80&w=800'
        }
      }
    ],
    consent: {
      signed: true,
      signedAt: '2026-09-22T10:45:00Z',
      formattedDate: '22 Sep 2026, 10:45',
      permissions: {
        treatment: true,
        photosPrivate: true,
        photosMarketing: true,
        communications: true
      },
      legalNoticeVersion: 'RGPD-2026-v2.1',
      legalCustodian: 'KUTZ Barber Studio'
    }
  }
];

export const ClientProvider = ({ children }) => {
  const shopCtx = useContext(ShopContext);
  const activeShopSlug = shopCtx?.activeShopSlug || DEFAULT_SHOP_SLUG;
  const activeShop = shopCtx?.activeShop || null;
  const lastSyncTime = shopCtx?.lastSyncTime || null;
  const effectivePin = shopCtx?.resolvedPin || activeShop?.pin || '';

  const isPublicRoute =
    shopCtx?.isPublicRoute !== undefined
      ? Boolean(shopCtx.isPublicRoute)
      : typeof window !== 'undefined' && isPublicBookingPath(window.location?.pathname || '');

  const stripDemoMadridClients = useCallback((list, slug) => {
    if (!Array.isArray(list)) return [];
    if (slug === DEFAULT_SHOP_SLUG || slug === 'default') {
      return list;
    }
    const demoNames = new Set([
      'Mateo "El Flaco" Vargas',
      'Mateo Vargas',
      'Marcos Varela',
      'Dani Morales',
      'Álex Rivera'
    ]);
    return list.filter(
      (c) =>
        !(
          demoNames.has(c?.name) &&
          (String(c?.id) === '1' || String(c?.id) === '2' || String(c?.id) === '3')
        )
    );
  }, []);

  const [businessMode, setBusinessMode] = useState('barber');
  const activeModeConfig = BUSINESS_MODES.barber;

  const loadTenantClients = useCallback(
    (slug, forPublic = isPublicRoute) => {
      if (forPublic) return [];
      const keys = getShopStorageKeys(slug);
      try {
        const tenantSaved =
          typeof window !== 'undefined' ? localStorage.getItem(keys.CLIENTS) : null;
        if (tenantSaved) {
          const parsed = JSON.parse(tenantSaved);
          if (Array.isArray(parsed) && parsed.length > 0) {
            return stripDemoMadridClients(parsed, slug);
          }
        }

        if (slug === DEFAULT_SHOP_SLUG || slug === 'default') {
          const loaded = loadClientsFromStorage(
            typeof window !== 'undefined' ? window.localStorage : null,
            INITIAL_BARBER_CLIENTS
          );
          if (typeof window !== 'undefined') {
            localStorage.setItem(STORAGE_KEYS.BARBER_SEEDED, 'true');
          }
          return loaded;
        }
      } catch (err) {
        console.warn('Error al leer de localStorage:', err);
      }
      return slug === DEFAULT_SHOP_SLUG ? INITIAL_BARBER_CLIENTS : [];
    },
    [stripDemoMadridClients, isPublicRoute]
  );

  const [clients, setClients] = useState(() => loadTenantClients(activeShopSlug, isPublicRoute));
  const clientsRef = useRef(clients);
  useEffect(() => {
    clientsRef.current = clients;
  }, [clients]);

  const loadTenantQueue = useCallback((slug, forPublic = isPublicRoute) => {
    if (forPublic) return [];
    const keys = getShopStorageKeys(slug);
    try {
      const savedTenantQueue = safeGetItem(keys.QUEUE, null);
      if (Array.isArray(savedTenantQueue)) return savedTenantQueue;
      if (slug === DEFAULT_SHOP_SLUG) {
        const savedLegacy = localStorage.getItem('kutz_walkin_queue');
        if (savedLegacy) return JSON.parse(savedLegacy);
        return [
          {
            id: 'wq-1',
            name: 'Hugo Navarro',
            phone: '+34 622 334 455',
            service: 'Skin Fade #000 + Navaja',
            waitMinutes: 12,
            barber: 'REX',
            status: 'waiting',
            timeIn: '17:40'
          },
          {
            id: 'wq-2',
            name: 'Carlos Ruiz',
            phone: '+34 633 445 566',
            service: 'Barba & Vapor de Ozono',
            waitMinutes: 25,
            barber: 'KIKO',
            status: 'waiting',
            timeIn: '17:52'
          }
        ];
      }
    } catch {
      // ignore
    }
    return [];
  }, [isPublicRoute]);

  const [walkInQueue, setWalkInQueue] = useState(() => loadTenantQueue(activeShopSlug, isPublicRoute));

  const loadTenantWaitlist = useCallback((slug, forPublic = isPublicRoute) => {
    if (forPublic) return [];
    try {
      const savedTenant = localStorage.getItem(`kutz_${slug}_waitlist`);
      if (savedTenant) return JSON.parse(savedTenant);
      if (slug === DEFAULT_SHOP_SLUG) {
        const saved = localStorage.getItem('kutz_waitlist');
        if (saved) return JSON.parse(saved);
        return [
          {
            id: 'wl-1',
            clientName: 'Santi Giménez',
            phone: '+34 688 112 233',
            service: 'Skin Fade + Barba',
            preferredBarber: 'REX',
            requestedSlot: 'Hoy tarde (17:00-20:00)',
            createdAt: 'Hoy 16:30'
          }
        ];
      }
    } catch {
      // ignore
    }
    return [];
  }, [isPublicRoute]);

  const [waitlist, setWaitlist] = useState(() => loadTenantWaitlist(activeShopSlug, isPublicRoute));
  const [hydratedSlug, setHydratedSlug] = useState(() => (isPublicRoute ? null : activeShopSlug));

  useEffect(() => {
    if (isPublicRoute) {
      setHydratedSlug(null);
      return;
    }
    const nextClients = loadTenantClients(activeShopSlug, false);
    clientsRef.current = nextClients;
    setClients(nextClients);
    setWalkInQueue(loadTenantQueue(activeShopSlug, false));
    setWaitlist(loadTenantWaitlist(activeShopSlug, false));
    setHydratedSlug(activeShopSlug);
  }, [activeShopSlug, lastSyncTime, isPublicRoute, loadTenantClients, loadTenantQueue, loadTenantWaitlist]);

  useEffect(() => {
    if (isPublicRoute || hydratedSlug !== activeShopSlug) return;
    try {
      const keys = getShopStorageKeys(activeShopSlug);
      safeSetItem(keys.QUEUE, walkInQueue);
      if (activeShopSlug === DEFAULT_SHOP_SLUG) {
        localStorage.setItem('kutz_walkin_queue', JSON.stringify(walkInQueue));
      }
    } catch (e) {
      console.warn('Error guardando walkInQueue:', e);
    }
  }, [walkInQueue, activeShopSlug, isPublicRoute, hydratedSlug]);

  useEffect(() => {
    if (isPublicRoute || hydratedSlug !== activeShopSlug) return;
    try {
      localStorage.setItem(`kutz_${activeShopSlug}_waitlist`, JSON.stringify(waitlist));
      if (activeShopSlug === DEFAULT_SHOP_SLUG) {
        localStorage.setItem('kutz_waitlist', JSON.stringify(waitlist));
      }
    } catch (e) {
      console.warn('Error guardando waitlist:', e);
    }
  }, [waitlist, activeShopSlug, isPublicRoute, hydratedSlug]);

  useEffect(() => {
    if (isPublicRoute || hydratedSlug !== activeShopSlug) return;
    const keys = getShopStorageKeys(activeShopSlug);
    safeSetItem(keys.CLIENTS, clients);
    if (activeShopSlug === DEFAULT_SHOP_SLUG) {
      saveClientsToStorage(clients);
    }
  }, [clients, activeShopSlug, isPublicRoute, hydratedSlug]);

  // Helper to sync client mutation to Netlify Blobs (ALWAYS invoked outside setClients updaters)
  const syncClientUpsert = useCallback(
    (clientObj) => {
      if (isPublicRoute || !clientObj) return;
      dispatchBarberAction(
        activeShopSlug,
        'upsert_client',
        clientObj,
        effectivePin
      ).catch(() => {});
    },
    [activeShopSlug, effectivePin, isPublicRoute]
  );

  // Pure helper to mutate a single client synchronously, update state, and sync outside updater
  const mutateClientSync = useCallback(
    (clientId, updaterFn) => {
      const currentList = clientsRef.current || [];
      const target = currentList.find((c) => String(c.id) === String(clientId));
      if (!target) return null;
      const updated = updaterFn(target);
      if (!updated) return null;
      const stamped = { ...updated, updatedAt: Date.now() };
      const nextList = currentList.map((c) => (String(c.id) === String(clientId) ? stamped : c));
      clientsRef.current = nextList;
      setClients(nextList);
      syncClientUpsert(stamped);
      return stamped;
    },
    [syncClientUpsert]
  );

  const addWalkIn = (entry) => {
    const defaultBarberName = activeShop?.barbers?.[0]?.name || 'Cualquiera';
    const defaultServiceName = activeShop?.services?.[0]?.name || 'Corte Skin Fade';
    const newEntry = {
      id: entry?.id || `wq-${Date.now()}`,
      shopSlug: activeShopSlug,
      name: entry.name || 'Cliente Walk-In',
      phone: entry.phone || '',
      service: entry.service || defaultServiceName,
      barber: entry.barber || defaultBarberName,
      waitMinutes: Number(entry.waitMinutes) || 20,
      status: 'waiting',
      timeIn: new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
    };
    setWalkInQueue((prev) => [...prev, newEntry]);
    if (!isPublicRoute) {
      dispatchBarberAction(activeShopSlug, 'add_walkin', newEntry, effectivePin).catch(() => {});
    }
    return newEntry;
  };

  const removeWalkIn = (queueId) => {
    setWalkInQueue((prev) => prev.filter((q) => q.id !== queueId));
    if (!isPublicRoute) {
      dispatchBarberAction(activeShopSlug, 'remove_walkin', { queueId }, effectivePin).catch(() => {});
    }
  };

  const notifyWalkInWhatsApp = (queueId) => {
    const item = walkInQueue.find((q) => q.id === queueId);
    if (!item) return;
    const shopLabel = activeShop?.name || 'KUTZ Barber';
    const barberLabel = item.barber || activeShop?.barbers?.[0]?.name || 'tu barbero';
    const draft = `¡Buenas ${item.name}! 💈 Tu turno en ${shopLabel} está listo en unos 10 minutos con ${barberLabel}. Pasa al local cuando puedas. ¡Te esperamos!`;
    const cleanPhone = (item.phone || '').replace(/\D/g, '');
    if (cleanPhone.length >= 9 && typeof window !== 'undefined') {
      window.open(buildWhatsAppUrl(item.phone, draft), '_blank', 'noopener,noreferrer');
    }
    return draft;
  };

  const addWaitlistEntry = (entry) => {
    const newEntry = {
      id: `wl-${Date.now()}`,
      clientName: entry.clientName || 'Cliente en espera',
      phone: entry.phone || '',
      service: entry.service || activeShop?.services?.[0]?.name || 'Skin Fade',
      preferredBarber: entry.preferredBarber || activeShop?.barbers?.[0]?.name || 'Cualquiera',
      requestedSlot: entry.requestedSlot || 'Próximo hueco',
      createdAt: 'Ahora'
    };
    setWaitlist((prev) => [newEntry, ...prev]);
    return newEntry;
  };

  const removeWaitlistEntry = (id) => {
    setWaitlist((prev) => prev.filter((w) => w.id !== id));
  };

  const notifyFlashSlot = (waitlistEntry, slotTime = '18:15', barberName = null) => {
    const shopLabel = activeShop?.name || 'la barbería';
    const targetBarber = barberName || activeShop?.barbers?.[0]?.name || 'tu barbero';
    const cleanPhone = (waitlistEntry.phone || '').replace(/\D/g, '');
    const draft = `¡Qué pasa ${waitlistEntry.clientName.split(' ')[0]}! ⚡ Se acaba de liberar un hueco en ${shopLabel} hoy a las ${slotTime} con ${targetBarber}. Avísame en 10 min si te lo guardo. 💈`;
    if (cleanPhone.length >= 9 && typeof window !== 'undefined') {
      window.open(buildWhatsAppUrl(waitlistEntry.phone, draft), '_blank', 'noopener,noreferrer');
    }
    return draft;
  };

  const recordNoShow = (clientId) => {
    return mutateClientSync(clientId, (c) => {
      const count = (c.noShowCount || 0) + 1;
      const reliability = Math.max(15, 100 - count * 35);
      return {
        ...c,
        noShowCount: count,
        reliabilityScore: reliability,
        isWalkInOnly: count >= 2,
        lastNoShowDate: new Date().toLocaleDateString('es-ES', { day: '2-digit', month: 'short' })
      };
    });
  };

  const recordCompletedVisit = (clientId) => {
    return mutateClientSync(clientId, (c) => ({
      ...c,
      completedVisits: (c.completedVisits || 0) + 1,
      reliabilityScore: Math.min(100, (c.reliabilityScore || 100) + 10)
    }));
  };

  const addClient = (clientData) => {
    const now = Date.now();
    const avatarUrl = clientData?.avatar || clientData?.photo || '';
    const customFields = Array.isArray(clientData?.customFields) ? clientData.customFields : [];
    const initialBonos = Array.isArray(clientData?.bonos) ? clientData.bonos : [];
    const newClient = {
      lastVisit: 'Alta nueva',
      reliabilityScore: 100,
      noShowCount: 0,
      ...clientData,
      id: clientData?.id ? String(clientData.id) : String(now),
      avatar: avatarUrl,
      photo: avatarUrl,
      treatment: clientData?.treatment ? String(clientData.treatment).trim() : '',
      notes: clientData?.notes ? String(clientData.notes).trim() : '',
      allergies: clientData?.allergies ? String(clientData.allergies).trim() : '',
      customFields,
      bonos: initialBonos,
      treatments: Array.isArray(clientData?.treatments) ? clientData.treatments : [],
      updatedAt: now
    };
    const existingList = clientsRef.current || [];
    const alreadyIdx = existingList.findIndex((c) => String(c.id) === String(newClient.id));
    const nextList =
      alreadyIdx !== -1
        ? existingList.map((c, idx) => (idx === alreadyIdx ? { ...c, ...newClient } : c))
        : [newClient, ...existingList];
    clientsRef.current = nextList;
    setClients(nextList);
    syncClientUpsert(newClient);
    return newClient;
  };

  const getClient = (id) => {
    return clients.find((c) => String(c.id) === String(id));
  };

  const updateClient = (clientId, patch) => {
    if (!clientId || !patch) return null;
    return mutateClientSync(clientId, (c) => {
      const next = { ...c, ...patch };
      if (patch.avatar !== undefined && patch.photo === undefined) {
        next.photo = patch.avatar;
      } else if (patch.photo !== undefined && patch.avatar === undefined) {
        next.avatar = patch.photo;
      }
      return next;
    });
  };

  const setClientPortrait = (clientId, photoUrl) => {
    if (!clientId) return null;
    return updateClient(clientId, { avatar: photoUrl || '', photo: photoUrl || '' });
  };

  const deleteClient = (clientId) => {
    if (!clientId) return;
    recordLocalDeletion(activeShopSlug, clientId);
    const nextList = (clientsRef.current || []).filter((c) => String(c.id) !== String(clientId));
    clientsRef.current = nextList;
    setClients(nextList);
    if (!isPublicRoute) {
      dispatchBarberAction(activeShopSlug, 'delete_client', { clientId }, effectivePin).catch(() => {});
    }
  };

  const quickAddSession = (clientId, sessionData = {}) => {
    if (!clientId || !sessionData) return null;
    const now = new Date();
    const sessionTimestamp =
      sessionData.timestamp ||
      (sessionData.date ? parseTreatmentDate(sessionData.date).getTime() : Date.now());
    const dateStr =
      sessionData.date ||
      `${now.getDate()} ${['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'][now.getMonth()]} ${now.getFullYear()}`;
    const newSession = {
      id: sessionData.id || `session-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: sessionData.serviceName || sessionData.name || 'Corte en sillón',
      date: dateStr,
      timestamp: sessionTimestamp,
      formula: sessionData.formula || '',
      notes: sessionData.notes || '',
      ritual: sessionData.ritual || '',
      barber: sessionData.barber || activeShop?.barbers?.[0]?.name || 'Barbero Titular',
      photos: sessionData.photos || null
    };

    mutateClientSync(clientId, (c) => {
      const existing = Array.isArray(c.treatments) ? c.treatments : [];
      const hasPortrait = Boolean(c.avatar || c.photo);
      const afterPhoto = newSession.photos?.after || '';
      const shouldUpdatePortrait = Boolean(afterPhoto && (sessionData.setAsAvatar || !hasPortrait));
      return {
        ...c,
        lastService: newSession.name,
        lastVisit: newSession.date,
        treatment: newSession.name,
        ...(sessionData.incrementCompletedVisit
          ? {
              completedVisits: (c.completedVisits || 0) + 1,
              reliabilityScore: Math.min(100, (c.reliabilityScore || 100) + 10)
            }
          : {}),
        ...(shouldUpdatePortrait ? { avatar: afterPhoto, photo: afterPhoto } : {}),
        treatments: [newSession, ...existing]
      };
    });

    return newSession;
  };

  const addTreatment = (clientId, treatmentData) => {
    const newTreatmentId = treatmentData.id || Date.now();
    const treatmentTimestamp = treatmentData.timestamp || Date.now();
    const newTreatment = {
      ...treatmentData,
      id: newTreatmentId,
      timestamp: treatmentTimestamp,
      date:
        treatmentData.date ||
        new Date(treatmentTimestamp).toLocaleDateString('es-ES', {
          day: '2-digit',
          month: 'short',
          year: 'numeric'
        }),
      photos: treatmentData.photos || null
    };

    mutateClientSync(clientId, (client) => {
      const hasPortrait = Boolean(client.avatar || client.photo);
      const afterPhoto = newTreatment.photos?.after || '';
      const beforePhoto = newTreatment.photos?.before || '';
      const candidatePortrait = afterPhoto || (treatmentData.setAsAvatar ? beforePhoto : '');
      const shouldSetPortrait = Boolean(candidatePortrait && (treatmentData.setAsAvatar || (!hasPortrait && afterPhoto)));
      return {
        ...client,
        lastVisit: newTreatment.date,
        treatment: newTreatment.name,
        ...(shouldSetPortrait ? { avatar: candidatePortrait, photo: candidatePortrait } : {}),
        treatments: [newTreatment, ...(client.treatments || [])]
      };
    });

    return newTreatment;
  };

  const addPhotoToTreatment = (clientId, treatmentId, type, photoUrl, options = {}) => {
    return mutateClientSync(clientId, (client) => {
      const updatedTreatments = (client.treatments || []).map((t) => {
        if (String(t.id) === String(treatmentId)) {
          return {
            ...t,
            photos: {
              ...(t.photos || {}),
              [type]: photoUrl
            }
          };
        }
        return t;
      });
      const hasPortrait = Boolean(client.avatar || client.photo);
      const autoAssign =
        options.setAsAvatar === true ||
        (options.setAsAvatar !== false && type === 'after' && !hasPortrait);
      return {
        ...client,
        ...(autoAssign ? { avatar: photoUrl, photo: photoUrl } : {}),
        treatments: updatedTreatments
      };
    });
  };

  const updateClientConsent = (clientId, consentData) => {
    return mutateClientSync(clientId, (client) => ({
      ...client,
      consent: consentData
    }));
  };

  const importClientsBackup = (importedClients) => {
    if (Array.isArray(importedClients) && importedClients.length > 0) {
      const now = Date.now();
      const stamped = importedClients.map((c) => ({ ...c, updatedAt: c.updatedAt || now }));
      clientsRef.current = stamped;
      setClients(stamped);
      stamped.forEach((c) => syncClientUpsert(c));
      return true;
    }
    return false;
  };

  const addBono = (clientId, bonoData) => {
    const newBono = {
      id: bonoData.id || `bono-${Date.now()}`,
      name: bonoData.name || 'Bono de sesiones',
      totalSessions: Number(bonoData.totalSessions) || 4,
      usedSessions: Number(bonoData.usedSessions) || 0,
      price: bonoData.price || '',
      notes: bonoData.notes || '',
      createdAt: bonoData.createdAt || new Date().toISOString(),
      status:
        (Number(bonoData.usedSessions) || 0) >= (Number(bonoData.totalSessions) || 4)
          ? 'completed'
          : 'active'
    };

    mutateClientSync(clientId, (client) => {
      const existingBonos = Array.isArray(client.bonos) ? client.bonos : [];
      return {
        ...client,
        bonos: [newBono, ...existingBonos]
      };
    });

    return newBono;
  };

  // FIXED FOR REACT 19: Computes synchronously from clientsRef.current before setClients & syncClientUpsert
  const consumeBonoSession = (clientId, bonoId, sessionNotes = '') => {
    const currentList = clientsRef.current || [];
    const client = currentList.find((c) => String(c.id) === String(clientId));
    if (!client) return null;

    const existingBonos = Array.isArray(client.bonos) ? client.bonos : [];
    const targetBono = existingBonos.find((b) => String(b.id) === String(bonoId));
    if (!targetBono) return null;

    const prevUsed = Number(targetBono.usedSessions) || 0;
    const total = Number(targetBono.totalSessions) || 0;
    if (prevUsed >= total) return null;

    const sessionNum = prevUsed + 1;
    const remaining = Math.max(0, total - sessionNum);
    const timestamp = Date.now();
    const dateStr = new Date(timestamp).toLocaleDateString('es-ES', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });

    const createdTreatment = {
      id: `bono-visit-${timestamp}`,
      name: `Sesión ${sessionNum}/${total} — ${targetBono.name}`,
      formula: client.treatments?.[0]?.formula || client.treatment || `Bono VIP (${remaining} restantes)`,
      notes:
        sessionNotes ||
        `Sesión ${sessionNum} de ${total} descontada del bono. ${remaining === 0 ? 'Bono completado.' : `Quedan ${remaining}.`}`,
      timestamp,
      date: dateStr,
      photos: null
    };

    const updatedBonos = existingBonos.map((b) =>
      String(b.id) === String(bonoId)
        ? { ...b, usedSessions: sessionNum, status: sessionNum >= total ? 'completed' : 'active' }
        : b
    );

    const updatedClient = {
      ...client,
      lastVisit: dateStr,
      treatment: client.treatment || createdTreatment.name,
      completedVisits: (client.completedVisits || 0) + 1,
      reliabilityScore: Math.min(100, (client.reliabilityScore || 100) + 10),
      bonos: updatedBonos,
      treatments: [createdTreatment, ...(client.treatments || [])],
      updatedAt: timestamp
    };

    const nextList = currentList.map((c) => (String(c.id) === String(clientId) ? updatedClient : c));
    clientsRef.current = nextList;
    setClients(nextList);
    syncClientUpsert(updatedClient);

    return createdTreatment;
  };

  const deleteBono = (clientId, bonoId) => {
    return mutateClientSync(clientId, (client) => {
      const existingBonos = Array.isArray(client.bonos) ? client.bonos : [];
      return {
        ...client,
        bonos: existingBonos.filter((b) => String(b.id) !== String(bonoId))
      };
    });
  };

  return (
    <ClientContext.Provider
      value={{
        clients,
        addClient,
        getClient,
        updateClient,
        setClientPortrait,
        deleteClient,
        quickAddSession,
        getFadeAlert,
        addTreatment,
        addPhotoToTreatment,
        updateClientConsent,
        importClientsBackup,
        calculateRetentionInsights,
        addBono,
        consumeBonoSession,
        deleteBono,
        businessMode,
        setBusinessMode,
        activeModeConfig,
        BUSINESS_MODES,
        walkInQueue,
        addWalkIn,
        removeWalkIn,
        notifyWalkInWhatsApp,
        waitlist,
        addWaitlistEntry,
        removeWaitlistEntry,
        notifyFlashSlot,
        recordNoShow,
        recordCompletedVisit
      }}
    >
      {children}
    </ClientContext.Provider>
  );
};
