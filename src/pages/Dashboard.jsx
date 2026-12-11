import React, { useRef, useState, useMemo, useEffect } from 'react';
import { useNavigate, useOutletContext, useLocation } from 'react-router-dom';
import {
  Scissors,
  Tv,
  Flame,
  ShieldCheck,
  Download,
  Upload,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Plus,
  Clock,
  MessageSquare,
  UserCheck,
  X,
  ArrowRight,
  UserPlus,
  QrCode,
  Calendar,
  AlertTriangle,
  Wallet,
  CreditCard,
  Banknote,
  ShoppingBag,
  Star,
  Ticket,
  Trash2,
  SlidersHorizontal,
  Lock,
  History,
  RotateCcw,
} from 'lucide-react';
import { useClients, getFadeAlert } from '../context/ClientContext';
import { useShop } from '../context/ShopContext';
import {
  loadLocalShopState,
  saveLocalShopState,
  dispatchBarberAction,
  calculateHoldExpiration,
  verifyOwnerPin,
  updateOwnerPin,
  listCloudBackups,
  restoreCloudBackup,
} from '../lib/syncService';
import {
  DEFAULT_SHOP_SLUG,
  buildAppointmentWhatsAppConfirmationUrl,
  buildCustomerPortalUrl,
  buildWhatsAppUrl,
  extractBookingPromoInfo,
  getShopLocalDateTime,
  resolveServicePrice,
  getActiveBarbers,
} from '../lib/shopUtils';
import { getClientPortrait } from '../lib/imageUtils';
import VisualAgendaTimeline from '../components/VisualAgendaTimeline';
import ScheduleAndServicesModal from '../components/ScheduleAndServicesModal';
import { soundFx } from '../lib/soundFx';

const QUICK_SERVICES = [
  'Skin Fade (20€)',
  'Corte y Barba (30€)',
  'Solo Barba (15€)',
  'Corte Clásico (18€)',
];

function buildChairsForShop(shop, slug) {
  const defaultShowcase = [
    {
      id: 'SILLÓN 1',
      barberId: 'rex',
      barber: 'REX',
      specialty: 'Degradados',
      status: 'CUTTING',
      clientId: '3',
      clientName: 'Álex Rivera',
      service: 'Skin Fade #000 + Navaja',
      price: 18,
    },
    {
      id: 'SILLÓN 2',
      barberId: 'kiko',
      barber: 'KIKO',
      specialty: 'Corte & Street',
      status: 'WALKIN',
      clientId: null,
      clientName: '',
      service: '',
    },
    {
      id: 'SILLÓN 3',
      barberId: 'nico',
      barber: 'NICO',
      specialty: 'Barba & Tijera',
      status: 'BEARD',
      clientId: '2',
      clientName: 'Dani Morales',
      service: 'Low Taper + Ritual Toalla',
      price: 20,
    },
  ];

  const rawBarbers = Array.isArray(shop?.barbers) ? shop.barbers : [];
  if (slug === DEFAULT_SHOP_SLUG) {
    const untouchedDemo =
      rawBarbers.length === 3 &&
      rawBarbers.every((b) => b.available !== false) &&
      rawBarbers[0]?.id === 'rex' &&
      rawBarbers[1]?.id === 'kiko' &&
      rawBarbers[2]?.id === 'nico' &&
      rawBarbers[0]?.name === 'REX' &&
      rawBarbers[1]?.name === 'KIKO' &&
      rawBarbers[2]?.name === 'NICO';
    if (untouchedDemo || rawBarbers.length === 0) return defaultShowcase;
  }

  const shopBarbers = getActiveBarbers(shop, 'Barbero Titular');
  return shopBarbers.map((b, idx) => {
    const demoPreset = slug === DEFAULT_SHOP_SLUG ? defaultShowcase.find((d) => d.barberId === b.id) : null;
    if (demoPreset) {
      return {
        ...demoPreset,
        barber: b.name || demoPreset.barber,
        specialty: b.specialty || b.role || demoPreset.specialty,
      };
    }
    return {
      id: b.chair || `SILLÓN ${idx + 1}`,
      barberId: b.id,
      barber: b.name || `Barbero ${idx + 1}`,
      specialty: b.specialty || b.role || 'Master Barber',
      status: 'WALKIN',
      clientId: null,
      clientName: '',
      service: '',
      price: null,
      appointmentId: null,
    };
  });
}

const CHAIR_STATES = {
  CUTTING: {
    code: 'CUTTING',
    label: 'CORTANDO',
    badgeClass: 'bg-[#10B981]/20 text-[#34D399] border-[#10B981]/50',
    dotClass: 'bg-[#10B981] animate-pulse',
    borderTop: 'border-t-[#10B981]',
  },
  WALKIN: {
    code: 'WALKIN',
    label: 'LIBRE',
    badgeClass: 'bg-[#3B82F6]/20 text-[#60A5FA] border-[#3B82F6]/50',
    dotClass: 'bg-[#60A5FA]',
    borderTop: 'border-t-[#3B82F6]',
  },
  BEARD: {
    code: 'BEARD',
    label: 'BARBA & VAPOR',
    badgeClass: 'bg-[#F59E0B]/20 text-[#FBBF24] border-[#F59E0B]/50',
    dotClass: 'bg-[#FBBF24] animate-pulse',
    borderTop: 'border-t-[#F59E0B]',
  },
};

const Dashboard = () => {
  const {
    clients,
    addClient,
    quickAddSession,
    consumeBonoSession,
    recordCompletedVisit,
    importClientsBackup,
    businessMode,
    activeModeConfig,
    walkInQueue = [],
    addWalkIn,
    removeWalkIn,
    notifyWalkInWhatsApp,
  } = useClients();
  const {
    activeShop,
    activeShopSlug,
    resolvedPin,
    lastSyncTime,
    needsPinSync,
    forceSyncNow,
    updateShopScheduleAndServices,
  } = useShop();
  const shopPin = resolvedPin || activeShop?.pin || '';

  const navigate = useNavigate();
  const location = useLocation();
  const outletCtx = useOutletContext() || {};
  const { openKiosk, openNoShow, openQRPoster } = outletCtx;
  const backupInputRef = useRef(null);

  const [notice, setNotice] = useState('');
  const [isAddingWalkIn, setIsAddingWalkIn] = useState(false);
  const [quickCreateAptTick, setQuickCreateAptTick] = useState(0);
  const [pickingForChairId, setPickingForChairId] = useState(null);
  const [quickClientName, setQuickClientName] = useState('');
  const [cashierPeriod, setCashierPeriod] = useState('today'); // 'today' | 'week' | 'month'
  const [followUpPrompt, setFollowUpPrompt] = useState(null);

  // Trigger rápido desde el botón móvil "+ Nuevo" (/?quick=walkin | /?quick=appointment)
  useEffect(() => {
    const params = new URLSearchParams(location.search || '');
    const quick = params.get('quick');
    if (quick === 'walkin') {
      setIsAddingWalkIn(true);
      params.delete('quick');
      navigate({ pathname: location.pathname, search: params.toString() ? `?${params.toString()}` : '' }, { replace: true });
    } else if (quick === 'appointment') {
      setAgendaViewMode('timeline');
      setQuickCreateAptTick((t) => t + 1);
      params.delete('quick');
      navigate({ pathname: location.pathname, search: params.toString() ? `?${params.toString()}` : '' }, { replace: true });
    }
  }, [location.search, location.pathname, navigate]);

  const shopQuickServices = useMemo(() => {
    if (Array.isArray(activeShop?.services) && activeShop.services.length > 0) {
      return activeShop.services.slice(0, 6).map(
        (s) => `${s.name} (${s.priceLabel || `${s.price}€`})`
      );
    }
    return QUICK_SERVICES;
  }, [activeShop?.services]);

  const shopBarbersList = useMemo(() => {
    const active = getActiveBarbers(activeShop, 'Barbero Titular');
    if (active.length === 1) return [active[0].name];
    return ['Cualquiera', ...active.map((b) => b.name)];
  }, [activeShop]);

  const [walkInForm, setWalkInForm] = useState(() => ({
    name: '',
    phone: '',
    service: shopQuickServices[0] || QUICK_SERVICES[0],
    barber: shopBarbersList[0] || 'Cualquiera',
    waitMinutes: 15,
  }));

  useEffect(() => {
    setWalkInForm((prev) => ({
      ...prev,
      service: shopQuickServices[0] || QUICK_SERVICES[0],
      barber: shopBarbersList[0] || 'Cualquiera',
    }));
  }, [activeShopSlug, shopQuickServices, shopBarbersList]);

  // Paneles administrativos ocultos por defecto para mantener la vista 100% limpia
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isCashierOpen, setIsCashierOpen] = useState(false);
  const [isCashierUnlocked, setIsCashierUnlocked] = useState(false);
  const [unlockedOwnerPin, setUnlockedOwnerPin] = useState('');
  const [cashPinInput, setCashPinInput] = useState('');
  const [cashPinError, setCashPinError] = useState('');
  const [cashPinChecking, setCashPinChecking] = useState(false);
  const [showBackupsPanel, setShowBackupsPanel] = useState(false);
  const [cloudBackups, setCloudBackups] = useState([]);
  const [backupsLoading, setBackupsLoading] = useState(false);
  const [confirmRestoreDate, setConfirmRestoreDate] = useState('');
  const [backupNotice, setBackupNotice] = useState('');
  const [isServiceDurationsOpen, setIsServiceDurationsOpen] = useState(false);
  const [isScheduleEditorOpen, setIsScheduleEditorOpen] = useState(false);
  const [agendaViewMode, setAgendaViewMode] = useState('timeline'); // 'timeline' (Booksy) | 'cards'
  const [waConfirmPrompt, setWaConfirmPrompt] = useState(null);
  const [commissionRate, setCommissionRate] = useState(50); // % que se lleva el barbero (50%, 60%, 40%)
  const [chairProductAddon, setChairProductAddon] = useState({}); // { 'SILLÓN 1': true/false }
  const [, setReviewTick] = useState(0);

  useEffect(() => {
    setIsCashierUnlocked(false);
    setUnlockedOwnerPin('');
    setCashPinInput('');
    setCashPinError('');
    setShowBackupsPanel(false);
    setCloudBackups([]);
    setConfirmRestoreDate('');
    setBackupNotice('');
    setWaConfirmPrompt(null);
  }, [activeShopSlug]);

  // Refresh reviewQueue countdown every 30s
  useEffect(() => {
    const t = setInterval(() => setReviewTick((v) => v + 1), 30000);
    return () => clearInterval(t);
  }, []);

  const loadShopReviewQueue = (slug) => {
    try {
      const saved = localStorage.getItem(`kutz_${slug}_review_queue_v2`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // fallback
    }
    if (slug !== DEFAULT_SHOP_SLUG) return [];
    const now = Date.now();
    return [
      {
        id: 'rev-demo-1',
        clientName: 'Álex Rivera',
        phone: '+34 622 345 678',
        service: 'Skin Fade #000 + Navaja',
        completedAt: now - 35 * 60 * 1000,
        sendAfter: now - 5 * 60 * 1000,
        sent: false,
      },
    ];
  };

  const loadShopDailySales = (slug) => {
    try {
      const saved = localStorage.getItem(`kutz_${slug}_daily_sales_v2`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // fallback
    }
    if (slug !== DEFAULT_SHOP_SLUG) return [];
    const todayIso = getShopLocalDateTime(activeShop, new Date()).isoDate;
    const nowMs = Date.now();
    return [
      { id: 's-1', barber: 'REX', clientName: 'Carlos M.', service: 'Skin Fade #000 + Navaja', amount: 18, productAmount: 12, method: 'cash', time: '10:30', dateIso: todayIso, timestamp: nowMs - 7200000 },
      { id: 's-2', barber: 'KIKO', clientName: 'Jorge L.', service: 'Full Combo (Corte + Barba)', amount: 30, productAmount: 0, method: 'bizum', time: '11:15', dateIso: todayIso, timestamp: nowMs - 5400000 },
      { id: 's-3', barber: 'REX', clientName: 'Mateo V.', service: 'Skin Fade #000 + Navaja', amount: 18, productAmount: 0, method: 'bizum', time: '12:00', dateIso: todayIso, timestamp: nowMs - 3600000 },
      { id: 's-4', barber: 'NICO', clientName: 'Pedro S.', service: 'Low Taper + Ritual Toalla', amount: 20, productAmount: 12, method: 'cash', time: '12:45', dateIso: todayIso, timestamp: nowMs - 1800000 },
    ];
  };

  const [reviewQueue, setReviewQueue] = useState(() => loadShopReviewQueue(activeShopSlug));
  const [dailySales, setDailySales] = useState(() => loadShopDailySales(activeShopSlug));
  const [completedToday, setCompletedToday] = useState(() => loadShopDailySales(activeShopSlug).length);

  const [openDrawers] = useState({
    telemetry: false,
    vault: false,
    rgpd: false,
  });

  // Estado interactivo de los sillones del salón (derivado dinámicamente de activeShop.barbers, preservando clientes sentados durante sync)
  const [chairs, setChairs] = useState(() => buildChairsForShop(activeShop, activeShopSlug));
  const prevChairsSlugRef = useRef(activeShopSlug);
  const barbersSignature = useMemo(() => JSON.stringify(activeShop?.barbers || []), [activeShop?.barbers]);

  useEffect(() => {
    const sales = loadShopDailySales(activeShopSlug);
    setDailySales(sales);
    setCompletedToday(sales.length);
    setReviewQueue(loadShopReviewQueue(activeShopSlug));
  }, [activeShopSlug, lastSyncTime]);

  useEffect(() => {
    const nextBaseChairs = buildChairsForShop(activeShop, activeShopSlug);
    const isSameSlug = prevChairsSlugRef.current === activeShopSlug;
    prevChairsSlugRef.current = activeShopSlug;
    setChairs((prev) => {
      if (!isSameSlug || !Array.isArray(prev) || prev.length === 0) {
        return nextBaseChairs;
      }
      // Preserve any occupied chair state while updating barber names/specialties or adding/removing chairs
      return nextBaseChairs.map((baseCh) => {
        const prevCh = prev.find(
          (p) => (baseCh.barberId && p.barberId === baseCh.barberId) || p.id === baseCh.id
        );
        if (prevCh && prevCh.status !== 'WALKIN') {
          return {
            ...baseCh,
            status: prevCh.status,
            clientId: prevCh.clientId,
            clientName: prevCh.clientName,
            service: prevCh.service,
            price: prevCh.price,
            appointmentId: prevCh.appointmentId,
          };
        }
        return baseCh;
      });
    });
  }, [activeShopSlug, barbersSignature, activeShop]);

  const handleSaveShopScheduleAndServices = async ({ schedule: updatedSchedule, services: updatedServices, barbers: updatedBarbers }) => {
    soundFx.playClick();
    soundFx.triggerHaptic(15);
    const fullSchedule = {
      ...(activeShop?.schedule || {}),
      ...updatedSchedule,
      slotIntervalMinutes: Number(updatedSchedule.slotMinutes) || 30,
      daysOpen: updatedSchedule.workDays,
    };

    const hasBarbers = Array.isArray(updatedBarbers) && updatedBarbers.length > 0;
    const state = loadLocalShopState(activeShopSlug);
    const nextConfig = {
      ...activeShop,
      schedule: fullSchedule,
      services: updatedServices,
      ...(hasBarbers ? { barbers: updatedBarbers } : {}),
      updatedAt: Date.now(),
    };
    saveLocalShopState(activeShopSlug, { ...state, config: nextConfig });

    let dispatchRes = null;
    const payload = {
      schedule: fullSchedule,
      services: updatedServices,
      ...(hasBarbers ? { barbers: updatedBarbers } : {}),
    };
    if (updateShopScheduleAndServices) {
      dispatchRes = await updateShopScheduleAndServices(payload);
    } else {
      dispatchRes = await dispatchBarberAction(
        activeShopSlug,
        'update_shop_schedule',
        payload,
        shopPin
      );
    }
    setIsScheduleEditorOpen(false);
    setIsServiceDurationsOpen(false);
    if (dispatchRes?.remoteSynced) {
      showToast('✓ Horarios, tarifas y equipo guardados en la nube y actualizados en la web QR');
    } else {
      showToast('⚠️ Guardado en este dispositivo · pendiente de PIN o conexión para subir a la web QR');
    }
  };

  const handleUpdateOwnerPin = async ({ currentOwnerPin, newOwnerPin }) => {
    const res = await updateOwnerPin(activeShopSlug, currentOwnerPin, newOwnerPin, shopPin);
    if (res?.success) {
      setIsCashierUnlocked(false);
      setUnlockedOwnerPin('');
      if (forceSyncNow) await forceSyncNow().catch(() => {});
    }
    return res;
  };

  const handleCashPinUnlock = async (e) => {
    e.preventDefault();
    soundFx.playClick();
    setCashPinError('');
    const cleanPin = cashPinInput.trim();
    if (!/^\d{4}$/.test(cleanPin)) {
      setCashPinError('Introduce un PIN de 4 dígitos.');
      return;
    }
    setCashPinChecking(true);
    const res = await verifyOwnerPin(activeShopSlug, cleanPin, shopPin);
    setCashPinChecking(false);
    if (res?.success) {
      soundFx.playSuccess();
      setIsCashierUnlocked(true);
      setUnlockedOwnerPin(cleanPin);
      setCashPinInput('');
    } else {
      soundFx.playAlert?.();
      setCashPinError(res?.error || 'PIN de caja incorrecto.');
    }
  };

  const handleLockCashbox = () => {
    soundFx.playClick();
    setIsCashierUnlocked(false);
    setUnlockedOwnerPin('');
    setCashPinInput('');
    setCashPinError('');
    setShowBackupsPanel(false);
    setConfirmRestoreDate('');
  };

  const handleToggleBackupsPanel = async () => {
    soundFx.playClick();
    const nextOpen = !showBackupsPanel;
    setShowBackupsPanel(nextOpen);
    setConfirmRestoreDate('');
    setBackupNotice('');
    if (nextOpen) {
      setBackupsLoading(true);
      const res = await listCloudBackups(activeShopSlug, unlockedOwnerPin || shopPin, shopPin);
      setBackupsLoading(false);
      if (res?.success && Array.isArray(res.backups)) {
        setCloudBackups(res.backups);
      } else {
        setBackupNotice(res?.error || 'No hay copias disponibles todavía.');
      }
    }
  };

  const handleRestoreBackup = async (dateKey) => {
    soundFx.playClick();
    setBackupsLoading(true);
    setBackupNotice('');
    const res = await restoreCloudBackup(activeShopSlug, dateKey, unlockedOwnerPin || shopPin, shopPin);
    if (res?.success) {
      if (forceSyncNow) await forceSyncNow().catch(() => {});
      setConfirmRestoreDate('');
      setBackupNotice(`✅ Copia del ${dateKey} restaurada correctamente.`);
      showToast(`✅ Datos restaurados a la copia del ${dateKey}`);
    } else {
      setBackupNotice(res?.error || 'Error al restaurar la copia.');
    }
    setBackupsLoading(false);
  };

  const showToast = (msg) => {
    setNotice(msg);
    setTimeout(() => setNotice(''), 3400);
  };

  // Terminar sillón: precio real del catálogo o Bono VIP + guarda visita en ficha + completa cita + ofrece repaso en 2–3 semanas
  const handleFinishChair = (chairId, paymentMethod = 'cash', bonoId = null) => {
    soundFx.playClick();
    soundFx.triggerHaptic(15);

    const targetChair = chairs.find((c) => c.id === chairId);
    if (targetChair && targetChair.status !== 'WALKIN') {
      const matched = clients.find(
        (c) =>
          (targetChair.clientId && String(c.id) === String(targetChair.clientId)) ||
          String(c.name || '').toLowerCase().trim() === String(targetChair.clientName || '').toLowerCase().trim()
      );

      const resolvedServicePrice = resolveServicePrice(
        targetChair.service,
        activeShop?.services || [],
        targetChair.price
      );

      let usedBono = false;
      if (paymentMethod === 'bono' && matched && bonoId && consumeBonoSession) {
        const consumed = consumeBonoSession(
          matched.id,
          bonoId,
          `Cerrado en ${chairId} (${targetChair.service || 'Corte'})`
        );
        if (consumed) {
          usedBono = true;
        }
      }

      if (!usedBono && matched && quickAddSession) {
        quickAddSession(matched.id, {
          name: targetChair.service || 'Corte en sillón',
          formula: matched.treatments?.[0]?.formula || matched.treatment || '',
          barber: targetChair.barber || activeShop?.barbers?.[0]?.name || 'Barbero',
          notes: `Servicio completado en ${chairId}`,
          incrementCompletedVisit: true,
        });
      } else if (!usedBono && matched && recordCompletedVisit) {
        recordCompletedVisit(matched.id);
      }

      const basePrice = usedBono ? 0 : resolvedServicePrice;
      const hasProduct = Boolean(chairProductAddon[chairId]);
      const productPrice = hasProduct ? 12 : 0;
      const finishedAt = Date.now();
      const todayIso = getShopLocalDateTime(activeShop, new Date(finishedAt)).isoDate;

      const newSale = {
        id: `sale-${finishedAt}`,
        barber: targetChair.barber || activeShop?.barbers?.[0]?.name || 'Barbero',
        clientName: targetChair.clientName || 'Cliente',
        service: targetChair.service || activeShop?.services?.[0]?.name || 'Corte',
        amount: basePrice,
        productAmount: productPrice,
        method: usedBono ? 'bono' : paymentMethod,
        dateIso: todayIso,
        timestamp: finishedAt,
        time: new Date(finishedAt).toLocaleTimeString('es-ES', {
          hour: '2-digit',
          minute: '2-digit',
        }),
      };

      setDailySales((prev) => {
        const next = [newSale, ...prev];
        try {
          localStorage.setItem(`kutz_${activeShopSlug}_daily_sales_v2`, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });

      dispatchBarberAction(activeShopSlug, 'record_sale', { sale: newSale }, shopPin).catch(() => {});

      if (targetChair.appointmentId) {
        setQrAppointments((prev) =>
          prev.map((a) =>
            String(a.id) === String(targetChair.appointmentId)
              ? { ...a, status: 'completed', completedAt: finishedAt }
              : a
          )
        );
      }

      dispatchBarberAction(
        activeShopSlug,
        'finish',
        {
          chairId,
          clientId: matched?.id || null,
          appointmentId: targetChair.appointmentId || null,
          serviceName: targetChair.service || 'Corte en sillón',
          skipClientAppend: Boolean(matched),
        },
        shopPin
      ).catch(() => {});

      setChairProductAddon((prev) => ({ ...prev, [chairId]: false }));
      const totalCharged = basePrice + productPrice;
      const methodLabel = usedBono
        ? 'Bono VIP descontado'
        : paymentMethod === 'bizum'
        ? 'Bizum/Tarjeta'
        : 'Efectivo';
      showToast(
        usedBono
          ? `✓ Bono VIP descontado (${productPrice ? `+${productPrice}€ producto · ` : ''}${targetChair.clientName})`
          : `✓ Cobrado ${totalCharged}€ (${methodLabel}) · Visita guardada en ficha`
      );

      // Ofrecer repaso en 2–3 semanas en 1 toque
      setFollowUpPrompt({
        clientName: targetChair.clientName || 'Cliente',
        phone: matched?.phone || '',
        service: targetChair.service || activeShop?.services?.[0]?.name || 'Corte',
        price: resolvedServicePrice,
        barberId: targetChair.barberId || activeShop?.barbers?.[0]?.id || 'any',
        barberName: targetChair.barber || activeShop?.barbers?.[0]?.name || 'Barbero',
      });

      const reviewEntry = {
        id: `rev-${finishedAt}`,
        clientName: targetChair.clientName || 'Cliente',
        phone: matched?.phone || '',
        service: targetChair.service || 'Corte',
        completedAt: finishedAt,
        sendAfter: finishedAt + 30 * 60 * 1000,
        sent: false,
      };
      setReviewQueue((prev) => {
        const next = [reviewEntry, ...prev].slice(0, 12);
        try {
          localStorage.setItem(`kutz_${activeShopSlug}_review_queue_v2`, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    } else {
      showToast(`✓ Corte terminado. ${chairId} libre.`);
    }

    setChairs((prev) =>
      prev.map((ch) =>
        ch.id === chairId
          ? {
              ...ch,
              status: 'WALKIN',
              clientId: null,
              clientName: '',
              service: '',
              price: null,
              appointmentId: null,
            }
          : ch
      )
    );
    setCompletedToday((c) => c + 1);
  };

  // Reservar repaso en 2 o 3 semanas en 1 toque desde el banner post-corte
  const handleQuickFollowUpBooking = async (daysAhead = 14) => {
    if (!followUpPrompt) return;
    soundFx.playClick();
    const localNow = getShopLocalDateTime(activeShop, new Date());
    const [y, m, d] = localNow.isoDate.split('-').map(Number);
    const targetDt = new Date(y, m - 1, d + daysAhead, 12, 0, 0);
    // Si cae en domingo y la barbería no abre domingos, mover a lunes
    const workDays = activeShop?.schedule?.workDays || [1, 2, 3, 4, 5, 6];
    if (!workDays.includes(targetDt.getDay())) {
      targetDt.setDate(targetDt.getDate() + 1);
    }
    const iso = `${targetDt.getFullYear()}-${String(targetDt.getMonth() + 1).padStart(2, '0')}-${String(targetDt.getDate()).padStart(2, '0')}`;
    const defaultOpen = activeShop?.schedule?.openTime || '10:00';
    await handleAddManualAppointment({
      clientName: followUpPrompt.clientName,
      clientPhone: followUpPrompt.phone,
      serviceName: followUpPrompt.service,
      price: followUpPrompt.price,
      barberId: followUpPrompt.barberId,
      barberName: followUpPrompt.barberName,
      date: iso,
      timeSlot: defaultOpen,
      durationMinutes: Number(activeShop?.schedule?.slotMinutes || 60),
      status: 'confirmed',
    });
    setFollowUpPrompt(null);
    showToast(`📅 Repaso de ${followUpPrompt.clientName} guardado para el ${iso}`);
  };

  // Alternar entre Cortando y Barba si está ocupado
  const handleToggleChairType = (chairId) => {
    soundFx.playClick();
    setChairs((prev) =>
      prev.map((ch) => {
        if (ch.id !== chairId) return ch;
        const nextStatus = ch.status === 'BEARD' ? 'CUTTING' : 'BEARD';
        return { ...ch, status: nextStatus };
      })
    );
  };

  // Sentar al primero de la cola en un sillón específico (o en el primero libre)
  const handleSeatNextInChair = (targetChairId = null) => {
    if (!walkInQueue || walkInQueue.length === 0) {
      soundFx.playClick();
      setPickingForChairId(targetChairId);
      return;
    }

    const freeChair = targetChairId
      ? chairs.find((c) => c.id === targetChairId)
      : chairs.find((c) => c.status === 'WALKIN');

    if (!freeChair) {
      soundFx.playClick();
      showToast('Todos los sillones están ocupados. Termina uno primero.');
      return;
    }

    soundFx.playClick();
    soundFx.triggerHaptic(15);
    const nextClient = walkInQueue[0];

    setChairs((prev) =>
      prev.map((ch) =>
        ch.id === freeChair.id
          ? {
              ...ch,
              status: nextClient.service?.toLowerCase().includes('barba')
                ? 'BEARD'
                : 'CUTTING',
              clientId: null,
              clientName: nextClient.name,
              service: nextClient.service || 'Skin Fade',
            }
          : ch
      )
    );

    if (removeWalkIn) {
      removeWalkIn(nextClient.id);
    }
    showToast(`🪑 ¡${nextClient.name} sentado en ${freeChair.id}!`);
  };

  // Sentar manualmente un cliente en un sillón libre
  const handleManualSeat = (chairId, selectedClient) => {
    soundFx.playClick();
    soundFx.triggerHaptic(12);
    setChairs((prev) =>
      prev.map((ch) =>
        ch.id === chairId
          ? {
              ...ch,
              status: 'CUTTING',
              clientId: selectedClient.id || null,
              clientName: selectedClient.name,
              service:
                selectedClient.treatments?.[0]?.name ||
                selectedClient.treatment ||
                'Corte de Cabello',
            }
          : ch
      )
    );
    setPickingForChairId(null);
    setQuickClientName('');
    showToast(`✂️ ${selectedClient.name} en ${chairId}`);
  };

  // Apuntar alguien a la cola rápidamente
  const handleAddWalkInSubmit = (e) => {
    e.preventDefault();
    if (!walkInForm.name.trim()) return;
    soundFx.playClick();
    soundFx.triggerHaptic(12);
    if (addWalkIn) {
      addWalkIn(walkInForm);
    }
    setWalkInForm({
      name: '',
      phone: '',
      service: shopQuickServices[0] || QUICK_SERVICES[0],
      barber: shopBarbersList[0] || 'Cualquiera',
      waitMinutes: 15,
    });
    setIsAddingWalkIn(false);
    showToast(`⏳ ${walkInForm.name} apuntado a la cola`);
  };

  // Mandar WhatsApp rápido (con prefijo 34 normalizado y enlace directo de reserva)
  const handleDirectWhatsApp = (client, insight) => {
    soundFx.playClick();
    const firstName = (client.name || 'crack').split(' ')[0];
    const shopLabel = activeShop?.name || 'KUTZ Barber';
    const portalUrl = buildCustomerPortalUrl('', activeShopSlug);
    const baseDraft =
      insight?.whatsappDraft ||
      `¡Qué pasa ${firstName}! 💈 Ya toca repasar ese degradado en ${shopLabel}. ¿Te guardamos sitio esta semana? 🔥`;
    const draft = baseDraft.includes('/r/')
      ? baseDraft
      : `${baseDraft}\n\nReserva en 10 seg aquí sin esperar 👉 ${portalUrl}`;
    const cleanDigits = (client.phone || '').replace(/\D/g, '');
    if (cleanDigits.length >= 9) {
      window.open(
        buildWhatsAppUrl(client.phone, draft),
        '_blank',
        'noopener,noreferrer'
      );
    } else {
      navigate(`/clients/${client.id}`);
    }
  };

  // Copias de seguridad JSON
  const handleExportBackup = () => {
    soundFx.playClick();
    const backupPayload = {
      exportDate: new Date().toISOString(),
      studio: activeModeConfig?.badge || 'KUTZ Barber Studio',
      businessMode,
      totalClients: clients.length,
      clients,
    };

    const blob = new Blob([JSON.stringify(backupPayload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `kutz_barber_copia_${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast('✓ Copia de seguridad guardada');
  };

  const handleImportBackup = (e) => {
    soundFx.playClick();
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const parsed = JSON.parse(event.target.result);
        const targetArray = Array.isArray(parsed) ? parsed : parsed.clients;
        if (importClientsBackup && importClientsBackup(targetArray)) {
          showToast(`✓ Restaurados ${targetArray.length} clientes`);
        }
      } catch {
        alert('El archivo no es una copia válida.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const busyChairsCount = chairs.filter((c) => c.status !== 'WALKIN').length;
  const freeChairExists = chairs.some((c) => c.status === 'WALKIN');
  const signedConsents = clients.filter((c) => c.consent?.signed).length;

  // Filtrar ventas de caja por periodo real: Hoy (por defecto) / Semana / Mes
  const filteredSales = useMemo(() => {
    const localNow = getShopLocalDateTime(activeShop, new Date());
    const todayIso = localNow.isoDate;
    const nowMs = Date.now();
    const weekAgoMs = nowMs - 7 * 24 * 60 * 60 * 1000;
    const monthPrefix = todayIso.slice(0, 7); // YYYY-MM

    return dailySales.filter((s) => {
      const saleIso =
        s.dateIso ||
        (s.timestamp ? getShopLocalDateTime(activeShop, new Date(Number(s.timestamp))).isoDate : todayIso);
      if (cashierPeriod === 'today') return saleIso === todayIso;
      if (cashierPeriod === 'week') {
        if (s.timestamp) return Number(s.timestamp) >= weekAgoMs;
        return saleIso === todayIso;
      }
      return saleIso.startsWith(monthPrefix);
    });
  }, [dailySales, cashierPeriod, activeShop]);

  // Cálculos automáticos de Caja y Comisiones de Barberos (derivados de activeShop.barbers y periodo activo)
  const cashierSummary = useMemo(() => {
    let totalServices = 0;
    let totalProducts = 0;
    let cashTotal = 0;
    let bizumTotal = 0;
    const byBarber = {};

    const shopBarbers =
      Array.isArray(activeShop?.barbers) && activeShop.barbers.length > 0
        ? activeShop.barbers
        : [{ name: 'Barbero' }];

    shopBarbers.forEach((b) => {
      const key = String(b.name || 'Barbero').toUpperCase();
      byBarber[key] = { cuts: 0, servicesRev: 0, productsRev: 0 };
    });

    const defaultBarberKey = String(shopBarbers[0]?.name || 'BARBERO').toUpperCase();

    filteredSales.forEach((s) => {
      const srvAmt = Number(s.amount) || 0;
      const prdAmt = Number(s.productAmount) || 0;
      const lineTotal = srvAmt + prdAmt;
      totalServices += srvAmt;
      totalProducts += prdAmt;
      if (s.method === 'bizum') bizumTotal += lineTotal;
      else if (s.method === 'bono') cashTotal += prdAmt;
      else cashTotal += lineTotal;

      const bKey = String(s.barber || defaultBarberKey).toUpperCase();
      if (!byBarber[bKey]) {
        byBarber[bKey] = { cuts: 0, servicesRev: 0, productsRev: 0 };
      }
      byBarber[bKey].cuts += 1;
      byBarber[bKey].servicesRev += srvAmt;
      byBarber[bKey].productsRev += prdAmt;
    });

    const grandTotal = totalServices + totalProducts;
    const barberRows = Object.entries(byBarber).map(([name, data]) => {
      const barberCutShare = Math.round((data.servicesRev * commissionRate) / 100);
      const barberProductBonus = Math.round(data.productsRev * 0.2);
      const barberPayout = barberCutShare + barberProductBonus;
      const shopNet = data.servicesRev + data.productsRev - barberPayout;
      return {
        name,
        cuts: data.cuts,
        totalGenerated: data.servicesRev + data.productsRev,
        barberPayout,
        shopNet,
      };
    });

    const totalBarberPayouts = barberRows.reduce((acc, r) => acc + r.barberPayout, 0);
    const totalShopNet = grandTotal - totalBarberPayouts;

    return {
      grandTotal,
      totalServices,
      totalProducts,
      cashTotal,
      bizumTotal,
      barberRows,
      totalBarberPayouts,
      totalShopNet,
      salesCount: filteredSales.length,
    };
  }, [filteredSales, commissionRate, activeShop?.barbers]);

  // Clientes que llevan +15 días sin venir (para avisar hoy en 1 toque)
  const retouchClients = useMemo(() => {
    return clients
      .map((c) => ({ client: c, alert: getFadeAlert(c) }))
      .filter(({ alert }) => alert.requiresRetouch || alert.elapsedDays >= 14)
      .slice(0, 3);
  }, [clients]);

  const showcaseClients =
    retouchClients.length > 0
      ? retouchClients
      : clients.slice(0, 3).map((c) => ({ client: c, alert: getFadeAlert(c) }));

  // Mantener referencia a openDrawers para contratos internos sin ensuciar la UI
  void openDrawers;

  // =========================================================================
  // MOTOR DE RESERVAS QR & EMPAREJAMIENTO AUTOMÁTICO CON TARJETAS 3D
  // =========================================================================
  const [qrAppointments, setQrAppointments] = useState([]);

  useEffect(() => {
    const state = loadLocalShopState(activeShopSlug);
    const todayIso = getShopLocalDateTime(activeShop, new Date()).isoDate;
    let list = Array.isArray(state.appointments) ? state.appointments : [];

    // Solo sembrar ejemplos demo en kutz-madrid; en joseh-barber y cualquier barbería real mostrar solo citas reales
    const demoSeededKey = `kutz_qr_demo_seeded_${activeShopSlug}_v1`;
    const isSeeded =
      typeof window !== 'undefined' && window.localStorage
        ? window.localStorage.getItem(demoSeededKey)
        : true;

    if (activeShopSlug === DEFAULT_SHOP_SLUG && list.length === 0 && !isSeeded) {
      const now = Date.now();
      list = [
        {
          id: `apt-demo-alex-${now}`,
          shopSlug: activeShopSlug,
          type: 'appointment',
          clientName: 'Álex Rivera',
          clientPhone: '+34 622 345 678',
          barberId: 'rex',
          barberName: 'REX',
          serviceId: 'skin-fade',
          serviceName: 'Skin Fade #000 + Navaja',
          price: 25,
          date: todayIso,
          timeSlot: '17:30',
          indicativeStyle: 'Lo mismo de siempre',
          status: 'pending',
          createdAt: now,
          holdExpiresAt: calculateHoldExpiration(now, 10),
        },
        {
          id: `apt-demo-marcos-${now + 1}`,
          shopSlug: activeShopSlug,
          type: 'appointment',
          clientName: 'Marcos Peña',
          clientPhone: '+34 644 890 123',
          barberId: 'kiko',
          barberName: 'KIKO',
          serviceId: 'taper-fade',
          serviceName: 'Low Taper + Barba',
          price: 32,
          date: todayIso,
          timeSlot: '18:00',
          indicativeStyle: 'Low Taper Fade #0.5',
          status: 'pending',
          createdAt: now,
          holdExpiresAt: calculateHoldExpiration(now, 10),
        },
      ];
      saveLocalShopState(activeShopSlug, { ...state, appointments: list });
      try {
        window.localStorage.setItem(demoSeededKey, '1');
      } catch {
        // ignore
      }
    }

    setQrAppointments(list);
  }, [activeShopSlug, activeShop, lastSyncTime]);

  // Cruzar teléfono de cada cita QR con las fichas de Clientes 3D para extraer su receta
  const enrichedAppointments = useMemo(() => {
    const cleanDigits = (p) => String(p || '').replace(/\D/g, '').slice(-9);

    return qrAppointments
      .filter((a) => a.status === 'pending' || a.status === 'confirmed' || a.status === 'expired')
      .map((apt) => {
        const aptDigits = cleanDigits(apt.clientPhone || apt.rawPhone);
        const matchedClient = clients.find((c) => {
          const cDigits = cleanDigits(c.phone);
          if (aptDigits && cDigits && aptDigits === cDigits) return true;
          return (
            String(c.name || '').toLowerCase().trim() ===
            String(apt.clientName || '').toLowerCase().trim()
          );
        });

        const latestFormula =
          matchedClient?.treatments?.[0]?.formula ||
          matchedClient?.formula ||
          '';
        const recipePills = latestFormula
          ? latestFormula
              .split(/\s*(?:→|\+|\/|,)\s*/)
              .map((s) => s.trim())
              .filter(Boolean)
              .slice(0, 4)
          : [];
        const activeBono = (matchedClient?.bonos || []).find(
          (b) => b.status === 'active' && b.usedSessions < b.totalSessions
        );

        return {
          ...apt,
          matchedClient,
          latestFormula,
          recipePills,
          activeBono,
        };
      });
  }, [qrAppointments, clients]);

  const [dismissedPendingIds, setDismissedPendingIds] = useState([]);
  const clientCancelledAlerts = useMemo(
    () =>
      qrAppointments.filter(
        (a) => a.status === 'cancelled' && a.cancelledBy === 'client' && !a.cancelAlertSeen
      ),
    [qrAppointments]
  );
  const pendingLiveAlerts = useMemo(
    () =>
      enrichedAppointments.filter(
        (a) => a.status === 'pending' && !dismissedPendingIds.includes(a.id)
      ),
    [enrichedAppointments, dismissedPendingIds]
  );

  const seenAlertIdsRef = useRef(null);
  useEffect(() => {
    const liveIds = [
      ...clientCancelledAlerts.filter((a) => !a.isDemo).map((a) => `cancel:${a.id}`),
      ...pendingLiveAlerts.filter((a) => !a.isDemo).map((a) => `pending:${a.id}`),
    ];
    if (seenAlertIdsRef.current === null) {
      seenAlertIdsRef.current = new Set(liveIds);
      return;
    }
    const hasFresh = liveIds.some((id) => !seenAlertIdsRef.current.has(id));
    liveIds.forEach((id) => seenAlertIdsRef.current.add(id));
    if (hasFresh) {
      soundFx.playAlert?.();
    }
  }, [clientCancelledAlerts, pendingLiveAlerts]);

  const handleAckCancelAlert = async (apt) => {
    soundFx.playClick();
    setQrAppointments((prev) => {
      const next = prev.map((a) => (a.id === apt.id ? { ...a, cancelAlertSeen: true } : a));
      const state = loadLocalShopState(activeShopSlug);
      saveLocalShopState(activeShopSlug, { ...state, appointments: next });
      return next;
    });
    const res = await dispatchBarberAction(
      activeShopSlug,
      'ack_cancel',
      { appointmentId: apt.id },
      shopPin
    );
    if (res?.data?.appointments) {
      setQrAppointments(res.data.appointments);
    }
    showToast(`✓ Hueco libre de las ${apt.timeSlot || apt.time} anotado.`);
  };

  // Aprobar cita QR en 1 toque (y crear ficha nueva automáticamente si no era cliente)
  const handleApproveAppointment = async (apt) => {
    soundFx.playClick();
    soundFx.triggerHaptic(15);

    const res = await dispatchBarberAction(
      activeShopSlug,
      'approve',
      { appointmentId: apt.id },
      shopPin
    );
    if (res?.data?.appointments) {
      setQrAppointments(res.data.appointments);
    } else {
      setQrAppointments((prev) =>
        prev.map((a) => (a.id === apt.id ? { ...a, status: 'confirmed' } : a))
      );
    }

    // Conectar o crear la tarjeta 3D usando el cliente canónico del servidor (cero duplicados)
    const serverClient = res?.serverData?.matchedClient;
    if (serverClient && addClient) {
      addClient(serverClient, { skipSync: !res?.queued && !res?.offline });
    } else if (!apt.matchedClient && addClient) {
      addClient(
        {
          id: `c-qr-${apt.id}`,
              name: apt.clientName,
              phone: apt.clientPhone,
              treatment: apt.serviceName || 'Skin Fade',
              notes: `Nuevo por QR · Estilo orientativo pedido: ${
                apt.indicativeStyle || 'Skin Fade'
              }`,
              treatments: [
                {
                  id: `t-qr-${apt.id}`,
                  name: apt.serviceName || 'Reserva QR',
                  formula: apt.indicativeStyle || 'Pendiente de apuntar peines en primer corte',
                  notes: 'Creado automáticamente al aceptar su reserva por QR.',
                  date: new Date().toLocaleDateString('es-ES', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                  }),
                  timestamp: Date.now(),
                },
              ],
            }
      );
      showToast(
        `✓ Cita de ${apt.clientName} aceptada y su nueva Tarjeta 3D creada.`
      );
    } else {
      showToast(`✓ Cita de ${apt.clientName} (${apt.timeSlot}) confirmada.`);
    }

    const effectivePhone = apt.clientPhone || apt.phone || serverClient?.phone || apt.matchedClient?.phone || '';
    const effectiveName = apt.clientName || serverClient?.name || apt.matchedClient?.name || 'Cliente';
    const aptPromo = extractBookingPromoInfo(apt);
    const whatsappUrl =
      res?.serverData?.whatsappUrl ||
      buildAppointmentWhatsAppConfirmationUrl({
        shop: activeShop,
        shopSlug: activeShopSlug,
        clientName: effectiveName,
        phone: effectivePhone,
        serviceName: apt.serviceName || 'Corte',
        date: apt.date || '',
        timeSlot: apt.timeSlot || apt.time || '',
        barberName: apt.barberName || '',
        promoTitle: aptPromo.title,
        notes: apt.notes || '',
      });
    setWaConfirmPrompt({
      clientName: effectiveName,
      phone: effectivePhone,
      date: apt.date || '',
      timeSlot: apt.timeSlot || apt.time || '',
      serviceName: apt.serviceName || 'Corte',
      whatsappUrl,
    });
  };

  // Ajustar duración manual de una cita en agenda (-15m / +15m)
  const handleAdjustAppointmentDuration = async (apt, deltaMinutes) => {
    soundFx.playClick();
    const currentDur = Number(apt.durationMinutes) || 60;
    const nextDur = Math.max(15, Math.min(180, currentDur + deltaMinutes));
    setQrAppointments((prev) =>
      prev.map((a) => (a.id === apt.id ? { ...a, durationMinutes: nextDur } : a))
    );
    await dispatchBarberAction(
      activeShopSlug,
      'update_duration',
      { appointmentId: apt.id, durationMinutes: nextDur },
      shopPin
    );
    showToast(`⏱ Duración de ${apt.clientName} ajustada a ${nextDur} min`);
  };

  // Mover hora, estirar duración o editar cita en la Agenda Visual (estilo Booksy)
  const handleRescheduleAppointment = async (apt, updates) => {
    const nextTime = updates?.timeSlot || apt.timeSlot || apt.time;
    const nextDate = updates?.date || apt.date;
    const nextDur = Math.max(
      15,
      Math.min(240, Number(updates?.durationMinutes) || Number(apt.durationMinutes) || 60)
    );

    const patch = {
      ...updates,
      timeSlot: nextTime,
      time: nextTime,
      date: nextDate,
      durationMinutes: nextDur,
    };

    setQrAppointments((prev) =>
      prev.map((a) => (a.id === apt.id ? { ...a, ...patch } : a))
    );

    await dispatchBarberAction(
      activeShopSlug,
      'reschedule',
      {
        appointmentId: apt.id,
        ...patch,
      },
      shopPin
    );
    showToast(`🕒 ${patch.clientName || apt.clientName} → ${nextTime} (${nextDur} min)`);
  };

  // Crear cita manual o bloqueo de descanso tocando una hora libre en la Agenda Visual
  const handleAddManualAppointment = async (newAptData) => {
    const now = Date.now();
    const defaultBarber = activeShop?.barbers?.[0];
    const created = {
      id: `apt-man-${now}-${Math.random().toString(36).slice(2, 5)}`,
      shopSlug: activeShopSlug,
      type: 'appointment',
      barberId: newAptData.barberId || defaultBarber?.id || 'any',
      barberName: newAptData.barberName || defaultBarber?.name || 'Barbero',
      ...newAptData,
      time: newAptData.timeSlot,
      createdAt: now,
    };

    setQrAppointments((prev) => [created, ...prev]);
    await dispatchBarberAction(
      activeShopSlug,
      'add_appointment',
      created,
      shopPin
    );
    showToast(
      created.isBlock
        ? `🔒 Hora ${created.timeSlot} bloqueada (${created.durationMinutes}m)`
        : `✓ Cita de ${created.clientName} añadida a las ${created.timeSlot}`
    );

    if (!created.isBlock) {
      const matched =
        (created.matchedClientId && clients.find((c) => String(c.id) === String(created.matchedClientId))) ||
        clients.find((c) => String(c.name || '').toLowerCase().trim() === String(created.clientName || '').toLowerCase().trim());
      const effectivePhone = created.clientPhone || created.phone || matched?.phone || '';
      setWaConfirmPrompt({
        clientName: created.clientName,
        phone: effectivePhone,
        date: created.date || '',
        timeSlot: created.timeSlot || created.time || '',
        serviceName: created.serviceName || 'Corte',
        whatsappUrl: buildAppointmentWhatsAppConfirmationUrl({
          shop: activeShop,
          shopSlug: activeShopSlug,
          clientName: created.clientName,
          phone: effectivePhone,
          serviceName: created.serviceName || 'Corte',
          date: created.date || '',
          timeSlot: created.timeSlot || created.time || '',
          barberName: created.barberName || '',
        }),
      });
    }
  };

  // Eliminar cita o bloqueo de descanso de la agenda en 1 toque
  const handleDeleteAppointment = async (apt) => {
    if (!apt?.id) return;
    soundFx.playClick();
    setQrAppointments((prev) => prev.filter((a) => String(a.id) !== String(apt.id)));
    await dispatchBarberAction(
      activeShopSlug,
      'delete_appointment',
      { appointmentId: apt.id },
      shopPin
    );
    showToast(
      apt.isBlock
        ? `🗑️ Bloqueo de las ${apt.timeSlot || apt.time} eliminado`
        : `🗑️ Cita de ${apt.clientName} eliminada de la agenda`
    );
  };

  // Enviar invitación bonita de Reseña Google por WhatsApp (dinámica para cualquier barbería)
  const handleSendGoogleReviewWhatsApp = (entry) => {
    soundFx.playClick();
    const shopTitle = activeShop?.name || 'Nuestra Barbería';
    const barberHandle =
      activeShop?.subtitle || activeShop?.barbers?.[0]?.name || shopTitle;
    const dynamicSearchQuery = `${shopTitle} ${activeShop?.address || ''}`.trim();
    const reviewLink =
      activeShop?.googleReviewUrl ||
      `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(dynamicSearchQuery)}`;
    const firstName = String(entry.clientName || 'crack').split(' ')[0];
    const portalUrl = buildCustomerPortalUrl('', activeShopSlug);
    const msg = `¡Muchas gracias por tu visita hoy a *${shopTitle}*, ${firstName}! 💈✂️\nHa sido un placer atenderte con *${barberHandle}*.\nSi te ha gustado cómo quedó el corte, nos ayudarías muchísimo dejándonos una reseña de 5 estrellas en Google aquí 👇\n${reviewLink}\n\nPara tu próximo repaso, reserva directo en 10 seg aquí 👉 ${portalUrl}\n¡Nos vemos pronto! 🌟`;

    if (typeof window !== 'undefined') {
      window.open(
        buildWhatsAppUrl(entry.phone, msg),
        '_blank',
        'noopener,noreferrer'
      );
    }

    setReviewQueue((prev) => {
      const next = prev.map((r) => (r.id === entry.id ? { ...r, sent: true } : r));
      try {
        localStorage.setItem(
          `kutz_${activeShopSlug}_review_queue_v2`,
          JSON.stringify(next)
        );
      } catch {
        // ignore
      }
      return next;
    });
    showToast(`⭐ Invitación de reseña lista para ${entry.clientName}`);
  };

  // Rechazar / Proponer otra hora por WhatsApp en 1 toque
  const handleRejectAppointment = async (apt) => {
    soundFx.playClick();
    const res = await dispatchBarberAction(
      activeShopSlug,
      'reject',
      { appointmentId: apt.id, reason: 'Cambio de hora por WhatsApp' },
      shopPin
    );
    if (res?.data?.appointments) {
      setQrAppointments(res.data.appointments);
    } else {
      setQrAppointments((prev) =>
        prev.map((a) => (a.id === apt.id ? { ...a, status: 'rejected' } : a))
      );
    }

    const digits = String(apt.clientPhone || '').replace(/\D/g, '');
    const waPhone = digits.length === 9 ? `34${digits}` : digits;
    if (waPhone.length >= 9 && typeof window !== 'undefined') {
      const msg = `¡Hola ${apt.clientName}! Te escribimos de ${
        activeShop?.name || 'KUTZ Barber'
      }. A las ${
        apt.timeSlot
      } tenemos el sillón a tope, ¿te viene bien media hora después? 💈`;
      window.open(
        `https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`,
        '_blank',
        'noopener,noreferrer'
      );
    }
    showToast(`Hueco de las ${apt.timeSlot} liberado.`);
  };

  // Sentar cita QR confirmada directamente en un sillón libre
  const handleSeatAppointmentInChair = async (apt) => {
    soundFx.playClick();
    soundFx.triggerHaptic(15);

    const preferredChair =
      chairs.find(
        (c) =>
          c.status === 'WALKIN' &&
          c.barber.toLowerCase() === String(apt.barberName || '').toLowerCase()
      ) || chairs.find((c) => c.status === 'WALKIN');

    if (!preferredChair) {
      showToast('Termina primero un sillón libre para sentar al cliente.');
      return;
    }

    setChairs((prev) =>
      prev.map((ch) =>
        ch.id === preferredChair.id
          ? {
              ...ch,
              status: String(apt.serviceName || '')
                .toLowerCase()
                .includes('barba')
                ? 'BEARD'
                : 'CUTTING',
              clientId: apt.matchedClient?.id || null,
              clientName: apt.clientName,
              service: apt.serviceName || 'Skin Fade',
              price: apt.price ?? null,
              appointmentId: apt.id,
            }
          : ch
      )
    );

    const res = await dispatchBarberAction(
      activeShopSlug,
      'seat',
      { appointmentId: apt.id, chairId: preferredChair.id },
      shopPin
    );
    if (res?.data?.appointments) {
      setQrAppointments(res.data.appointments);
    } else {
      setQrAppointments((prev) =>
        prev.map((a) => (a.id === apt.id ? { ...a, status: 'seated' } : a))
      );
    }

    showToast(`🪑 ¡${apt.clientName} sentado en ${preferredChair.id}!`);
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-500 pb-8">
      <input
        type="file"
        accept=".json"
        ref={backupInputRef}
        className="hidden"
        onChange={handleImportBackup}
      />

      {/* Aviso flotante limpio */}
      {notice && (
        <div className="fixed top-16 right-4 sm:right-6 z-50 bg-[#141820] text-white px-4 py-3 rounded-xl shadow-2xl border border-[#10B981] flex items-center space-x-2.5 animate-in slide-in-from-top-4">
          <CheckCircle2 size={17} className="text-[#10B981] shrink-0" />
          <span className="text-xs font-bold">{notice}</span>
        </div>
      )}

      {/* CABECERA DIRECTA & LIMPIA */}
      <header className="luxury-card p-5 border-l-4 border-l-[#10B981] flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center space-x-2.5 flex-wrap gap-y-1">
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#10B981] opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#10B981]"></span>
            </span>
            <h1 className="text-2xl sm:text-3xl font-serif font-bold text-white tracking-tight">
              Salón Hoy
            </h1>
          </div>

          <div className="flex items-center flex-wrap gap-2 text-xs tabular-nums">
            <span className="px-2.5 py-1 rounded-lg bg-[#1B202B] border border-[#262C3A] text-[#34D399] font-semibold">
              ✂️ {busyChairsCount}/{chairs.length} Sillones ocupados
            </span>
            <span
              className={`px-2.5 py-1 rounded-lg border font-semibold ${
                walkInQueue.length > 0
                  ? 'bg-[#3B82F6]/20 border-[#3B82F6]/50 text-[#93C5FD]'
                  : 'bg-[#1B202B] border-[#262C3A] text-[#9CA3AF]'
              }`}
            >
              ⏳ {walkInQueue.length} Esperando
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-[#1B202B] border border-[#262C3A] text-[#E5E7EB] font-semibold">
              ✅ {cashierSummary.salesCount} Cortes ({cashierPeriod === 'today' ? 'hoy' : cashierPeriod === 'week' ? '7d' : 'mes'})
            </span>
            <button
              type="button"
              data-testid="toggle-cashbox-btn"
              onClick={() => {
                soundFx.playClick();
                setIsCashierOpen((v) => !v);
              }}
              className="px-2.5 py-1 rounded-lg bg-[#10B981]/20 hover:bg-[#10B981] border border-[#10B981]/50 text-[#34D399] hover:text-[#07090C] font-bold transition-all cursor-pointer flex items-center gap-1"
              title="Abrir Caja y Reparto de Comisiones (requiere PIN de Dueño)"
            >
              {isCashierUnlocked ? <Wallet size={13} /> : <Lock size={13} />}
              <span>
                {isCashierUnlocked
                  ? `Caja ${cashierPeriod === 'today' ? 'Hoy' : cashierPeriod === 'week' ? 'Semana' : 'Mes'}: ${cashierSummary.grandTotal}€`
                  : `Caja ${cashierPeriod === 'today' ? 'Hoy' : cashierPeriod === 'week' ? 'Semana' : 'Mes'}`}
              </span>
            </button>
          </div>
        </div>

        <div className="flex items-center flex-wrap gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              soundFx.playClick();
              if (openQRPoster) openQRPoster();
              else navigate(`/r/${activeShopSlug}`);
            }}
            className="px-3.5 py-2.5 rounded-xl bg-[#10B981]/15 hover:bg-[#10B981]/25 border border-[#10B981]/60 text-[#34D399] text-xs font-bold flex items-center space-x-2 cursor-pointer transition-all"
            title="Ver cartel QR para que los clientes reserven con su móvil"
          >
            <QrCode size={16} />
            <span>Mi Cartel QR</span>
          </button>

          <button
            type="button"
            onClick={() => {
              soundFx.playClick();
              setIsAddingWalkIn((v) => !v);
            }}
            className="btn-author cursor-pointer"
          >
            <UserPlus size={16} />
            <span>+ Apuntar a la Cola</span>
          </button>

          <button
            type="button"
            onClick={() => {
              soundFx.playClick();
              if (openKiosk) openKiosk();
            }}
            className="btn-author-secondary cursor-pointer"
            title="Poner cola en grande para la TV del local"
          >
            <Tv size={16} />
            <span>Pantalla TV</span>
          </button>
        </div>
      </header>

      {/* AVISOS EN DIRECTO PARA EL DUEÑO (Cancelaciones + Nuevas Reservas/Ofertas QR) */}
      {(clientCancelledAlerts.length > 0 || pendingLiveAlerts.length > 0) && (
        <section
          data-testid="owner-live-alerts"
          aria-label="Avisos de agenda en directo"
          className="space-y-2.5"
        >
          {clientCancelledAlerts.map((apt) => {
            const promoInfo = extractBookingPromoInfo(apt);
            const digits = String(apt.clientPhone || apt.phone || '').replace(/\D/g, '');
            const waPhone = digits.length === 9 ? `34${digits}` : digits;
            const waHref =
              waPhone.length >= 9
                ? buildWhatsAppUrl(
                    apt.clientPhone || apt.phone,
                    `¡Hola ${apt.clientName || 'crack'}! Hemos recibido tu cancelación de la cita del ${apt.date || ''} a las ${apt.timeSlot || apt.time || ''} en ${activeShop?.name || 'la barbería'}. Cuando quieras reagendar otra hora, avísanos por aquí 💈`
                  )
                : null;
            return (
              <div
                key={`cancel-${apt.id}`}
                data-testid={`cancelled-alert-${apt.id}`}
                className="p-3.5 rounded-2xl bg-[#EF4444]/12 border border-[#EF4444]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-xs font-black text-[#FCA5A5] uppercase tracking-wider flex items-center gap-1.5 flex-wrap">
                    <span>🔴 Hueco liberado: {apt.clientName} canceló ({apt.date || 'Hoy'} · {apt.timeSlot || apt.time})</span>
                    {promoInfo.hasPromo && (
                      <span className="px-2 py-0.5 rounded-full bg-[#F59E0B]/20 border border-[#F59E0B]/50 text-[#FCD34D] text-[10px]">
                        🏷️ {promoInfo.title}
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-[#E5E7EB] mt-0.5 truncate">
                    {apt.serviceName || 'Cita'} {apt.barberName ? `· Con ${apt.barberName}` : ''} · El hueco ha vuelto a quedar disponible online.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {waHref && (
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => soundFx.playClick()}
                      className="px-3 py-2 rounded-xl bg-[#141820] hover:bg-[#1B202B] border border-[#10B981]/50 text-[#34D399] text-xs font-bold flex items-center gap-1"
                    >
                      <MessageSquare size={13} />
                      <span>WhatsApp</span>
                    </a>
                  )}
                  <button
                    type="button"
                    data-testid={`ack-cancel-btn-${apt.id}`}
                    onClick={() => handleAckCancelAlert(apt)}
                    className="px-3.5 py-2 rounded-xl bg-[#EF4444] hover:bg-[#DC2626] text-white text-xs font-black uppercase cursor-pointer"
                  >
                    ✓ Enterado
                  </button>
                </div>
              </div>
            );
          })}

          {pendingLiveAlerts.slice(0, 3).map((apt) => {
            const promoInfo = extractBookingPromoInfo(apt);
            return (
              <div
                key={`pending-${apt.id}`}
                data-testid={`pending-alert-${apt.id}`}
                className="p-3.5 rounded-2xl bg-[#F59E0B]/12 border border-[#F59E0B]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-xs font-black text-[#FCD34D] uppercase tracking-wider flex items-center gap-1.5 flex-wrap">
                    <span>
                      🔔 Nueva reserva QR: {apt.clientName} · {apt.date || 'Hoy'} {apt.timeSlot || apt.time}
                    </span>
                    {promoInfo.hasPromo && (
                      <span className="px-2 py-0.5 rounded-full bg-[#10B981]/20 border border-[#10B981]/60 text-[#34D399] text-[10px] font-black">
                        🏷️ OFERTA DEL TABLÓN: {promoInfo.title}
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-[#E5E7EB] mt-0.5 truncate">
                    {apt.serviceName || 'Servicio'}{apt.notes ? ` · 📝 ${apt.notes}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleApproveAppointment(apt)}
                    className="px-3.5 py-2 rounded-xl bg-[#10B981] hover:bg-[#34D399] text-[#07090C] text-xs font-black uppercase cursor-pointer"
                  >
                    ✓ Aceptar ahora
                  </button>
                  <button
                    type="button"
                    onClick={() => setDismissedPendingIds((prev) => [...prev, apt.id])}
                    aria-label="Ocultar aviso superior"
                    className="p-2 rounded-xl bg-[#141820] border border-[#252A36] text-[#9CA3AF] hover:text-white cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* BANNER 1-TOQUE POST-CORTE: ¿RESERVAR REPASO EN 2–3 SEMANAS? */}
      {followUpPrompt && (
        <div
          data-testid="chair-followup-banner"
          className="luxury-card p-4 border-2 border-[#10B981] bg-[#0F241D]/90 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-in fade-in"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#10B981] text-[#07090C] flex items-center justify-center shrink-0">
              <Calendar size={19} />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-white truncate">
                📅 ¿Reservar repaso a {followUpPrompt.clientName} en 2–3 semanas?
              </p>
              <p className="text-xs text-[#A7F3D0] truncate">
                Visita guardada en su ficha · Asegura su próxima cita en 1 toque
              </p>
            </div>
          </div>

          <div className="flex items-center flex-wrap gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleQuickFollowUpBooking(14)}
              className="px-3 py-2 rounded-xl bg-[#10B981] hover:bg-[#34D399] text-[#07090C] text-xs font-bold cursor-pointer"
            >
              +2 semanas
            </button>
            <button
              type="button"
              onClick={() => handleQuickFollowUpBooking(21)}
              className="px-3 py-2 rounded-xl bg-[#141820] hover:bg-[#1B202B] border border-[#10B981]/50 text-[#34D399] text-xs font-bold cursor-pointer"
            >
              +3 semanas
            </button>
            {String(followUpPrompt.phone || '').replace(/\D/g, '').length >= 9 && (
              <button
                type="button"
                onClick={() => {
                  const firstName = followUpPrompt.clientName.split(' ')[0];
                  const portalUrl = buildCustomerPortalUrl('', activeShopSlug);
                  const msg = `¡Gracias por pasar hoy por ${activeShop?.name || 'la barbería'}, ${firstName}! 💈 Cuando quieras dejar listo tu repaso en 2-3 semanas, reserva aquí en 10 seg 👉 ${portalUrl}`;
                  window.open(buildWhatsAppUrl(followUpPrompt.phone, msg), '_blank', 'noopener,noreferrer');
                  setFollowUpPrompt(null);
                }}
                className="px-3 py-2 rounded-xl bg-[#141820] border border-[#262C3A] text-white text-xs font-semibold cursor-pointer"
              >
                WhatsApp
              </button>
            )}
            <button
              type="button"
              onClick={() => setFollowUpPrompt(null)}
              className="p-2 rounded-xl text-[#9CA3AF] hover:text-white cursor-pointer"
              aria-label="Cerrar aviso"
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* PANEL DE CAJA DIARIA / SEMANAL / MENSUAL Y COMISIONES                 */}
      {/* ===================================================================== */}
      {isCashierOpen && (
        <section className="luxury-card p-5 border-2 border-[#10B981] space-y-4 animate-in fade-in">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#252A36] pb-3">
            <div className="flex items-center space-x-2.5">
              <div className="w-10 h-10 rounded-xl bg-[#10B981] text-[#07090C] flex items-center justify-center font-bold shrink-0">
                <Wallet size={20} />
              </div>
              <div>
                <h2 className="text-base font-serif font-bold text-white">
                  Caja y Comisiones del Equipo
                </h2>
                <p className="text-xs text-[#9CA3AF]">
                  Efectivo, Bizum y reparto por barbero filtrado por fecha
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {isCashierUnlocked && (
                <>
                  {/* Filtro de periodo: Hoy / Semana / Mes */}
                  <div className="inline-flex p-0.5 rounded-lg bg-[#0A0C0F] border border-[#252A36]">
                    {[
                      { id: 'today', label: 'Hoy' },
                      { id: 'week', label: 'Semana' },
                      { id: 'month', label: 'Mes' },
                    ].map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          soundFx.playClick();
                          setCashierPeriod(p.id);
                        }}
                        className={`px-3 py-1 rounded-md text-xs font-bold cursor-pointer transition-all ${
                          cashierPeriod === p.id
                            ? 'bg-[#10B981] text-[#07090C]'
                            : 'text-[#9CA3AF] hover:text-white'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>

                  {[
                    { rate: 50, label: '50%' },
                    { rate: 60, label: '60%' },
                    { rate: 40, label: '40%' },
                  ].map((opt) => (
                    <button
                      key={opt.rate}
                      type="button"
                      onClick={() => {
                        soundFx.playClick();
                        setCommissionRate(opt.rate);
                      }}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold border cursor-pointer transition-all tabular-nums ${
                        commissionRate === opt.rate
                          ? 'bg-[#10B981] text-[#07090C] border-[#34D399]'
                          : 'bg-[#141820] text-[#D1D5DB] border-[#252A36]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}

                  <button
                    type="button"
                    data-testid="lock-cashbox-btn"
                    onClick={handleLockCashbox}
                    className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Lock size={12} />
                    <span>Bloquear Caja</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setIsCashierOpen(false)}
                className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-white cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          <div
            data-testid="verifactu-shield-banner"
            className="px-3.5 py-2.5 rounded-xl bg-[#F59E0B]/12 border border-[#F59E0B]/40 text-[#FDE68A] text-xs font-semibold flex items-center gap-2"
          >
            <AlertTriangle size={14} className="text-[#F59E0B] shrink-0" />
            <span>
              Control interno de servicios y comisiones · No válido como ticket fiscal ni factura (VeriFactu)
            </span>
          </div>

          {!isCashierUnlocked ? (
            <form
              data-testid="cashbox-pin-gate"
              onSubmit={handleCashPinUnlock}
              className="p-5 rounded-2xl bg-[#0A0C0F] border border-[#252A36] max-w-md mx-auto text-center space-y-3"
            >
              <div className="w-11 h-11 rounded-xl bg-[#10B981]/15 border border-[#10B981]/40 text-[#10B981] flex items-center justify-center mx-auto">
                <Lock size={20} />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white">Acceso exclusivo de Dueño</h3>
                <p className="text-xs text-[#9CA3AF] mt-1">
                  Introduce el PIN de caja (4 dígitos) para ver la facturación, comisiones y copias en la nube.
                </p>
              </div>
              <div className="flex items-center justify-center gap-2">
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  data-testid="cashbox-pin-input"
                  value={cashPinInput}
                  onChange={(e) => {
                    setCashPinError('');
                    setCashPinInput(e.target.value.replace(/\D/g, '').slice(0, 4));
                  }}
                  placeholder="••••"
                  aria-label="PIN de Caja"
                  className="w-32 px-3 py-2.5 rounded-xl bg-[#141820] border border-[#252A36] focus:border-[#10B981] focus:outline-none text-center text-lg font-mono tracking-[0.35em] text-white"
                  required
                />
                <button
                  type="submit"
                  data-testid="cashbox-pin-submit"
                  disabled={cashPinChecking || cashPinInput.length !== 4}
                  className="px-4 py-2.5 rounded-xl bg-[#10B981] hover:bg-[#34D399] text-[#07090C] text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {cashPinChecking ? 'Verificando...' : 'Desbloquear'}
                </button>
              </div>
              {cashPinError && (
                <p className="text-xs font-bold text-rose-400">{cashPinError}</p>
              )}
            </form>
          ) : (
            <>
              {/* 4 Indicadores Clave con tabular-nums limpio */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
                <div className="p-3.5 rounded-xl bg-[#0A0C0F] border border-[#252A36]">
                  <span className="text-xs font-semibold text-[#9CA3AF] block">
                    Total ({cashierPeriod === 'today' ? 'Hoy' : cashierPeriod === 'week' ? 'Semana' : 'Mes'})
                  </span>
                  <span className="text-2xl font-bold text-white mt-0.5 block">
                    {cashierSummary.grandTotal}€
                  </span>
                  <span className="text-xs text-[#34D399]">
                    Productos: {cashierSummary.totalProducts}€
                  </span>
                </div>

                <div className="p-3.5 rounded-xl bg-[#0A0C0F] border border-[#252A36]">
                  <span className="text-xs font-semibold text-[#9CA3AF] block">
                    Efectivo / Bizum
                  </span>
                  <span className="text-xl font-bold text-white mt-1 block">
                    {cashierSummary.cashTotal}€ / {cashierSummary.bizumTotal}€
                  </span>
                  <span className="text-xs text-[#9CA3AF]">Arqueo interno</span>
                </div>

                <div className="p-3.5 rounded-xl bg-[#0A0C0F] border border-[#F59E0B]/40">
                  <span className="text-xs font-semibold text-[#FCD34D] block">
                    Comisión Barberos ({commissionRate}%)
                  </span>
                  <span className="text-2xl font-bold text-[#FBBF24] mt-0.5 block">
                    {cashierSummary.totalBarberPayouts}€
                  </span>
                  <span className="text-xs text-[#9CA3AF]">+20% productos</span>
                </div>

                <div className="p-3.5 rounded-xl bg-[#10B981]/15 border border-[#10B981]/60">
                  <span className="text-xs font-bold text-[#34D399] block">
                    Neto Local
                  </span>
                  <span className="text-2xl font-bold text-[#34D399] mt-0.5 block">
                    {cashierSummary.totalShopNet}€
                  </span>
                  <span className="text-xs text-white font-medium">
                    {cashierSummary.salesCount} servicios
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 tabular-nums">
                {cashierSummary.barberRows.map((row) => (
                  <div
                    key={row.name}
                    className="p-3.5 rounded-xl bg-[#141820] border border-[#252A36] flex items-center justify-between"
                  >
                    <div>
                      <span className="text-sm font-serif font-bold text-white block">
                        ✂️ {row.name} ({row.cuts})
                      </span>
                      <span className="text-xs text-[#9CA3AF]">
                        Generado: <strong className="text-white">{row.totalGenerated}€</strong>
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-xs font-semibold text-[#FCD34D] block">Comisión</span>
                      <span className="text-base font-bold text-[#34D399]">{row.barberPayout}€</span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  data-testid="cloud-backups-btn"
                  onClick={handleToggleBackupsPanel}
                  className="px-3.5 py-2 rounded-xl bg-[#141820] hover:bg-[#1B202B] border border-[#252A36] text-xs font-bold text-[#D1D5DB] hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <History size={14} className="text-[#10B981]" />
                  <span>Copias en la nube (14 días)</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    soundFx.playClick();
                    const lines = cashierSummary.barberRows
                      .map(
                        (r) =>
                          `• ${r.name}: ${r.cuts} cortes (${r.totalGenerated}€) -> Comisión: ${r.barberPayout}€`
                      )
                      .join('\n');
                    const periodLabel = cashierPeriod === 'today' ? 'HOY' : cashierPeriod === 'week' ? 'SEMANA' : 'MES';
                    const msg = `📊 *CAJA ${periodLabel} · ${activeShop?.name || 'KUTZ BARBER'}*\n💰 *Total:* ${cashierSummary.grandTotal}€ (💵 Efectivo: ${cashierSummary.cashTotal}€ | 📱 Bizum/Tarjeta: ${cashierSummary.bizumTotal}€)\n\n*Liquidación Barberos (${commissionRate}%):*\n${lines}\n\n✅ *Neto Barbería:* ${cashierSummary.totalShopNet}€`;
                    const phone = String(activeShop?.phone || '').replace(/\D/g, '');
                    const wa = phone.length === 9 ? `34${phone}` : phone;
                    window.open(
                      `https://wa.me/${wa}?text=${encodeURIComponent(msg)}`,
                      '_blank',
                      'noopener,noreferrer'
                    );
                  }}
                  className="btn-author text-xs py-2.5 px-4 cursor-pointer"
                >
                  <MessageSquare size={15} />
                  <span>Enviar cierre por WhatsApp</span>
                </button>
              </div>

              {showBackupsPanel && (
                <div
                  data-testid="cloud-backups-panel"
                  className="p-4 rounded-xl bg-[#0A0C0F] border border-[#252A36] space-y-2.5"
                >
                  <p className="text-xs font-bold text-[#34D399]">
                    Instantáneas automáticas en la nube (retención 14 días)
                  </p>
                  {backupNotice && <p className="text-xs text-[#FDE68A] font-semibold">{backupNotice}</p>}
                  {backupsLoading ? (
                    <p className="text-xs text-[#9CA3AF]">Cargando copias...</p>
                  ) : cloudBackups.length === 0 ? (
                    <p className="text-xs text-[#9CA3AF]">
                      Se creará automáticamente una copia diaria tras el primer movimiento de hoy.
                    </p>
                  ) : (
                    <div className="space-y-1.5 max-h-48 overflow-y-auto">
                      {cloudBackups.map((bk) => (
                        <div
                          key={bk.date}
                          className="px-3 py-2 rounded-lg bg-[#141820] border border-[#252A36] flex items-center justify-between gap-2 text-xs"
                        >
                          <div>
                            <span className="font-mono font-bold text-white">{bk.date}</span>
                            <span className="text-[#9CA3AF] ml-2">
                              {bk.counts?.clients ?? 0} clientes · {bk.counts?.appointments ?? 0} citas · {bk.counts?.sales ?? 0} cobros
                            </span>
                          </div>
                          {confirmRestoreDate === bk.date ? (
                            <button
                              type="button"
                              onClick={() => handleRestoreBackup(bk.date)}
                              className="px-2.5 py-1 rounded-lg bg-[#10B981] text-[#07090C] font-bold cursor-pointer"
                            >
                              Confirmar
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmRestoreDate(bk.date)}
                              className="px-2.5 py-1 rounded-lg bg-[#1B202B] text-[#D1D5DB] hover:text-white inline-flex items-center gap-1 cursor-pointer"
                            >
                              <RotateCcw size={12} /> Restaurar
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      )}
      <section className="luxury-card p-5 border border-[#10B981]/40 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#252A36] pb-3">
          <div className="flex items-center space-x-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#10B981]/15 border border-[#10B981]/40 text-[#10B981] flex items-center justify-center shrink-0">
              <Calendar size={18} />
            </div>
            <div>
              <h2 className="text-sm font-serif font-black uppercase tracking-wider text-white flex items-center gap-2">
                <span>Reservas por QR y Citas de Hoy</span>
                <span className="px-2 py-0.5 rounded-full bg-[#10B981] text-[#07090C] text-[10px] font-black">
                  {enrichedAppointments.length}
                </span>
              </h2>
              <p className="text-[11px] text-[#9CA3AF]">
                Cuando el cliente reserva con el QR, aquí te sale su hora y su receta de peines conectada automáticamente.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Switcher Agenda Visual Táctil (Booksy) vs Tarjetas */}
            <div className="inline-flex p-0.5 rounded-lg bg-[#0A0C0F] border border-[#252A36]">
              <button
                type="button"
                onClick={() => {
                  soundFx.playClick();
                  setAgendaViewMode('timeline');
                }}
                className={`px-2.5 py-1 rounded-md text-[11px] font-black transition-all cursor-pointer ${
                  agendaViewMode === 'timeline'
                    ? 'bg-[#10B981] text-[#07090C]'
                    : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                📅 Agenda Táctil
              </button>
              <button
                type="button"
                onClick={() => {
                  soundFx.playClick();
                  setAgendaViewMode('cards');
                }}
                className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                  agendaViewMode === 'cards'
                    ? 'bg-[#10B981] text-[#07090C]'
                    : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                📋 Tarjetas
              </button>
            </div>

            <button
              type="button"
              data-testid="open-schedule-services-btn"
              onClick={() => {
                soundFx.playClick();
                setIsServiceDurationsOpen(false);
                setIsScheduleEditorOpen(true);
              }}
              className="px-3 py-2 min-h-[40px] rounded-xl bg-[#10B981]/15 hover:bg-[#10B981]/25 border border-[#10B981]/50 text-xs font-bold text-[#34D399] flex items-center gap-1.5 cursor-pointer transition-all"
            >
              <SlidersHorizontal size={14} />
              <span>Horarios y Tarifas</span>
            </button>
            {forceSyncNow && (
              <button
                type="button"
                onClick={() => {
                  soundFx.playClick();
                  forceSyncNow();
                  showToast('🔄 Sincronizando reservas QR en vivo...');
                }}
                className="px-3 py-2 min-h-[40px] rounded-xl bg-[#141820] hover:bg-[#1B202B] border border-[#252A36] text-xs font-bold text-[#D1D5DB] cursor-pointer"
              >
                🔄 Actualizar
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                soundFx.playClick();
                navigate(`/r/${activeShopSlug}`);
              }}
              className="text-xs font-bold text-[#34D399] hover:text-white flex items-center gap-1 self-start sm:self-auto cursor-pointer"
            >
              <span>Web de reservas</span>
              <ArrowRight size={13} />
            </button>
          </div>
        </div>

        <ScheduleAndServicesModal
          isOpen={isScheduleEditorOpen || isServiceDurationsOpen}
          shop={activeShop}
          initialTab={isServiceDurationsOpen ? 'services' : 'schedule'}
          onClose={() => {
            setIsScheduleEditorOpen(false);
            setIsServiceDurationsOpen(false);
          }}
          onSave={handleSaveShopScheduleAndServices}
          onUpdateOwnerPin={handleUpdateOwnerPin}
        />

        {needsPinSync && (
          <div className="p-3.5 rounded-xl bg-[#F59E0B]/15 border border-[#F59E0B]/50 text-xs text-[#FCD34D] font-bold">
            🔒 Introduce el PIN de 4 dígitos de {activeShop?.name || activeShopSlug} para descargar sus reservas QR en vivo.
          </div>
        )}

        {waConfirmPrompt && (
          <div
            data-testid="whatsapp-confirm-banner"
            className="p-3.5 rounded-2xl bg-[#10B981]/15 border-2 border-[#10B981]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-[0_6px_25px_rgba(16,185,129,0.2)]"
          >
            <div className="min-w-0">
              <p className="text-xs font-black uppercase tracking-wider text-[#34D399] flex items-center gap-1.5">
                <MessageSquare size={14} />
                <span>Confirmación por WhatsApp lista</span>
              </p>
              <p className="text-sm font-bold text-white truncate mt-0.5">
                {waConfirmPrompt.clientName} · {waConfirmPrompt.date || 'Hoy'} {waConfirmPrompt.timeSlot}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <a
                href={waConfirmPrompt.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="send-whatsapp-confirm-link"
                onClick={() => soundFx.playClick()}
                className="px-4 py-2.5 min-h-[42px] rounded-xl bg-[#10B981] hover:bg-[#34D399] text-[#07090C] text-xs font-black uppercase flex items-center gap-1.5 shadow-md"
              >
                <MessageSquare size={14} />
                <span>Enviar WhatsApp al Cliente</span>
              </a>
              <button
                type="button"
                onClick={() => setWaConfirmPrompt(null)}
                aria-label="Cerrar aviso WhatsApp"
                className="p-2 min-h-[42px] min-w-[42px] rounded-xl bg-[#141820] border border-[#252A36] text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>
          </div>
        )}

        {agendaViewMode === 'timeline' ? (
          <VisualAgendaTimeline
            appointments={enrichedAppointments}
            services={activeShop?.services || []}
            clients={clients}
            barberId={activeShop?.barbers?.find((b) => b.available !== false)?.id || activeShop?.barbers?.[0]?.id || 'joseh'}
            barberName={activeShop?.barbers?.find((b) => b.available !== false)?.name || activeShop?.barbers?.[0]?.name || 'José'}
            schedule={activeShop?.schedule || {}}
            shop={activeShop}
            shopSlug={activeShopSlug}
            quickCreateTrigger={quickCreateAptTick}
            onReschedule={handleRescheduleAppointment}
            onApprove={handleApproveAppointment}
            onSeat={handleSeatAppointmentInChair}
            onOpenClient={(clientId) => navigate(`/clients/${clientId}`)}
            onAddManual={handleAddManualAppointment}
            onDelete={handleDeleteAppointment}
            onOpenScheduleEditor={() => setIsScheduleEditorOpen((v) => !v)}
          />
        ) : enrichedAppointments.length === 0 ? (
          <div className="py-4 text-center text-xs text-[#9CA3AF]">
            No hay solicitudes pendientes del QR ahora mismo. Enseña tu{' '}
            <button
              type="button"
              onClick={() => openQRPoster && openQRPoster()}
              className="text-[#34D399] font-bold underline cursor-pointer"
            >
              Cartel QR
            </button>{' '}
            para recibir citas en directo.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {enrichedAppointments.map((apt) => {
              const isPending = apt.status === 'pending' || apt.status === 'expired';
              const matched = apt.matchedClient;
              const promoInfo = extractBookingPromoInfo(apt);

              return (
                <div
                  key={apt.id}
                  className={`p-4 rounded-2xl border flex flex-col justify-between gap-3 transition-all ${
                    isPending
                      ? 'bg-[#141820]/95 border-[#F59E0B]/60 shadow-[0_4px_20px_rgba(245,158,11,0.1)]'
                      : 'bg-[#101318]/95 border-[#10B981]/60'
                  }`}
                >
                  <div className="space-y-2.5">
                    {/* Cabecera de la cita: Hora + Estado + Barbero */}
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <span className="px-2.5 py-1 rounded-lg bg-[#0A0C0F] border border-[#252A36] font-mono text-xs font-black text-[#34D399]">
                          🕒 {apt.timeSlot || apt.time} · {apt.durationMinutes || 60}m
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleAdjustAppointmentDuration(apt, -15)}
                            className="px-1.5 py-0.5 rounded bg-[#1B202B] hover:bg-[#252A36] border border-[#262C3A] text-[10px] font-bold text-[#D1D5DB] cursor-pointer"
                            title="Recortar 15 min a esta cita"
                          >
                            -15m
                          </button>
                          <button
                            type="button"
                            onClick={() => handleAdjustAppointmentDuration(apt, 15)}
                            className="px-1.5 py-0.5 rounded bg-[#1B202B] hover:bg-[#10B981]/30 border border-[#262C3A] text-[10px] font-bold text-[#34D399] cursor-pointer"
                            title="Alargar 15 min a esta cita"
                          >
                            +15m
                          </button>
                        </div>
                        <span className="text-xs font-bold text-[#D1D5DB]">
                          Con{' '}
                          <strong className="text-white uppercase">
                            {apt.barberName || apt.barberId || 'Cualquiera'}
                          </strong>
                        </span>
                      </div>

                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                          isPending
                            ? 'bg-[#F59E0B]/20 text-[#FCD34D] border border-[#F59E0B]/50'
                            : 'bg-[#10B981]/20 text-[#34D399] border border-[#10B981]/50'
                        }`}
                      >
                        {isPending ? '⏳ Pendiente aprobar' : '✓ Confirmada'}
                      </span>
                    </div>

                    {/* Datos del cliente + Insignia de emparejamiento 3D */}
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-base font-serif font-black text-white uppercase leading-tight">
                          {apt.clientName}
                        </h3>
                        <p className="text-xs text-[#34D399] font-semibold mt-0.5">
                          ✂️ {apt.serviceName || 'Skin Fade'}{' '}
                          {apt.price ? `(${apt.price}€)` : ''}
                        </p>
                        {promoInfo.hasPromo && (
                          <span className="inline-flex items-center gap-1 mt-1.5 px-2.5 py-0.5 rounded-full bg-[#F59E0B]/15 border border-[#F59E0B]/50 text-[#FCD34D] text-[10px] font-black uppercase">
                            🏷️ OFERTA DEL TABLÓN: {promoInfo.title}
                          </span>
                        )}
                        {apt.notes && (
                          <p className="text-[11px] text-[#9CA3AF] mt-1">📝 {apt.notes}</p>
                        )}
                      </div>

                      {matched ? (
                        <button
                          type="button"
                          onClick={() => {
                            soundFx.playClick();
                            navigate(`/clients/${matched.id}`);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-[#10B981]/15 hover:bg-[#10B981] text-[#34D399] hover:text-[#07090C] border border-[#10B981]/40 text-[10px] font-black uppercase transition-all cursor-pointer shrink-0"
                        >
                          ★ Ficha 3D Conectada →
                        </button>
                      ) : (
                        <span className="px-2.5 py-1 rounded-lg bg-[#3B82F6]/15 border border-[#3B82F6]/40 text-[#93C5FD] text-[10px] font-bold uppercase shrink-0">
                          ✨ Cliente Nuevo (QR)
                        </span>
                      )}
                    </div>

                    {/* CAJA DE RECETA AUTOMÁTICA (Conectada con Tarjeta 3D) */}
                    {matched ? (
                      <div className="p-3 rounded-xl bg-[#0A0C0F] border border-[#252A36] space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-[#9CA3AF]">
                            Receta exacta de sus peines:
                          </span>
                          {apt.activeBono && (
                            <span className="text-xs font-bold text-[#34D399] tabular-nums">
                              🎟️ Bono VIP ({apt.activeBono.usedSessions}/
                              {apt.activeBono.totalSessions})
                            </span>
                          )}
                        </div>

                        {apt.recipePills.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {apt.recipePills.map((step, idx) => (
                              <span
                                key={idx}
                                className="px-2 py-0.5 rounded-md bg-[#141820] border border-[#10B981]/40 text-xs font-mono font-bold text-white"
                              >
                                {step}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs text-[#D1D5DB]">
                            {apt.latestFormula || 'Fórmula habitual en su ficha'}
                          </p>
                        )}

                        {matched.notes && (
                          <p className="text-xs text-[#FCD34D] flex items-center gap-1 pt-0.5">
                            <AlertTriangle size={12} className="shrink-0" />
                            <span className="truncate">{matched.notes}</span>
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="p-3 rounded-xl bg-[#0A0C0F] border border-[#252A36] text-xs text-[#D1D5DB]">
                        <span className="text-[#9CA3AF] font-semibold">
                          Preferencia pedida en el QR:{' '}
                        </span>
                        <strong className="text-[#34D399]">
                          {apt.indicativeStyle || 'Corte habitual'}
                        </strong>
                        <span className="block text-xs text-[#9CA3AF] mt-1">
                          Al aceptar, se creará su ficha automáticamente para guardar su corte hoy.
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Botones de Acción en 1 Toque */}
                  <div className="pt-2 border-t border-[#252A36] flex items-center gap-2">
                    {isPending ? (
                      <>
                        <button
                          type="button"
                          onClick={() => handleApproveAppointment(apt)}
                          className="flex-1 py-2.5 px-3 rounded-xl bg-[#10B981] hover:bg-[#34D399] text-[#07090C] text-xs font-black uppercase flex items-center justify-center gap-1.5 shadow-md cursor-pointer transition-all"
                        >
                          <CheckCircle2 size={15} />
                          <span>✓ Aceptar Cita</span>
                        </button>

                        <a
                          href={buildAppointmentWhatsAppConfirmationUrl({
                            shop: activeShop,
                            shopSlug: activeShopSlug,
                            clientName: apt.clientName || matched?.name || 'Cliente',
                            phone: apt.clientPhone || apt.phone || matched?.phone || '',
                            serviceName: apt.serviceName || 'Corte',
                            date: apt.date || '',
                            timeSlot: apt.timeSlot || apt.time || '',
                            barberName: apt.barberName || '',
                            promoTitle: promoInfo.title,
                            notes: apt.notes || '',
                          })}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => soundFx.playClick()}
                          className="py-2.5 px-3 rounded-xl bg-[#141820] hover:bg-[#1B202B] border border-[#10B981]/50 text-[#34D399] text-xs font-bold flex items-center justify-center gap-1"
                          title="Enviar confirmación de cita por WhatsApp"
                        >
                          <MessageSquare size={14} />
                          <span>WhatsApp</span>
                        </a>

                        <button
                          type="button"
                          onClick={() => handleRejectAppointment(apt)}
                          className="py-2.5 px-3 rounded-xl bg-[#1B202B] hover:bg-[#EF4444]/20 border border-[#262C3A] hover:border-[#EF4444]/50 text-[#D1D5DB] hover:text-[#FCA5A5] text-xs font-bold flex items-center justify-center gap-1 cursor-pointer transition-all"
                          title="Liberar hueco y proponer otra hora por WhatsApp"
                        >
                          <X size={14} />
                          <span>Cambiar Hora</span>
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => handleSeatAppointmentInChair(apt)}
                          className="flex-1 py-2.5 px-3 rounded-xl bg-[#3B82F6] hover:bg-[#60A5FA] text-[#07090C] text-xs font-black uppercase flex items-center justify-center gap-1.5 shadow-md cursor-pointer transition-all"
                        >
                          <UserCheck size={15} />
                          <span>Pasar al Sillón</span>
                        </button>

                        <a
                          href={buildAppointmentWhatsAppConfirmationUrl({
                            shop: activeShop,
                            shopSlug: activeShopSlug,
                            clientName: apt.clientName || matched?.name || 'Cliente',
                            phone: apt.clientPhone || apt.phone || matched?.phone || '',
                            serviceName: apt.serviceName || 'Corte',
                            date: apt.date || '',
                            timeSlot: apt.timeSlot || apt.time || '',
                            barberName: apt.barberName || '',
                            promoTitle: promoInfo.title,
                            notes: apt.notes || '',
                          })}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => soundFx.playClick()}
                          className="py-2.5 px-3 rounded-xl bg-[#141820] hover:bg-[#1B202B] border border-[#10B981]/50 text-[#34D399] text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
                          title="Enviar confirmación de cita por WhatsApp"
                        >
                          <MessageSquare size={14} />
                          <span>WhatsApp</span>
                        </a>

                        <button
                          type="button"
                          onClick={() => handleDeleteAppointment(apt)}
                          className="p-2.5 rounded-xl bg-[#141820] hover:bg-[#EF4444]/20 border border-[#262C3A] hover:border-[#EF4444]/50 text-[#9CA3AF] hover:text-[#FCA5A5] text-xs font-bold flex items-center justify-center cursor-pointer"
                          title="Eliminar cita de la agenda"
                        >
                          <Trash2 size={14} />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>



      {/* ===================================================================== */}
      {/* MENSAJE AUTOMÁTICO DE RESEÑAS GOOGLE (30 MIN DESPUÉS DEL SERVICIO)     */}
      {/* ===================================================================== */}
      {reviewQueue.length > 0 && (
        <section className="luxury-card p-4 border border-[#F59E0B]/40 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <Star size={16} className="text-[#F59E0B] fill-[#F59E0B]" />
              <h2 className="text-xs sm:text-sm font-serif font-black uppercase tracking-wider text-white">
                Reseñas Google Automáticas (30 min post-corte)
              </h2>
            </div>
            <span className="text-[11px] text-[#9CA3AF]">
              Envía en 1 toque el enlace 5⭐ tras atenderles
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {reviewQueue.slice(0, 3).map((entry) => {
              const isReady = Date.now() >= (entry.sendAfter || 0);
              const minsLeft = Math.max(
                1,
                Math.ceil(((entry.sendAfter || 0) - Date.now()) / 60000)
              );
              return (
                <div
                  key={entry.id}
                  className="p-3 rounded-xl bg-[#0A0C0F]/90 border border-[#252A36] flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-white truncate">
                      {entry.clientName}
                    </p>
                    <p className="text-[10px] text-[#9CA3AF] truncate">
                      {entry.service}
                    </p>
                    <span
                      className={`text-[10px] font-bold block mt-0.5 ${
                        entry.sent
                          ? 'text-[#34D399]'
                          : isReady
                          ? 'text-[#FCD34D]'
                          : 'text-[#93C5FD]'
                      }`}
                    >
                      {entry.sent
                        ? '✓ Reseña enviada'
                        : isReady
                        ? '🟢 Listo (+30m cumplidos)'
                        : `⏳ Aviso en ${minsLeft} min`}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleSendGoogleReviewWhatsApp(entry)}
                    className={`px-2.5 py-2 rounded-lg text-[11px] font-black shrink-0 cursor-pointer transition-all ${
                      entry.sent
                        ? 'bg-[#141820] border border-[#262C3A] text-[#9CA3AF]'
                        : 'bg-[#F59E0B] hover:bg-[#FBBF24] text-[#07090C]'
                    }`}
                  >
                    ⭐ Pedir 5★
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* FORMULARIO RÁPIDO PARA APUNTAR A ALGUIEN EN 3 SEGUNDOS */}
      {isAddingWalkIn && (
        <form
          onSubmit={handleAddWalkInSubmit}
          className="luxury-card p-5 border border-[#10B981]/60 space-y-4 animate-in fade-in"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-base font-serif font-bold text-white uppercase">
              Apuntar cliente sin cita
            </h3>
            <button
              type="button"
              onClick={() => setIsAddingWalkIn(false)}
              className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-white cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              autoFocus
              placeholder="Nombre del cliente (ej. Marcos)..."
              value={walkInForm.name}
              onChange={(e) =>
                setWalkInForm({ ...walkInForm, name: e.target.value })
              }
              className="w-full px-3.5 py-2.5 bg-[#0A0C0F] border border-[#262C3A] rounded-xl text-sm text-white placeholder-[#6B7280] focus:outline-none focus:border-[#10B981]"
            />
            <input
              type="tel"
              placeholder="Móvil WhatsApp (opcional)..."
              value={walkInForm.phone}
              onChange={(e) =>
                setWalkInForm({ ...walkInForm, phone: e.target.value })
              }
              className="w-full px-3.5 py-2.5 bg-[#0A0C0F] border border-[#262C3A] rounded-xl text-sm text-white placeholder-[#6B7280] focus:outline-none focus:border-[#10B981]"
            />
          </div>

          {/* Pastillas de servicio en 1 toque */}
          <div className="space-y-2">
            <span className="text-xs font-semibold text-[#9CA3AF] block">
              ¿Qué se hace? (Toca una opción):
            </span>
            <div className="flex flex-wrap gap-2">
              {shopQuickServices.map((srv) => (
                <button
                  key={srv}
                  type="button"
                  onClick={() => {
                    soundFx.playClick();
                    setWalkInForm({ ...walkInForm, service: srv });
                  }}
                  className={`px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                    walkInForm.service === srv
                      ? 'bg-[#10B981] text-[#07090C] border-[#34D399]'
                      : 'bg-[#141820] text-[#D1D5DB] border-[#262C3A] hover:border-[#10B981]/50'
                  }`}
                >
                  {srv}
                </button>
              ))}
            </div>
            {Array.isArray(activeShop?.services) && activeShop.services.length > 6 && (
              <select
                value={walkInForm.service}
                onChange={(e) => setWalkInForm({ ...walkInForm, service: e.target.value })}
                aria-label="Elegir cualquier servicio de la carta"
                className="w-full sm:w-auto px-3 py-2 rounded-xl bg-[#0A0C0F] border border-[#262C3A] text-xs text-white"
              >
                {activeShop.services.map((s) => {
                  const label = `${s.name} (${s.priceLabel || `${s.price}€`})`;
                  return (
                    <option key={s.id} value={label}>
                      {label}
                    </option>
                  );
                })}
              </select>
            )}
          </div>

          {/* Barbero preferido */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <div className="flex items-center flex-wrap gap-1.5">
              <span className="text-xs font-semibold text-[#9CA3AF] mr-1">
                Barbero:
              </span>
              {shopBarbersList.map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => setWalkInForm({ ...walkInForm, barber: b })}
                  className={`px-3 py-1.5 min-h-[38px] rounded-lg text-xs font-bold border cursor-pointer ${
                    walkInForm.barber === b
                      ? 'bg-white text-[#07090C] border-white'
                      : 'bg-[#141820] text-[#9CA3AF] border-[#262C3A]'
                  }`}
                >
                  {b}
                </button>
              ))}
            </div>

            <button type="submit" className="btn-author cursor-pointer">
              ✓ Apuntar a la Cola
            </button>
          </div>
        </form>
      )}

      {/* ===================================================================== */}
      {/* ZONA PRINCIPAL: SILLONES EN DIRECTO + COLA DE ESPERA                  */}
      {/* ===================================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* SILLONES DE LA BARBERÍA (8 columnas) */}
        <section className="lg:col-span-8 space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-sm font-serif font-bold text-white flex items-center space-x-2">
              <Scissors size={16} className="text-[#10B981]" />
              <span>Tus Sillones Ahora</span>
            </h2>
            <span className="text-xs text-[#9CA3AF]">Control directo en 1 toque</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
            {chairs.map((chair) => {
              const st = CHAIR_STATES[chair.status] || CHAIR_STATES.WALKIN;
              const isFree = chair.status === 'WALKIN';
              const isPickingThis = pickingForChairId === chair.id;
              const statusDisplayLabel = isFree ? 'Libre' : st.label;
              const chairClient = !isFree
                ? clients.find(
                    (c) =>
                      (chair.clientId && String(c.id) === String(chair.clientId)) ||
                      String(c.name || '').toLowerCase().trim() === String(chair.clientName || '').toLowerCase().trim()
                  )
                : null;
              const chairActiveBono = chairClient?.bonos?.find(
                (b) => (Number(b.totalSessions) || 0) - (Number(b.usedSessions) || 0) > 0
              );
              const estimatedPrice = !isFree
                ? resolveServicePrice(chair.service, activeShop?.services || [], chair.price)
                : 0;

              return (
                <div
                  key={chair.id}
                  className={`luxury-card p-5 flex flex-col justify-between border-t-4 min-h-[250px] ${st.borderTop}`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#252A36]">
                      <div>
                        <span className="text-xs font-semibold text-[#9CA3AF] block">
                          {chair.id} · {chair.specialty}
                        </span>
                        <h3 className="text-lg font-serif font-bold text-white leading-tight">
                          {chair.barber}
                        </h3>
                      </div>

                      <span
                        className={`px-2.5 py-1 rounded-lg border text-xs font-bold flex items-center space-x-1.5 shrink-0 ${st.badgeClass}`}
                      >
                        <span className={`w-2 h-2 rounded-full ${st.dotClass}`}></span>
                        <span>{statusDisplayLabel}</span>
                      </span>
                    </div>

                    {isFree ? (
                      isPickingThis ? (
                        <div className="mt-3 space-y-2 animate-in fade-in">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-[#60A5FA]">
                              ¿Quién pasa ahora?
                            </span>
                            <button
                              type="button"
                              onClick={() => setPickingForChairId(null)}
                              className="text-xs text-[#9CA3AF] hover:text-white cursor-pointer"
                            >
                              Cancelar
                            </button>
                          </div>

                          <div className="flex gap-1.5">
                            <input
                              type="text"
                              placeholder="Nombre rápido..."
                              value={quickClientName}
                              onChange={(e) => setQuickClientName(e.target.value)}
                              className="flex-1 min-w-0 px-2.5 py-1.5 bg-[#0A0C0F] border border-[#262C3A] rounded-lg text-sm text-white placeholder-[#6B7280] focus:outline-none focus:border-[#10B981]"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                if (quickClientName.trim()) {
                                  handleManualSeat(chair.id, { name: quickClientName.trim() });
                                }
                              }}
                              className="px-3 py-1.5 rounded-lg bg-[#10B981] text-[#07090C] text-xs font-bold cursor-pointer shrink-0"
                            >
                              Sentar
                            </button>
                          </div>

                          <div className="flex flex-wrap gap-1 pt-1">
                            {clients.slice(0, 3).map((c) => (
                              <button
                                key={c.id}
                                type="button"
                                onClick={() => handleManualSeat(chair.id, c)}
                                className="px-2.5 py-1 rounded-md bg-[#141820] hover:bg-[#10B981] hover:text-[#07090C] border border-[#262C3A] text-xs font-semibold text-[#E5E7EB] transition-colors cursor-pointer truncate max-w-full"
                              >
                                {c.name.split(' ')[0]}
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <div className="mt-5 text-center space-y-1.5 py-2">
                          <p className="text-sm font-bold text-[#93C5FD]">Sillón disponible</p>
                          <p className="text-xs text-[#9CA3AF]">Listo para el próximo corte</p>
                        </div>
                      )
                    ) : (
                      <div className="mt-3.5 space-y-2">
                        <div>
                          <span className="text-xs text-[#9CA3AF] block">En el sillón:</span>
                          <p className="text-base font-serif font-bold text-white truncate">
                            {chair.clientName}
                          </p>
                        </div>
                        <div className="px-3 py-2 rounded-xl bg-[#0A0C0F]/90 border border-[#252A36] text-xs font-semibold text-[#34D399] flex items-center justify-between gap-2">
                          <span className="truncate">✂️ {chair.service}</span>
                          <span className="font-bold text-white tabular-nums shrink-0">{estimatedPrice}€</span>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Botones de Acción Claros */}
                  <div className="mt-4 pt-3 border-t border-[#252A36]">
                    {isFree ? (
                      !isPickingThis && (
                        <button
                          type="button"
                          onClick={() => handleSeatNextInChair(chair.id)}
                          className="w-full py-2.5 px-3 rounded-xl bg-[#3B82F6] hover:bg-[#60A5FA] text-[#07090C] text-xs font-bold flex items-center justify-center space-x-1.5 transition-all cursor-pointer shadow-md"
                        >
                          <UserCheck size={15} />
                          <span>
                            {walkInQueue.length > 0
                              ? `Pasar a ${walkInQueue[0].name.split(' ')[0]}`
                              : '+ Sentar cliente'}
                          </span>
                        </button>
                      )
                    ) : (
                      <div className="space-y-2">
                        <button
                          type="button"
                          onClick={() => {
                            soundFx.playClick();
                            setChairProductAddon((prev) => ({
                              ...prev,
                              [chair.id]: !prev[chair.id],
                            }));
                          }}
                          className={`w-full py-1.5 px-2.5 rounded-lg border text-xs font-semibold flex items-center justify-between transition-all cursor-pointer tabular-nums ${
                            chairProductAddon[chair.id]
                              ? 'bg-[#F59E0B]/20 border-[#F59E0B] text-[#FCD34D]'
                              : 'bg-[#141820] border-[#252A36] text-[#9CA3AF] hover:text-white'
                          }`}
                        >
                          <span className="flex items-center gap-1">
                            <ShoppingBag size={12} />
                            <span>+ Polvo Mate / Cera</span>
                          </span>
                          <span className="font-bold">
                            {chairProductAddon[chair.id] ? '✓ +12€' : '+12€'}
                          </span>
                        </button>

                        {chairActiveBono && (
                          <button
                            type="button"
                            onClick={() => handleFinishChair(chair.id, 'bono', chairActiveBono.id)}
                            className="w-full py-2 px-2.5 rounded-xl bg-[#10B981]/20 hover:bg-[#10B981] border border-[#10B981]/60 text-[#34D399] hover:text-[#07090C] text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer tabular-nums"
                          >
                            <Ticket size={14} />
                            <span>
                              Descontar Bono ({chairActiveBono.totalSessions - chairActiveBono.usedSessions} libres)
                            </span>
                          </button>
                        )}

                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleFinishChair(chair.id, 'cash')}
                            className="btn-author !py-2.5 !px-2 text-xs cursor-pointer"
                            title="Cobrar en efectivo, guardar visita y liberar sillón"
                          >
                            <Banknote size={14} />
                            <span>Efectivo</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleFinishChair(chair.id, 'bizum')}
                            className="py-2.5 px-2 rounded-xl bg-[#141820] hover:bg-[#10B981] text-[#34D399] hover:text-[#07090C] border border-[#10B981]/50 text-xs font-bold flex items-center justify-center gap-1 transition-all cursor-pointer"
                            title="Cobrar por Bizum o Tarjeta, guardar visita y liberar sillón"
                          >
                            <CreditCard size={14} />
                            <span>Bizum / Tarj.</span>
                          </button>
                        </div>

                        <div className="flex items-center justify-between text-xs px-0.5">
                          <button
                            type="button"
                            onClick={() => handleToggleChairType(chair.id)}
                            className="text-[#9CA3AF] hover:text-white cursor-pointer"
                          >
                            {chair.status === 'BEARD' ? 'Pasar a Corte' : 'Cambiar a Barba'}
                          </button>

                          {chair.clientId && (
                            <button
                              type="button"
                              onClick={() => {
                                soundFx.playClick();
                                navigate(`/clients/${chair.clientId}`);
                              }}
                              className="text-[#34D399] hover:underline font-semibold cursor-pointer"
                            >
                              Ver ficha →
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>



        {/* COLA DE ESPERA EN TIENDA (4 columnas) */}
        <section className="lg:col-span-4 space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-sm font-serif font-bold uppercase tracking-wider text-white flex items-center space-x-2">
              <Clock size={16} className="text-[#60A5FA]" />
              <span>En Espera</span>
            </h2>

            <button
              type="button"
              onClick={() => {
                soundFx.playClick();
                setIsAddingWalkIn((v) => !v);
              }}
              className="text-xs font-bold px-2.5 py-1 rounded-lg bg-[#141820] hover:bg-[#1B202B] border border-[#262C3A] text-[#34D399] flex items-center space-x-1 cursor-pointer"
            >
              <Plus size={13} />
              <span>Apuntar</span>
            </button>
          </div>

          <div className="luxury-card p-4 space-y-3">
            {walkInQueue.length === 0 ? (
              <div className="py-8 px-4 text-center space-y-2">
                <p className="text-sm font-bold text-[#34D399]">
                  💈 No hay nadie esperando
                </p>
                <p className="text-xs text-[#9CA3AF]">
                  Cuando entre alguien sin cita, apúntalo arriba en 2 segundos.
                </p>
              </div>
            ) : (
              <>
                {/* Siguiente en pasar */}
                <div className="p-4 rounded-xl bg-gradient-to-br from-[#192234] to-[#111622] border border-[#3B82F6]/50 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-black px-2 py-0.5 rounded-md bg-[#3B82F6] text-[#07090C] uppercase">
                      Siguiente
                    </span>
                    <span className="text-xs font-bold text-[#93C5FD]">
                      ~{walkInQueue[0].waitMinutes || 15} min
                    </span>
                  </div>

                  <div>
                    <h3 className="text-lg font-serif font-black text-white uppercase truncate">
                      {walkInQueue[0].name}
                    </h3>
                    <p className="text-xs text-[#D1D5DB] truncate mt-0.5">
                      {walkInQueue[0].service || 'Skin Fade'} · Con{' '}
                      <strong className="text-white">
                        {walkInQueue[0].barber || 'Cualquiera'}
                      </strong>
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleSeatNextInChair(null)}
                      disabled={!freeChairExists}
                      className={`py-2.5 px-2 rounded-xl text-xs font-bold flex items-center justify-center space-x-1 transition-all cursor-pointer ${
                        freeChairExists
                          ? 'bg-[#10B981] hover:bg-[#34D399] text-[#07090C]'
                          : 'bg-[#1B202B] text-[#6B7280] cursor-not-allowed'
                      }`}
                    >
                      <UserCheck size={14} />
                      <span>Pasar al sillón</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        soundFx.playClick();
                        if (notifyWalkInWhatsApp) {
                          notifyWalkInWhatsApp(walkInQueue[0].id);
                        }
                        showToast(
                          `💬 WhatsApp enviado a ${walkInQueue[0].name}`
                        );
                      }}
                      className="py-2.5 px-2 rounded-xl bg-[#141820] hover:bg-[#1B202B] border border-[#262C3A] text-white text-xs font-bold flex items-center justify-center space-x-1 cursor-pointer"
                    >
                      <MessageSquare size={14} className="text-[#10B981]" />
                      <span>Avisar</span>
                    </button>
                  </div>
                </div>

                {/* Demás clientes esperando */}
                {walkInQueue.length > 1 && (
                  <div className="space-y-2 pt-1">
                    <span className="text-[11px] font-semibold text-[#9CA3AF] block px-1">
                      Detrás en la cola ({walkInQueue.length - 1}):
                    </span>
                    {walkInQueue.slice(1).map((item, idx) => (
                      <div
                        key={item.id}
                        className="p-2.5 rounded-xl bg-[#0E1117]/90 border border-[#252A36] flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white truncate">
                            <span className="text-[#60A5FA] mr-1.5">
                              #{idx + 2}
                            </span>
                            {item.name}
                          </p>
                          <p className="text-[11px] text-[#9CA3AF] truncate">
                            {item.service} · ~{item.waitMinutes || 20}m
                          </p>
                        </div>

                        <div className="flex items-center space-x-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              soundFx.playClick();
                              if (notifyWalkInWhatsApp) {
                                notifyWalkInWhatsApp(item.id);
                              }
                              showToast(`💬 Aviso enviado a ${item.name}`);
                            }}
                            className="p-2 rounded-lg bg-[#10B981]/15 text-[#34D399] hover:bg-[#10B981] hover:text-[#07090C] cursor-pointer"
                            title="Avisar por WhatsApp"
                          >
                            <MessageSquare size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              soundFx.playClick();
                              if (removeWalkIn) removeWalkIn(item.id);
                            }}
                            className="p-2 rounded-lg text-[#9CA3AF] hover:text-[#EF4444] cursor-pointer"
                            title="Quitar de la cola"
                          >
                            <X size={13} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </section>


      </div>

      {/* ===================================================================== */}
      {/* AVISOS RÁPIDOS DE REPASO (SIN SATURAR LA PANTALLA)                     */}
      {/* ===================================================================== */}
      <section className="space-y-3 pt-2">
        <div className="flex items-center justify-between px-1 flex-wrap gap-2">
          <h2 className="text-sm font-serif font-bold uppercase tracking-wider text-white flex items-center space-x-2">
            <Flame size={16} className="text-[#F59E0B]" />
            <span>Toca Avisarles (Llevan tiempo sin venir)</span>
          </h2>

          <button
            type="button"
            onClick={() => {
              soundFx.playClick();
              navigate('/clients');
            }}
            className="text-xs font-bold text-[#34D399] hover:text-white flex items-center space-x-1 cursor-pointer"
          >
            <span>Ver todas las tarjetas 3D ({clients.length})</span>
            <ArrowRight size={14} />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {showcaseClients.map(({ client, alert }) => {
            const portrait = getClientPortrait(client);
            return (
              <div
                key={client.id}
                className="luxury-card p-4 flex items-center justify-between gap-3"
              >
                <div
                  onClick={() => {
                    soundFx.playClick();
                    navigate(`/clients/${client.id}`);
                  }}
                  className="flex items-center space-x-3 min-w-0 cursor-pointer group"
                >
                  {portrait ? (
                    <img
                      src={portrait}
                      alt={client.name}
                      className="w-12 h-12 rounded-xl object-cover border border-[#10B981]/50 shrink-0 group-hover:scale-105 transition-transform"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-xl bg-[#141820] text-[#10B981] flex items-center justify-center font-bold shrink-0">
                      {client.name?.slice(0, 2).toUpperCase()}
                    </div>
                  )}

                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-white truncate group-hover:text-[#34D399] transition-colors">
                      {client.name}
                    </h3>
                    <span
                      className={`text-xs font-semibold block truncate ${
                        alert.alertLevel === 'urgent'
                          ? 'text-[#FCA5A5]'
                          : alert.alertLevel === 'warning'
                          ? 'text-[#FCD34D]'
                          : 'text-[#34D399]'
                      }`}
                    >
                      {alert.label}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleDirectWhatsApp(client, { whatsappDraft: null })}
                  className="px-3 py-2 rounded-xl bg-[#10B981] hover:bg-[#34D399] text-[#07090C] text-xs font-bold shrink-0 cursor-pointer transition-all"
                >
                  Invitar
                </button>
              </div>
            );
          })}
        </div>
      </section>



      {/* ===================================================================== */}
      {/* BARRA DISCRETA DE AJUSTES Y COPIAS (OCULTA POR DEFECTO)               */}
      {/* ===================================================================== */}
      <div className="pt-2">
        <div className="luxury-card overflow-hidden">
          <button
            type="button"
            onClick={() => {
              soundFx.playClick();
              setIsSettingsOpen((v) => !v);
            }}
            className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-[#1B202B]/50 transition-colors cursor-pointer"
          >
            <span className="text-xs font-bold text-[#9CA3AF] flex items-center space-x-2">
              <ShieldCheck size={15} className="text-[#10B981]" />
              <span>Copias de seguridad, permisos de redes (RGPD) y extras</span>
            </span>
            {isSettingsOpen ? (
              <ChevronUp size={16} className="text-[#9CA3AF]" />
            ) : (
              <ChevronDown size={16} className="text-[#9CA3AF]" />
            )}
          </button>

          {isSettingsOpen && (
            <div className="p-5 pt-2 border-t border-[#252A36] flex flex-wrap items-center justify-between gap-3 animate-in fade-in">
              <div className="text-xs text-[#D1D5DB]">
                <span className="font-bold text-white">
                  {clients.length} clientes guardados
                </span>{' '}
                · {signedConsents}/{clients.length} con permiso firmado para Reels.
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportBackup}
                  className="px-3.5 py-2 rounded-xl bg-[#0A0C0F] hover:bg-[#1B202B] border border-[#10B981]/40 text-xs font-bold text-white flex items-center space-x-1.5 cursor-pointer"
                >
                  <Download size={14} className="text-[#10B981]" />
                  <span>Guardar copia</span>
                </button>

                <button
                  type="button"
                  onClick={() => backupInputRef.current?.click()}
                  className="px-3.5 py-2 rounded-xl bg-[#0A0C0F] hover:bg-[#1B202B] border border-[#262C3A] text-xs font-bold text-[#D1D5DB] flex items-center space-x-1.5 cursor-pointer"
                >
                  <Upload size={14} className="text-[#34D399]" />
                  <span>Cargar copia</span>
                </button>

                {openNoShow && (
                  <button
                    type="button"
                    onClick={() => openNoShow()}
                    className="px-3.5 py-2 rounded-xl bg-[#F59E0B]/15 hover:bg-[#F59E0B] border border-[#F59E0B]/40 text-xs font-bold text-[#FBBF24] hover:text-[#07090C] cursor-pointer transition-all"
                  >
                    ⚡ Rellenar Huecos
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default Dashboard;
