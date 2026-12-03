import React, { useRef, useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Camera,
  ArrowLeft,
  Plus,
  X,
  Heart,
  ShieldAlert,
  Image as ImageIcon,
  Loader2,
  CheckCircle2,
  Mic,
  MessageSquare,
  Clock,
  ShieldCheck,
  FileText,
  PenTool,
  Download,
  Ticket,
  Scissors,
  Copy,
  Trash2,
  Flame,
  Edit3,
  Star,
  Share2,
  Phone,
} from 'lucide-react';
import { useParams, useNavigate } from 'react-router-dom';
import PhotoCompare from '../components/PhotoCompare';
import RGPDConsentModal from '../components/RGPDConsentModal';
import ReelStudioModal from '../components/ReelStudioModal';
import ClientModal from '../components/ClientModal';
import { useClients } from '../context/ClientContext';
import { useShop } from '../context/ShopContext';
import { compressImage, compressAvatar, getClientPortrait } from '../lib/imageUtils';
import { buildWhatsAppUrl, buildCustomerPortalUrl } from '../lib/shopUtils';
import { soundFx } from '../lib/soundFx';

const COMPACT_GUARDS = ['#000 Shaver', '#0', '#0.5', '#1', '#1.5', '#2', '#3', 'Tijera arriba', 'Barba navaja'];

const ClientProfile = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { activeShop, activeShopSlug } = useShop();
  const {
    getClient,
    updateClient,
    setClientPortrait,
    addTreatment,
    addPhotoToTreatment,
    updateClientConsent,
    deleteClient,
    calculateRetentionInsights,
    addBono,
    consumeBonoSession,
    deleteBono,
  } = useClients();

  const [isConsentModalOpen, setIsConsentModalOpen] = useState(false);
  const [consentModalTab, setConsentModalTab] = useState('form');
  const [isEditClientOpen, setIsEditClientOpen] = useState(false);
  const [isConfirmDeleteOpen, setIsConfirmDeleteOpen] = useState(false);
  const [arsopolNotice, setArsopolNotice] = useState('');

  // Inputs de Cámara y Galería (compartidos para avatar EMR, fotos de sesión y modal de nuevo corte)
  const cameraInputRef = useRef(null);
  const galleryInputRef = useRef(null);
  const sessionCameraRef = useRef(null);
  const sessionGalleryRef = useRef(null);

  const [activeUpload, setActiveUpload] = useState({ mode: null, treatmentId: null, type: null });
  const [usePhotoAsPortrait, setUsePhotoAsPortrait] = useState(true);
  const [isPhotoPickerOpen, setIsPhotoPickerOpen] = useState(false);
  const [isProcessingPhoto, setIsProcessingPhoto] = useState(false);
  const [uploadSuccessMessage, setUploadSuccessMessage] = useState('');

  const [activeProfileTab, setActiveProfileTab] = useState('sessions');

  // Modal simplificado de Nuevo Corte (con cámara directa integrada)
  const [isNewSessionOpen, setIsNewSessionOpen] = useState(false);
  const [sessionForm, setSessionForm] = useState({
    name: '',
    formula: '',
    notes: '',
    beforePhoto: '',
    afterPhoto: '',
    setAfterAsPortrait: true,
  });
  const [sessionPhotoTarget, setSessionPhotoTarget] = useState('after');

  // Modal Bonos VIP
  const [isNewBonoModalOpen, setIsNewBonoModalOpen] = useState(false);
  const [bonoForm, setBonoForm] = useState({ name: '', totalSessions: 4, price: '', notes: '' });
  const [bonoNotice, setBonoNotice] = useState('');

  // Exportador 9:16 PNG (para cualquier corte concreto)
  const [exportTreatment, setExportTreatment] = useState(null);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);

  // Dictado por Voz
  const [isListening, setIsListening] = useState(false);
  const [speechError, setSpeechError] = useState(null);
  const recognitionRef = useRef(null);
  const baselineNotesRef = useRef('');

  const SpeechRecognition =
    typeof window !== 'undefined'
      ? window.SpeechRecognition || window.webkitSpeechRecognition
      : null;
  const isSpeechSupported = !!SpeechRecognition;

  const [copiedDraftId, setCopiedDraftId] = useState(null);

  const stopVoiceDictation = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    setIsListening(false);
  };

  const startVoiceDictation = () => {
    if (!isSpeechSupported) {
      setSpeechError('El dictado por voz requiere Chrome, Edge o Safari.');
      return;
    }
    setSpeechError(null);
    try {
      if (recognitionRef.current) stopVoiceDictation();
      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = 'es-ES';

      baselineNotesRef.current = sessionForm.notes ? sessionForm.notes.trim() : '';

      recognition.onstart = () => {
        setIsListening(true);
        setSpeechError(null);
      };

      recognition.onresult = (event) => {
        let interim = '';
        let finalText = '';
        for (let i = 0; i < event.results.length; ++i) {
          const result = event.results[i];
          const text = result[0]?.transcript || '';
          if (result.isFinal) finalText += text + ' ';
          else interim += text;
        }
        const spoken = (finalText + interim).trim();
        const combined = baselineNotesRef.current ? `${baselineNotesRef.current} ${spoken}` : spoken;
        setSessionForm((prev) => ({ ...prev, notes: combined }));
      };

      recognition.onerror = (event) => {
        if (event.error === 'not-allowed') {
          setSpeechError('Permiso de micrófono denegado.');
        } else if (event.error !== 'no-speech') {
          setSpeechError(`Aviso de dictado: ${event.error}`);
        }
        setIsListening(false);
        recognitionRef.current = null;
      };

      recognition.onend = () => {
        setIsListening(false);
        recognitionRef.current = null;
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setSpeechError('No se pudo activar el micrófono.');
      setIsListening(false);
      recognitionRef.current = null;
    }
  };

  const toggleVoiceDictation = () => {
    if (isListening) stopVoiceDictation();
    else startVoiceDictation();
  };

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  const client = getClient(id);

  const showToast = (msg) => {
    setUploadSuccessMessage(msg);
    setTimeout(() => setUploadSuccessMessage(''), 3400);
  };

  if (!client) {
    return (
      <div className="luxury-card p-10 text-center space-y-4 max-w-lg mx-auto my-12">
        <h2 className="text-2xl font-serif font-bold text-white">Ficha no encontrada</h2>
        <p className="text-sm text-[#9CA3AF]">Este cliente no existe o fue eliminado.</p>
        <button
          type="button"
          onClick={() => navigate('/clients')}
          className="btn-author text-sm py-2.5 px-6 mx-auto cursor-pointer"
        >
          Volver al directorio
        </button>
      </div>
    );
  }

  const portraitUrl = getClientPortrait(client);
  const treatments = client.treatments || [];
  const bonos = client.bonos || [];
  const customFields = Array.isArray(client.customFields) ? client.customFields : [];
  const lastFormulaTreatment = treatments.find((t) => t.formula && String(t.formula).trim().length > 0);
  const realUsualCut =
    lastFormulaTreatment?.formula ||
    (client.treatment && client.treatment !== 'Sin tratamiento previo' ? client.treatment : '');

  const quickServiceOptions =
    Array.isArray(activeShop?.services) && activeShop.services.length > 0
      ? activeShop.services.slice(0, 6).map((s) => s.name)
      : ['Skin Fade', 'Low Taper Fade', 'Corte + Barba', 'Corte Clásico', 'Solo Barba'];

  const allClientPhotos = treatments.flatMap((t) => {
    const list = [];
    if (t.photos?.before) {
      list.push({ url: t.photos.before, label: `Antes — ${t.name}`, type: 'before', treatment: t });
    }
    if (t.photos?.after) {
      list.push({ url: t.photos.after, label: `Después — ${t.name}`, type: 'after', treatment: t });
    }
    return list;
  });

  const insights = calculateRetentionInsights
    ? calculateRetentionInsights(client, Date.now(), activeShop?.name || 'nuestra barbería')
    : [];

  const handleSetAsPortrait = (photoUrl) => {
    if (!photoUrl) return;
    soundFx.playClick();
    setClientPortrait(client.id, photoUrl);
    showToast('Foto fijada como retrato principal de la ficha.');
  };

  const openPortraitPicker = () => {
    soundFx.playClick();
    setActiveUpload({ mode: 'portrait', treatmentId: null, type: 'portrait' });
    setIsPhotoPickerOpen(true);
  };

  const openPhotoSelector = (treatmentId, type) => {
    soundFx.playClick();
    setUsePhotoAsPortrait(type === 'after');
    setActiveUpload({ mode: 'treatment', treatmentId, type });
    setIsPhotoPickerOpen(true);
  };

  const handleFileProcess = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeUpload.mode) {
      setIsPhotoPickerOpen(false);
      return;
    }

    try {
      setIsProcessingPhoto(true);
      setIsPhotoPickerOpen(false);

      if (activeUpload.mode === 'portrait') {
        const compressedAvatar = await compressAvatar(file);
        setClientPortrait(client.id, compressedAvatar);
        showToast('Foto de ficha actualizada.');
      } else if (activeUpload.treatmentId) {
        const compressedBase64 = await compressImage(file, 1000, 1000, 0.76);
        addPhotoToTreatment(client.id, activeUpload.treatmentId, activeUpload.type, compressedBase64, {
          setAsAvatar: activeUpload.type === 'after' ? usePhotoAsPortrait : false,
        });
        showToast(
          activeUpload.type === 'after' && usePhotoAsPortrait
            ? 'Foto "Después" guardada y fijada como foto de ficha.'
            : `Foto "${activeUpload.type === 'before' ? 'Antes' : 'Después'}" guardada en la ficha.`
        );
      }
    } catch (err) {
      console.error('Error al procesar la fotografía:', err);
      alert('No se pudo procesar la imagen.');
    } finally {
      setIsProcessingPhoto(false);
      setActiveUpload({ mode: null, treatmentId: null, type: null });
    }
  };

  const handleSessionModalPhoto = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      setIsProcessingPhoto(true);
      const compressed = await compressImage(file, 1000, 1000, 0.76);
      setSessionForm((prev) => ({
        ...prev,
        [sessionPhotoTarget === 'before' ? 'beforePhoto' : 'afterPhoto']: compressed,
      }));
      soundFx.playClick();
    } catch {
      alert('No se pudo procesar la foto.');
    } finally {
      setIsProcessingPhoto(false);
    }
  };

  const handleCreateSession = (e) => {
    e.preventDefault();
    if (!sessionForm.name.trim()) return;
    if (isListening) stopVoiceDictation();
    const hasPhotos = Boolean(sessionForm.beforePhoto || sessionForm.afterPhoto);
    addTreatment(client.id, {
      name: sessionForm.name.trim(),
      formula: sessionForm.formula.trim(),
      notes: sessionForm.notes.trim(),
      barber: activeShop?.barbers?.[0]?.name || 'Barbero',
      photos: hasPhotos
        ? {
            ...(sessionForm.beforePhoto ? { before: sessionForm.beforePhoto } : {}),
            ...(sessionForm.afterPhoto ? { after: sessionForm.afterPhoto } : {}),
          }
        : null,
      setAsAvatar: Boolean(sessionForm.afterPhoto && sessionForm.setAfterAsPortrait),
    });
    setSessionForm({
      name: '',
      formula: '',
      notes: '',
      beforePhoto: '',
      afterPhoto: '',
      setAfterAsPortrait: true,
    });
    setSpeechError(null);
    setIsNewSessionOpen(false);
    showToast('Corte guardado en el historial del cliente.');
  };

  const handleOpenExportCard = (treatmentObj) => {
    soundFx.playClick();
    setExportTreatment(treatmentObj || treatments.find((t) => t.photos?.before || t.photos?.after) || null);
    setIsExportModalOpen(true);
  };

  const handleCreateBono = (e) => {
    e.preventDefault();
    if (!bonoForm.name.trim()) return;
    addBono(client.id, {
      name: bonoForm.name.trim(),
      totalSessions: Number(bonoForm.totalSessions) || 4,
      price: bonoForm.price.trim(),
      notes: bonoForm.notes.trim(),
    });
    setBonoForm({ name: '', totalSessions: 4, price: '', notes: '' });
    setIsNewBonoModalOpen(false);
    setBonoNotice('Bono VIP creado y activado.');
    setTimeout(() => setBonoNotice(''), 3500);
  };

  const handleConsumeBono = (bonoId) => {
    soundFx.playClick();
    const result = consumeBonoSession(client.id, bonoId);
    if (result) {
      setBonoNotice('1 sesión descontada del Bono VIP y guardada en el historial.');
    } else {
      setBonoNotice('Este bono ya ha agotado todas sus sesiones.');
    }
    setTimeout(() => setBonoNotice(''), 4000);
  };

  const handleDeleteBono = (bonoId) => {
    if (window.confirm('¿Seguro que deseas eliminar este bono?')) {
      deleteBono(client.id, bonoId);
      setBonoNotice('Bono eliminado.');
      setTimeout(() => setBonoNotice(''), 3000);
    }
  };

  const handleCopyFormula = (formulaText, treatmentName = '') => {
    setSessionForm((prev) => ({
      ...prev,
      name: prev.name || treatmentName || '',
      formula: formulaText,
    }));
    setIsNewSessionOpen(true);
  };

  const handleAppendGuard = (term) => {
    soundFx.playClick();
    setSessionForm((prev) => {
      const current = prev.formula ? prev.formula.trim() : '';
      if (!current) return { ...prev, formula: term };
      if (current.includes(term)) return prev;
      return { ...prev, formula: `${current} · ${term}` };
    });
  };

  const handleNotifyWhatsApp = (insight) => {
    const portalUrl = buildCustomerPortalUrl('', activeShopSlug);
    const baseDraft = insight.whatsappDraft || '';
    const draft = baseDraft.includes('/r/') ? baseDraft : `${baseDraft}\n\nReserva en 10 seg aquí 👉 ${portalUrl}`;
    const cleanDigits = String(client.phone || '').replace(/\D/g, '');

    if (cleanDigits.length >= 9) {
      window.open(buildWhatsAppUrl(client.phone, draft), '_blank', 'noopener,noreferrer');
    } else {
      navigator.clipboard?.writeText(draft);
      setCopiedDraftId(insight.id);
      showToast('Mensaje de WhatsApp copiado al portapapeles.');
      setTimeout(() => setCopiedDraftId(null), 3000);
    }
  };

  const handleDirectWhatsApp = () => {
    const firstName = (client.name || '').split(' ')[0] || 'amigo';
    const shopLabel = activeShop?.name || 'la barbería';
    const portalUrl = buildCustomerPortalUrl('', activeShopSlug);
    const draft = `¡Hola ${firstName}! 💈 Te escribimos desde ${shopLabel}. Cuando quieras pedir cita o repaso, entra aquí 👉 ${portalUrl}`;
    window.open(buildWhatsAppUrl(client.phone, draft), '_blank', 'noopener,noreferrer');
  };

  const initials = client.name
    ? client.name
        .split(/\s+/)
        .map((n) => n[0])
        .join('')
        .slice(0, 2)
        .toUpperCase()
    : 'CL';
  const hasPhone = String(client.phone || '').replace(/\D/g, '').length >= 9;

  return (
    <div className="space-y-6 animate-in fade-in duration-300 relative">
      {/* Inputs ocultos de cámara y galería */}
      <input
        type="file"
        accept="image/*"
        capture="environment"
        ref={cameraInputRef}
        className="hidden"
        onChange={handleFileProcess}
      />
      <input
        type="file"
        accept="image/*"
        ref={galleryInputRef}
        className="hidden"
        onChange={handleFileProcess}
      />
      <input
        type="file"
        accept="image/*"
        capture="environment"
        ref={sessionCameraRef}
        className="hidden"
        onChange={handleSessionModalPhoto}
      />
      <input
        type="file"
        accept="image/*"
        ref={sessionGalleryRef}
        className="hidden"
        onChange={handleSessionModalPhoto}
      />

      {uploadSuccessMessage && (
        <div className="fixed top-6 right-4 sm:right-6 z-50 bg-[#161920] text-white px-4 py-3 rounded-2xl shadow-2xl border border-[#10B981]/60 flex items-center space-x-2.5 animate-in slide-in-from-top-4">
          <CheckCircle2 size={18} className="text-[#10B981] shrink-0" />
          <span className="text-sm font-medium">{uploadSuccessMessage}</span>
        </div>
      )}

      {isProcessingPhoto && (
        <div className="fixed inset-0 bg-[#090B0E]/75 backdrop-blur-sm z-50 flex flex-col items-center justify-center p-4">
          <div className="bg-[#161920] p-6 rounded-3xl border border-[#262B36] shadow-2xl flex flex-col items-center space-y-3">
            <Loader2 className="animate-spin text-[#10B981]" size={30} />
            <h4 className="text-base font-serif font-bold text-white">Optimizando foto...</h4>
          </div>
        </div>
      )}

      {/* Navegación Superior */}
      <div className="flex items-center justify-between pb-2 border-b border-[#262B36]">
        <button
          type="button"
          onClick={() => navigate('/clients')}
          className="inline-flex items-center text-sm font-semibold text-[#34D399] hover:text-white transition-colors cursor-pointer group"
        >
          <ArrowLeft size={16} className="mr-1.5 group-hover:-translate-x-0.5 transition-transform" />
          <span>Volver a Clientes</span>
        </button>

        <span className="text-xs text-[#9CA3AF] font-mono tabular-nums">
          #{String(client.id).slice(-6)}
        </span>
      </div>

      {/* CABECERA FICHA — Retrato clicable 1-toque + Editar + Nuevo Corte */}
      <div className="bg-[#161920] rounded-3xl p-5 sm:p-7 border border-[#262B36] shadow-xl flex flex-col lg:flex-row items-start lg:items-center justify-between gap-5">
        <div className="flex items-center space-x-4 sm:space-x-5 min-w-0">
          {/* Avatar EMR 100% clicable para cambiar o hacer foto */}
          <button
            type="button"
            onClick={openPortraitPicker}
            className="relative w-20 h-20 rounded-2xl overflow-hidden border-2 border-[#10B981] bg-[#1C2029] flex items-center justify-center shrink-0 cursor-pointer group shadow-[0_0_20px_rgba(16,185,129,0.2)]"
            title="Toca para hacer o cambiar la foto de ficha"
          >
            {portraitUrl ? (
              <img
                src={portraitUrl}
                alt={client.name}
                className="w-full h-full object-cover group-hover:scale-105 transition-transform"
              />
            ) : (
              <span className="text-2xl font-bold text-[#34D399]">{initials}</span>
            )}
            <span className="absolute bottom-1 right-1 w-7 h-7 rounded-lg bg-[#10B981] text-[#07090C] flex items-center justify-center shadow-md">
              <Camera size={14} />
            </span>
          </button>

          <div className="min-w-0">
            <div className="flex items-center flex-wrap gap-2 mb-1.5">
              <span
                className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${
                  client.consent?.signed
                    ? 'bg-[#10B981]/15 text-[#34D399] border-[#10B981]/40'
                    : 'bg-[#F59E0B]/15 text-[#FBBF24] border-[#F59E0B]/40'
                }`}
              >
                {client.consent?.signed ? 'RGPD firmado' : 'Firma RGPD pendiente'}
              </span>

              {client.allergies && (
                <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-[#F59E0B]/15 text-[#FBBF24] border border-[#F59E0B]/35 flex items-center gap-1">
                  <ShieldAlert size={12} />
                  <span>Aviso piel</span>
                </span>
              )}
            </div>

            <h1 className="text-2xl sm:text-3xl font-serif font-bold text-white tracking-tight truncate">
              {client.name}
            </h1>

            <div className="text-sm text-[#D1D5DB] mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
              {hasPhone ? (
                <button
                  type="button"
                  onClick={handleDirectWhatsApp}
                  className="inline-flex items-center gap-1.5 text-[#34D399] hover:text-white font-semibold cursor-pointer"
                >
                  <Phone size={14} />
                  <span>{client.phone}</span>
                </button>
              ) : (
                <span className="text-[#9CA3AF]">Sin teléfono</span>
              )}
              {client.email && <span className="text-[#9CA3AF]">{client.email}</span>}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
          <button
            type="button"
            data-testid="edit-client-btn"
            onClick={() => {
              soundFx.playClick();
              setIsEditClientOpen(true);
            }}
            className="btn-author-secondary flex-1 sm:flex-initial text-sm py-2.5 px-4 cursor-pointer"
          >
            <Edit3 size={15} />
            <span>Editar ficha</span>
          </button>

          <button
            type="button"
            data-testid="delete-client-header-btn"
            onClick={() => {
              soundFx.playClick();
              setIsConfirmDeleteOpen(true);
            }}
            className="px-3.5 py-2.5 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/40 text-red-400 hover:text-red-300 text-sm font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
            title="Eliminar cliente permanentemente (Art. 17 RGPD)"
          >
            <Trash2 size={15} />
            <span>Eliminar</span>
          </button>

          <button
            type="button"
            onClick={() => {
              soundFx.playClick();
              setIsNewSessionOpen(true);
            }}
            className="btn-author flex-1 sm:flex-initial text-sm py-2.5 px-5 cursor-pointer"
          >
            <Plus size={16} />
            <span>Registrar corte</span>
          </button>
        </div>
      </div>

      {/* Pestañas claras */}
      <div className="flex items-center space-x-2 border-b border-[#262B36] pb-2 overflow-x-auto no-scrollbar">
        <button
          type="button"
          onClick={() => setActiveProfileTab('sessions')}
          className={`flex items-center space-x-2 px-4 py-2.5 rounded-xl text-sm font-semibold transition-all cursor-pointer shrink-0 ${
            activeProfileTab === 'sessions'
              ? 'bg-[#10B981] text-[#090B0E]'
              : 'bg-[#161920] text-[#D1D5DB] hover:text-white border border-[#262B36]'
          }`}
        >
          <Scissors size={15} />
          <span>Ficha y Cortes</span>
          <span
            className={`text-xs px-2 py-0.5 rounded-md font-bold tabular-nums ${
              activeProfileTab === 'sessions' ? 'bg-[#090B0E]/20 text-[#090B0E]' : 'bg-[#1C2029] text-[#34D399]'
            }`}
          >
            {treatments.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveProfileTab('gallery')}
          className={`flex items-center space-x-2 px-4 py-2.5 rounded-xl text-sm font-semibold transition-all cursor-pointer shrink-0 ${
            activeProfileTab === 'gallery'
              ? 'bg-[#10B981] text-[#090B0E]'
              : 'bg-[#161920] text-[#D1D5DB] hover:text-white border border-[#262B36]'
          }`}
        >
          <Camera size={15} />
          <span>Galería Antes/Después</span>
          <span
            className={`text-xs px-2 py-0.5 rounded-md font-bold tabular-nums ${
              activeProfileTab === 'gallery' ? 'bg-[#090B0E]/20 text-[#090B0E]' : 'bg-[#1C2029] text-[#34D399]'
            }`}
          >
            {allClientPhotos.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveProfileTab('rgpd')}
          className={`flex items-center space-x-2 px-4 py-2.5 rounded-xl text-sm font-semibold transition-all cursor-pointer shrink-0 ${
            activeProfileTab === 'rgpd'
              ? 'bg-[#10B981] text-[#090B0E]'
              : 'bg-[#161920] text-[#D1D5DB] hover:text-white border border-[#262B36]'
          }`}
        >
          <ShieldCheck size={15} />
          <span>Privacidad &amp; RGPD</span>
          <span
            className={`text-xs px-2 py-0.5 rounded-md font-bold ${
              activeProfileTab === 'rgpd' ? 'bg-[#090B0E]/20 text-[#090B0E]' : 'bg-[#1C2029] text-[#34D399]'
            }`}
          >
            {client.consent?.signed ? 'OK' : 'Pendiente'}
          </span>
        </button>
      </div>

      {/* PESTAÑA 1: RESUMEN REAL (4 COSAS) + BONOS VIP + HISTORIAL CON MINIATURAS INLINE */}
      {activeProfileTab === 'sessions' && (
        <div className="space-y-6 animate-in fade-in duration-200">
          {/* Resumen limpio SOLO con datos reales (cero recetas inventadas) */}
          <div className="luxury-card p-5 border-l-4 border-l-[#10B981] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-serif font-bold text-white">Resumen de Ficha</h2>
              {realUsualCut && (
                <button
                  type="button"
                  onClick={() => handleCopyFormula(realUsualCut, lastFormulaTreatment?.name || client.treatment)}
                  className="btn-author-secondary text-xs py-1.5 px-3 cursor-pointer"
                >
                  <Copy size={13} />
                  <span>Repetir corte hoy</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div className="p-3.5 rounded-xl bg-[#0E1117] border border-[#252A36]">
                <span className="text-xs font-semibold text-[#34D399] block mb-1">
                  Corte habitual / Peines
                </span>
                {realUsualCut ? (
                  <p className="text-sm font-semibold text-white leading-snug">{realUsualCut}</p>
                ) : (
                  <p className="text-sm text-[#9CA3AF]">
                    Sin receta guardada todavía. Anótala al editar o registrar el primer corte.
                  </p>
                )}
              </div>

              <div className="p-3.5 rounded-xl bg-[#0E1117] border border-[#252A36]">
                <span className="text-xs font-semibold text-[#9CA3AF] block mb-1">
                  Nota rápida / Preferencias
                </span>
                <p className="text-sm text-[#E5E7EB] leading-snug">
                  {client.notes || 'Sin notas anotadas.'}
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-[#0E1117] border border-[#F59E0B]/35">
                <span className="text-xs font-semibold text-[#FBBF24] flex items-center gap-1 mb-1">
                  <ShieldAlert size={13} />
                  <span>Piel sensible / Aviso</span>
                </span>
                <p className="text-sm text-[#F3F4F6] leading-snug">
                  {client.allergies || 'Sin sensibilidades reportadas.'}
                </p>
              </div>
            </div>

            {customFields.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-2 border-t border-[#252A36]">
                {customFields.map((cf) => (
                  <span
                    key={cf.id}
                    className="px-3 py-1.5 rounded-xl bg-[#141820] border border-[#252A36] text-xs text-[#E5E7EB]"
                  >
                    <strong className="text-[#34D399]">{cf.label}:</strong> {cf.value}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Alerta de repaso si han pasado >= 15 días */}
          {insights.length > 0 && (
            <div className="space-y-3">
              {insights.map((insight) => (
                <div
                  key={insight.id}
                  className="luxury-card p-5 border border-[#F59E0B]/50 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Flame size={17} className="text-[#F59E0B]" />
                      <h3 className="text-base font-serif font-bold text-white">{insight.title}</h3>
                    </div>
                    <span className="text-xs font-semibold px-3 py-1 rounded-full bg-[#F59E0B]/15 text-[#FBBF24] border border-[#F59E0B]/35 tabular-nums flex items-center gap-1">
                      <Clock size={12} />
                      <span>Hace {insight.elapsedDays} días</span>
                    </span>
                  </div>

                  <p className="text-sm text-[#D1D5DB]">{insight.message}</p>

                  <div className="flex flex-wrap justify-end gap-2.5 pt-2 border-t border-[#262B36]">
                    <button
                      type="button"
                      onClick={() => handleNotifyWhatsApp(insight)}
                      className="btn-author-secondary text-xs py-2 px-4 cursor-pointer"
                    >
                      <MessageSquare size={14} />
                      <span>{copiedDraftId === insight.id ? 'Copiado' : 'Enviar WhatsApp'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSessionForm((prev) => ({
                          ...prev,
                          name: insight.suggestedTreatmentName || 'Repaso corte',
                          formula: realUsualCut,
                        }));
                        setIsNewSessionOpen(true);
                      }}
                      className="btn-author text-xs py-2 px-4 cursor-pointer"
                    >
                      <Plus size={14} />
                      <span>Registrar repaso hoy</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {bonoNotice && (
            <div className="p-3.5 rounded-xl bg-[#10B981]/15 border border-[#10B981] text-sm text-[#34D399] font-semibold flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <CheckCircle2 size={16} className="text-[#10B981]" />
                <span>{bonoNotice}</span>
              </div>
              <button type="button" onClick={() => setBonoNotice('')} className="text-[#34D399] hover:text-white cursor-pointer">
                <X size={14} />
              </button>
            </div>
          )}

          {/* Bonos VIP */}
          <div className="luxury-card p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#252A36]">
              <div className="flex items-center space-x-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#10B981]/15 border border-[#10B981]/35 text-[#10B981] flex items-center justify-center">
                  <Ticket size={18} />
                </div>
                <div>
                  <h3 className="text-base font-serif font-bold text-white">Bonos VIP</h3>
                  <p className="text-xs text-[#9CA3AF]">Control de sesiones prepagadas</p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsNewBonoModalOpen(true)}
                className="btn-author-secondary text-xs py-2 px-3.5 cursor-pointer"
              >
                <Plus size={13} />
                <span>Nuevo bono</span>
              </button>
            </div>

            {bonos.length === 0 ? (
              <div className="p-4 rounded-xl bg-[#0E1117] border border-[#252A36] text-center space-y-2">
                <p className="text-sm text-[#9CA3AF]">No tiene bonos activos.</p>
                <button
                  type="button"
                  onClick={() => setIsNewBonoModalOpen(true)}
                  className="text-xs text-[#34D399] font-semibold hover:underline cursor-pointer"
                >
                  + Crear bono de 4 cortes
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {bonos.map((bono) => {
                  const used = Number(bono.usedSessions) || 0;
                  const total = Number(bono.totalSessions) || 4;
                  const remaining = Math.max(0, total - used);
                  const isCompleted = remaining === 0;

                  return (
                    <div
                      key={bono.id}
                      className={`vip-pass-card p-4 space-y-3.5 ${isCompleted ? 'opacity-65 border-l-[#6B7280]' : ''}`}
                    >
                      <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-dashed border-[#2A3140]">
                        <div>
                          <div className="flex items-center flex-wrap gap-2">
                            <span
                              className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                                isCompleted ? 'bg-[#252A36] text-[#9CA3AF]' : 'bg-[#10B981] text-[#07090C]'
                              }`}
                            >
                              {isCompleted ? 'Agotado' : 'Activo'}
                            </span>
                            {bono.price && (
                              <span className="text-xs font-bold text-[#34D399] tabular-nums">
                                {bono.price}
                              </span>
                            )}
                          </div>
                          <h4 className="text-base font-serif font-bold text-white mt-1.5">{bono.name}</h4>
                          {bono.notes && <p className="text-xs text-[#9CA3AF] mt-0.5">{bono.notes}</p>}
                        </div>

                        <button
                          type="button"
                          onClick={() => handleDeleteBono(bono.id)}
                          className="text-[#6B7280] hover:text-rose-400 p-1 transition-colors cursor-pointer"
                          title="Eliminar bono"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>

                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-xs tabular-nums">
                          <span className="text-[#D1D5DB]">Consumidos: {used}/{total}</span>
                          <span className={`font-bold ${remaining > 0 ? 'text-[#34D399]' : 'text-[#9CA3AF]'}`}>
                            {remaining > 0 ? `Quedan ${remaining}` : 'Completado'}
                          </span>
                        </div>
                        <div className="flex items-center space-x-1.5">
                          {Array.from({ length: total }).map((_, idx) => (
                            <div
                              key={idx}
                              className={`h-3 flex-1 rounded transition-all ${
                                idx < used ? 'bg-[#10B981]' : 'bg-[#0E1117] border border-[#2A3140]'
                              }`}
                            />
                          ))}
                        </div>
                      </div>

                      {!isCompleted && (
                        <div className="pt-1 flex justify-end">
                          <button
                            type="button"
                            onClick={() => handleConsumeBono(bono.id)}
                            className="btn-author text-xs py-2 px-4 cursor-pointer"
                          >
                            <Ticket size={14} />
                            <span>Descontar 1 sesión</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Cronología de Cortes con Miniaturas Inline + Botón Fijar como Foto de Ficha */}
          <div className="flex items-center justify-between pb-2 border-b border-[#262B36]">
            <h2 className="text-lg font-serif font-bold text-white flex items-center">
              <Scissors size={18} className="mr-2 text-[#10B981]" />
              <span>Historial de Cortes</span>
            </h2>
            <button
              type="button"
              onClick={() => setIsNewSessionOpen(true)}
              className="text-xs px-3.5 py-2 rounded-xl bg-[#1C2029] text-[#34D399] hover:bg-[#252A36] border border-[#10B981]/30 font-semibold flex items-center space-x-1.5 cursor-pointer"
            >
              <Plus size={14} />
              <span>Nuevo corte</span>
            </button>
          </div>

          {treatments.length === 0 ? (
            <div className="bg-[#161920] rounded-3xl p-8 text-center space-y-4 border border-[#262B36]">
              <div className="w-12 h-12 rounded-2xl bg-[#10B981]/15 text-[#10B981] flex items-center justify-center mx-auto">
                <Scissors size={22} />
              </div>
              <div>
                <h3 className="text-lg font-serif font-bold text-white">Aún no hay cortes registrados</h3>
                <p className="text-sm text-[#9CA3AF] max-w-sm mx-auto mt-1">
                  Registra el primer corte con sus peines y hazle una foto directamente desde el sillón.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsNewSessionOpen(true)}
                className="btn-author text-sm py-2.5 px-5 mx-auto cursor-pointer"
              >
                <Plus size={15} />
                <span>Registrar primer corte</span>
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {treatments.map((t) => {
                const hasBefore = Boolean(t.photos?.before);
                const hasAfter = Boolean(t.photos?.after);
                return (
                  <div key={t.id} className="bg-[#161920] rounded-3xl p-5 border border-[#262B36] shadow-lg space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#262B36]">
                      <div>
                        <h3 className="text-lg font-serif font-bold text-white">{t.name}</h3>
                        <p className="text-xs text-[#9CA3AF] tabular-nums">
                          {t.date}
                          {t.barber ? ` · ${t.barber}` : ''}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openPhotoSelector(t.id, 'before')}
                          className={`px-3 py-1.5 rounded-xl text-xs font-semibold border flex items-center gap-1.5 cursor-pointer transition-all ${
                            hasBefore
                              ? 'bg-[#10B981]/15 text-[#34D399] border-[#10B981]/40'
                              : 'bg-[#1C2029] text-[#D1D5DB] border-[#262B36] hover:border-[#10B981]/40'
                          }`}
                        >
                          <Camera size={13} />
                          <span>{hasBefore ? 'Cambiar Antes' : 'Foto Antes'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => openPhotoSelector(t.id, 'after')}
                          className={`px-3 py-1.5 rounded-xl text-xs font-semibold border flex items-center gap-1.5 cursor-pointer transition-all ${
                            hasAfter
                              ? 'bg-[#10B981]/15 text-[#34D399] border-[#10B981]/40'
                              : 'bg-[#1C2029] text-[#34D399] border-[#262B36] hover:border-[#10B981]/40'
                          }`}
                        >
                          <Camera size={13} />
                          <span>{hasAfter ? 'Cambiar Después' : 'Foto Después'}</span>
                        </button>

                        {(hasBefore || hasAfter) && (
                          <button
                            type="button"
                            onClick={() => handleOpenExportCard(t)}
                            className="px-3 py-1.5 rounded-xl text-xs font-bold bg-[#10B981] hover:bg-[#34D399] text-[#07090C] flex items-center gap-1.5 cursor-pointer"
                          >
                            <Share2 size={13} />
                            <span>Tarjeta 9:16</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Miniaturas inline visibles directamente en la pestaña principal */}
                    {(hasBefore || hasAfter) && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        {hasBefore && (
                          <div className="space-y-1.5">
                            <div className="relative rounded-xl overflow-hidden border border-[#262B36] aspect-[4/3] bg-[#0E1117]">
                              <img src={t.photos.before} alt="Antes" className="w-full h-full object-cover" />
                              <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-black/75 text-white text-xs font-semibold">
                                Antes
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleSetAsPortrait(t.photos.before)}
                              className="w-full py-1.5 px-2 rounded-lg bg-[#1C2029] hover:bg-[#10B981]/20 border border-[#262B36] hover:border-[#10B981]/50 text-xs font-semibold text-[#D1D5DB] hover:text-[#34D399] flex items-center justify-center gap-1 cursor-pointer"
                            >
                              <Star size={12} />
                              <span>Fijar como foto de ficha</span>
                            </button>
                          </div>
                        )}
                        {hasAfter && (
                          <div className="space-y-1.5">
                            <div className="relative rounded-xl overflow-hidden border border-[#10B981]/50 aspect-[4/3] bg-[#0E1117]">
                              <img src={t.photos.after} alt="Después" className="w-full h-full object-cover" />
                              <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-[#10B981] text-[#07090C] text-xs font-bold">
                                Después
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleSetAsPortrait(t.photos.after)}
                              className="w-full py-1.5 px-2 rounded-lg bg-[#10B981]/15 hover:bg-[#10B981] border border-[#10B981]/40 text-xs font-semibold text-[#34D399] hover:text-[#07090C] flex items-center justify-center gap-1 cursor-pointer transition-colors"
                            >
                              <Star size={12} />
                              <span>Fijar como foto de ficha</span>
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {t.formula && (
                      <div className="p-3.5 rounded-2xl bg-[#14171D] border border-[#10B981]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex-1">
                          <span className="text-xs font-semibold text-[#34D399] block mb-0.5">
                            Peines / Receta:
                          </span>
                          <p className="text-sm text-white font-medium">{t.formula}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopyFormula(t.formula, t.name)}
                          className="self-start sm:self-auto px-3 py-1.5 rounded-xl bg-[#1C2029] border border-[#10B981]/40 hover:bg-[#10B981] hover:text-[#090B0E] text-[#34D399] text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0 transition-all"
                        >
                          <Copy size={12} />
                          <span>Repetir</span>
                        </button>
                      </div>
                    )}

                    {t.notes && (
                      <p className="text-sm text-[#D1D5DB] bg-[#1C2029] p-3.5 rounded-2xl border border-[#262B36]">
                        {t.notes}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* PESTAÑA 2: GALERÍA ANTES / DESPUÉS + FIJAR FOTO + TARJETA 9:16 PNG */}
      {activeProfileTab === 'gallery' && (
        <div className="space-y-5 animate-in fade-in duration-200">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#262B36]">
            <div>
              <h2 className="text-lg font-serif font-bold text-white flex items-center">
                <Camera size={18} className="mr-2 text-[#10B981]" />
                <span>Galería Antes / Después</span>
              </h2>
              <p className="text-xs text-[#9CA3AF] tabular-nums">
                {allClientPhotos.length} fotos guardadas en la ficha de {client.name}
              </p>
            </div>
          </div>

          <div
            className={`p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3 ${
              client.consent?.permissions?.photosMarketing
                ? 'bg-[#10B981]/10 border-[#10B981]/40 text-[#34D399]'
                : 'bg-[#F59E0B]/10 border-[#F59E0B]/40 text-[#FBBF24]'
            }`}
          >
            <div className="flex items-center space-x-3 text-xs">
              <ShieldCheck size={20} className="shrink-0" />
              <div>
                <strong className="block text-sm text-white">
                  {client.consent?.permissions?.photosMarketing
                    ? 'Publicación en Instagram / TikTok autorizada'
                    : 'Solo uso interno en ficha (sin permiso de redes)'}
                </strong>
                <span className="text-[#D1D5DB]">
                  {client.consent?.permissions?.photosMarketing
                    ? 'El cliente firmó el permiso para publicar su cambio de look.'
                    : 'Solicita la firma RGPD antes de compartir en redes sociales.'}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setConsentModalTab('form');
                setIsConsentModalOpen(true);
              }}
              className="text-xs font-semibold px-3 py-1.5 rounded-xl bg-[#161920] border border-current cursor-pointer"
            >
              Ver firma
            </button>
          </div>

          {treatments.filter((t) => t.photos?.before || t.photos?.after).length === 0 ? (
            <div className="bg-[#161920] rounded-3xl p-8 text-center space-y-4 border border-[#262B36]">
              <div className="w-12 h-12 rounded-2xl bg-[#10B981]/15 text-[#10B981] flex items-center justify-center mx-auto">
                <Camera size={22} />
              </div>
              <h3 className="text-lg font-serif font-bold text-white">Aún no hay fotos de cortes</h3>
              <p className="text-sm text-[#9CA3AF] max-w-sm mx-auto">
                Sube la foto del Antes o Después en cualquier corte para compararlo o descargar una tarjeta 9:16 PNG.
              </p>
              <button
                type="button"
                onClick={() => {
                  if (treatments[0]) {
                    openPhotoSelector(treatments[0].id, 'after');
                  } else {
                    setIsNewSessionOpen(true);
                  }
                }}
                className="btn-author text-sm py-2.5 px-5 mx-auto cursor-pointer"
              >
                <Camera size={15} />
                <span>Subir primera foto</span>
              </button>
            </div>
          ) : (
            <div className="space-y-5">
              {treatments
                .filter((t) => t.photos?.before || t.photos?.after)
                .map((t) => (
                  <div key={t.id} className="bg-[#161920] rounded-3xl p-5 border border-[#262B36] shadow-xl space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#262B36]">
                      <div>
                        <h4 className="text-base font-serif font-bold text-white">{t.name}</h4>
                        <p className="text-xs text-[#34D399] tabular-nums">
                          {t.date}
                          {t.formula ? ` · ${t.formula}` : ''}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {t.photos?.after && (
                          <button
                            type="button"
                            onClick={() => handleSetAsPortrait(t.photos.after)}
                            className="px-3 py-2 rounded-xl bg-[#1C2029] hover:bg-[#10B981]/20 border border-[#10B981]/40 text-xs font-semibold text-[#34D399] flex items-center gap-1.5 cursor-pointer"
                          >
                            <Star size={13} />
                            <span>Fijar como foto de ficha</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleOpenExportCard(t)}
                          className="px-3.5 py-2 rounded-xl bg-[#10B981] hover:bg-[#34D399] text-[#07090C] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Download size={13} />
                          <span>Exportar PNG 9:16</span>
                        </button>
                      </div>
                    </div>

                    {t.photos?.before && t.photos?.after ? (
                      <PhotoCompare before={t.photos.before} after={t.photos.after} />
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {t.photos?.before && (
                          <div className="space-y-2">
                            <div className="relative rounded-2xl overflow-hidden border border-[#262B36]">
                              <span className="absolute top-3 left-3 bg-[#0F1115]/85 text-white text-xs font-semibold px-3 py-1 rounded-lg">
                                Antes
                              </span>
                              <img src={t.photos.before} alt="Antes" className="w-full h-64 object-cover" />
                            </div>
                            <button
                              type="button"
                              onClick={() => handleSetAsPortrait(t.photos.before)}
                              className="w-full py-2 rounded-xl bg-[#1C2029] border border-[#262B36] text-xs font-semibold text-[#D1D5DB] hover:text-[#34D399] flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <Star size={13} />
                              <span>Fijar como foto de ficha</span>
                            </button>
                          </div>
                        )}
                        {t.photos?.after && (
                          <div className="relative rounded-2xl overflow-hidden border border-[#262B36]">
                            <span className="absolute top-3 right-3 bg-[#10B981] text-[#090B0E] text-xs font-bold px-3 py-1 rounded-lg">
                              Después
                            </span>
                            <img src={t.photos.after} alt="Después" className="w-full h-64 object-cover" />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
            </div>
          )}
        </div>
      )}

      {/* PESTAÑA 3: PRIVACIDAD, NOTAS Y DERECHOS ARSOPOL */}
      {activeProfileTab === 'rgpd' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 animate-in fade-in duration-200">
          <div className="bg-[#161920] rounded-3xl p-5 border-l-4 border-l-[#F59E0B] border border-[#262B36] shadow-lg space-y-2.5">
            <div className="flex items-center space-x-2 text-[#FBBF24]">
              <ShieldAlert size={18} />
              <h3 className="text-sm font-bold text-[#FBBF24]">Piel sensible o avisos</h3>
            </div>
            <p className="text-sm text-[#E5E7EB] leading-relaxed bg-[#14171D] p-4 rounded-2xl border border-[#262B36]">
              {client.allergies || 'Sin sensibilidades reportadas.'}
            </p>
          </div>

          <div className="bg-[#161920] rounded-3xl p-5 border-l-4 border-l-[#10B981] border border-[#262B36] shadow-lg space-y-2.5">
            <div className="flex items-center space-x-2 text-[#34D399]">
              <Heart size={18} />
              <h3 className="text-sm font-bold text-[#34D399]">Notas y preferencias</h3>
            </div>
            <p className="text-sm text-[#E5E7EB] leading-relaxed bg-[#14171D] p-4 rounded-2xl border border-[#262B36]">
              {client.notes || 'Sin notas personales anotadas.'}
            </p>
          </div>

          {/* Consentimiento RGPD */}
          <div className="bg-[#161920] rounded-3xl p-5 border border-[#262B36] shadow-lg space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2 text-[#10B981]">
                <ShieldCheck size={19} />
                <h3 className="text-sm font-bold text-white">Permisos RGPD e Imagen</h3>
              </div>
              <span
                className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${
                  client.consent?.signed ? 'bg-[#10B981]/15 text-[#34D399]' : 'bg-[#F59E0B]/15 text-[#FBBF24]'
                }`}
              >
                {client.consent?.signed ? 'Firmado' : 'Pendiente'}
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-[#14171D] border border-[#262B36] text-xs space-y-2">
              <div className="flex justify-between border-b border-[#262B36] pb-1.5">
                <span className="text-[#9CA3AF]">Fecha de firma:</span>
                <strong className="text-white tabular-nums">{client.consent?.formattedDate || 'Pendiente'}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-[#9CA3AF]">1. Ficha técnica:</span>
                <span className={client.consent?.permissions?.treatment ? 'text-[#34D399] font-semibold' : 'text-[#6B7280]'}>
                  {client.consent?.permissions?.treatment ? 'Autorizado' : 'Pendiente'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#9CA3AF]">2. Fotos internas en ficha:</span>
                <span className={client.consent?.permissions?.photosPrivate ? 'text-[#34D399] font-semibold' : 'text-[#6B7280]'}>
                  {client.consent?.permissions?.photosPrivate ? 'Autorizado' : 'No'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#9CA3AF]">3. Redes sociales:</span>
                <span className={client.consent?.permissions?.photosMarketing ? 'text-[#34D399] font-semibold' : 'text-[#6B7280]'}>
                  {client.consent?.permissions?.photosMarketing ? 'Autorizado' : 'No'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#9CA3AF]">4. Avisos WhatsApp:</span>
                <span className={client.consent?.permissions?.communications ? 'text-[#34D399] font-semibold' : 'text-[#6B7280]'}>
                  {client.consent?.permissions?.communications ? 'Autorizado' : 'No'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  setConsentModalTab('form');
                  setIsConsentModalOpen(true);
                }}
                className="py-2.5 px-3 rounded-xl border border-[#262B36] bg-[#1C2029] text-white hover:border-[#10B981]/50 text-xs font-semibold flex items-center justify-center space-x-1.5 cursor-pointer"
              >
                <PenTool size={13} className="text-[#10B981]" />
                <span>{client.consent?.signed ? 'Editar firma' : 'Firmar RGPD'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setConsentModalTab('document');
                  setIsConsentModalOpen(true);
                }}
                className="py-2.5 px-3 rounded-xl bg-[#10B981] text-[#090B0E] hover:bg-[#34D399] text-xs font-bold flex items-center justify-center space-x-1.5 cursor-pointer"
              >
                <FileText size={13} />
                <span>Ver certificado</span>
              </button>
            </div>
          </div>

          {/* Derechos ARSOPOL + Borrar Ficha (seguro, fuera del grid) */}
          <div
            data-testid="arsopol-panel"
            className="bg-[#161920] rounded-3xl p-5 border border-[#262B36] shadow-lg space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#34D399] flex items-center gap-1.5">
                <ShieldCheck size={16} />
                <span>Privacidad &amp; Derechos ARSOPOL</span>
              </h3>
              <span className="text-xs text-[#9CA3AF]">Art. 15–21 RGPD</span>
            </div>

            {arsopolNotice && (
              <div className="p-3 rounded-xl bg-[#10B981]/15 border border-[#10B981]/40 text-[#34D399] text-xs font-semibold flex items-center gap-2">
                <CheckCircle2 size={14} className="shrink-0" />
                <span>{arsopolNotice}</span>
              </div>
            )}

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  const safeSlug =
                    String(client.name || 'cliente')
                      .toLowerCase()
                      .normalize('NFD')
                      .replace(/[\u0300-\u036f]/g, '')
                      .replace(/[^a-z0-9]+/g, '-')
                      .replace(/^-|-$/g, '') || 'cliente';
                  const exportPayload = {
                    legalBasis: 'Art. 20 RGPD — Derecho a la Portabilidad de Datos',
                    exportedAt: new Date().toISOString(),
                    policyVersion: '2026.1',
                    responsible: {
                      shopName: activeShop?.name || 'KUTZ Barber Studio',
                      shopSlug: activeShopSlug || 'kutz-madrid',
                      address: activeShop?.address || '',
                      phone: activeShop?.phone || '',
                    },
                    personalData: {
                      id: client.id,
                      name: client.name,
                      phone: client.phone || '',
                      email: client.email || '',
                      allergies: client.allergies || '',
                      notes: client.notes || '',
                      customFields,
                      lastVisit: client.lastVisit || '',
                    },
                    serviceHistory: treatments,
                    bonos,
                    consent: client.consent || { signed: false },
                  };
                  const blob = new Blob([JSON.stringify(exportPayload, null, 2)], {
                    type: 'application/json;charset=utf-8',
                  });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `${safeSlug}-datos-rgpd.json`;
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                  URL.revokeObjectURL(url);
                  setArsopolNotice(`Portabilidad exportada: ${safeSlug}-datos-rgpd.json`);
                  setTimeout(() => setArsopolNotice(''), 4000);
                }}
                className="w-full py-2.5 px-3 rounded-xl border border-[#262B36] bg-[#1C2029] hover:bg-[#252A36] text-[#34D399] text-xs font-semibold flex items-center justify-center space-x-1.5 transition-all cursor-pointer"
              >
                <Download size={14} />
                <span>Portabilidad: Descargar datos JSON</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const revokedAt = new Date().toISOString();
                  const nextConsent = {
                    ...(client.consent || { signed: false, policyVersion: '2026.1' }),
                    revokedAt,
                    permissions: {
                      ...(client.consent?.permissions || {}),
                      photosMarketing: false,
                      communications: false,
                      whatsappReminders: false,
                    },
                  };
                  updateClientConsent(client.id, nextConsent);
                  setArsopolNotice('Permisos opcionales (Redes y WhatsApp) revocados.');
                  setTimeout(() => setArsopolNotice(''), 4000);
                }}
                className="w-full py-2.5 px-3 rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 hover:bg-[#F59E0B]/20 text-[#FBBF24] text-xs font-semibold flex items-center justify-center space-x-1.5 transition-all cursor-pointer"
              >
                <ShieldAlert size={14} />
                <span>Revocar permisos opcionales (Redes y WhatsApp)</span>
              </button>

              {!isConfirmDeleteOpen ? (
                <button
                  type="button"
                  onClick={() => setIsConfirmDeleteOpen(true)}
                  className="w-full py-2.5 px-3 rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 hover:bg-[#EF4444]/20 text-[#FCA5A5] text-xs font-semibold flex items-center justify-center space-x-1.5 transition-all cursor-pointer"
                >
                  <Trash2 size={14} />
                  <span>Derecho de Supresión (Borrar ficha)</span>
                </button>
              ) : (
                <div className="p-3.5 rounded-xl bg-[#EF4444]/15 border border-[#EF4444]/60 space-y-2.5">
                  <p className="text-xs text-[#FECACA] leading-snug">
                    <strong>Confirmación (Art. 17 RGPD):</strong> Se eliminarán permanentemente los datos, historial y firma de <strong>{client.name}</strong>.
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsConfirmDeleteOpen(false)}
                      className="flex-1 py-2 px-3 rounded-lg bg-[#1C2029] text-[#D1D5DB] text-xs font-semibold cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        deleteClient(client.id);
                        navigate('/clients');
                      }}
                      className="flex-1 py-2 px-3 rounded-lg bg-[#EF4444] hover:bg-[#DC2626] text-white text-xs font-bold cursor-pointer"
                    >
                      Confirmar borrado
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL 1: Selector de Fuente de Foto (Cámara vs Galería + toggle Foto de Ficha) */}
      {isPhotoPickerOpen && (
        <div className="fixed inset-0 bg-[#090B0E]/82 backdrop-blur-md z-50 flex items-center justify-center p-4">
          <div className="bg-[#161920] rounded-3xl border border-[#262B36] shadow-2xl w-full max-w-sm overflow-hidden p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#262B36]">
              <div>
                <h3 className="text-lg font-serif font-bold text-white">
                  {activeUpload.mode === 'portrait'
                    ? 'Foto de ficha del cliente'
                    : `Foto "${activeUpload.type === 'before' ? 'Antes' : 'Después'}"`}
                </h3>
                <p className="text-xs text-[#9CA3AF]">Elige cámara o galería del móvil</p>
              </div>
              <button
                type="button"
                onClick={() => setIsPhotoPickerOpen(false)}
                className="w-8 h-8 rounded-lg bg-[#1C2029] flex items-center justify-center text-[#9CA3AF] hover:text-white cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {activeUpload.mode === 'treatment' && activeUpload.type === 'after' && (
              <label className="flex items-center gap-2.5 p-3 rounded-xl bg-[#10B981]/10 border border-[#10B981]/35 text-xs text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={usePhotoAsPortrait}
                  onChange={(e) => setUsePhotoAsPortrait(e.target.checked)}
                  className="accent-[#10B981] w-4 h-4 rounded cursor-pointer"
                />
                <span className="font-semibold">Usar también como foto de ficha</span>
              </label>
            )}

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                className="w-full p-4 rounded-2xl border border-[#262B36] hover:border-[#10B981] bg-[#1C2029] transition-all flex items-center space-x-3.5 text-left cursor-pointer"
              >
                <div className="w-10 h-10 rounded-xl bg-[#10B981]/15 text-[#10B981] flex items-center justify-center shrink-0">
                  <Camera size={20} />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-white">Abrir cámara ahora</h4>
                  <p className="text-xs text-[#9CA3AF]">Hacer foto directa en el sillón</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => galleryInputRef.current?.click()}
                className="w-full p-4 rounded-2xl border border-[#262B36] hover:border-[#10B981] bg-[#1C2029] transition-all flex items-center space-x-3.5 text-left cursor-pointer"
              >
                <div className="w-10 h-10 rounded-xl bg-[#10B981]/15 text-[#34D399] flex items-center justify-center shrink-0">
                  <ImageIcon size={20} />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-white">Elegir de la galería</h4>
                  <p className="text-xs text-[#9CA3AF]">Subir foto ya guardada</p>
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: Registrar Corte Simplificado con Cámara Directa Integrada */}
      {isNewSessionOpen && (
        <div className="fixed inset-0 bg-[#090B0E]/82 backdrop-blur-md z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-[#161920] rounded-t-3xl sm:rounded-3xl border border-[#262B36] shadow-2xl w-full max-w-lg max-h-[92vh] overflow-y-auto">
            <div className="p-5 border-b border-[#262B36] flex justify-between items-center bg-[#14171D] sticky top-0 z-10">
              <div>
                <h3 className="text-xl font-serif font-bold text-white">Registrar Corte</h3>
                <p className="text-xs text-[#9CA3AF]">{client.name}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (isListening) stopVoiceDictation();
                  setSpeechError(null);
                  setIsNewSessionOpen(false);
                }}
                className="w-9 h-9 rounded-xl bg-[#1C2029] border border-[#262B36] text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X size={17} />
              </button>
            </div>

            <form onSubmit={handleCreateSession} className="p-5 space-y-4">
              {/* 1. Servicio rápido */}
              <div className="space-y-2">
                <label className="block text-sm font-bold text-white">Servicio *</label>
                <div className="flex flex-wrap gap-1.5">
                  {quickServiceOptions.map((qt) => (
                    <button
                      key={qt}
                      type="button"
                      onClick={() => setSessionForm((prev) => ({ ...prev, name: qt }))}
                      className={`text-xs px-3 py-1.5 rounded-xl border transition-all cursor-pointer font-semibold ${
                        sessionForm.name === qt
                          ? 'bg-[#10B981] text-[#090B0E] border-[#10B981]'
                          : 'bg-[#1C2029] text-[#D1D5DB] border-[#262B36] hover:border-[#10B981]/50'
                      }`}
                    >
                      {qt}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  required
                  value={sessionForm.name}
                  onChange={(e) => setSessionForm({ ...sessionForm, name: e.target.value })}
                  className="w-full px-4 py-3 bg-[#1C2029] border border-[#262B36] rounded-xl text-sm text-white placeholder-[#6B7280] focus:outline-none focus:border-[#10B981]"
                  placeholder="Ej. Skin Fade + Barba"
                />
              </div>

              {/* 2. Peines / Receta */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="block text-sm font-bold text-white">Peines / Receta</label>
                  {realUsualCut && (
                    <button
                      type="button"
                      onClick={() => setSessionForm((prev) => ({ ...prev, formula: realUsualCut }))}
                      className="text-xs font-semibold text-[#34D399] hover:underline cursor-pointer"
                    >
                      Copiar última receta
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  value={sessionForm.formula}
                  onChange={(e) => setSessionForm({ ...sessionForm, formula: e.target.value })}
                  className="w-full px-4 py-2.5 bg-[#1C2029] border border-[#262B36] rounded-xl text-sm font-mono text-[#34D399] placeholder-[#6B7280] focus:outline-none focus:border-[#10B981]"
                  placeholder="Ej. #000 Shaver · #0.5 · #1.5 · Tijera arriba"
                />
                <div className="flex flex-wrap gap-1.5">
                  {COMPACT_GUARDS.map((guard) => (
                    <button
                      key={guard}
                      type="button"
                      onClick={() => handleAppendGuard(guard)}
                      className="text-xs font-mono px-2.5 py-1 rounded-lg bg-[#14171D] border border-[#262B36] hover:border-[#10B981] text-[#D1D5DB] hover:text-[#34D399] cursor-pointer"
                    >
                      + {guard}
                    </button>
                  ))}
                </div>
              </div>

              {/* 3. Foto directa del corte (Cámara / Galería) */}
              <div className="p-3.5 rounded-2xl bg-[#11141B] border border-[#262B36] space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-white flex items-center gap-1.5">
                    <Camera size={15} className="text-[#10B981]" />
                    <span>Foto del corte (opcional)</span>
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1.5">
                    {sessionForm.beforePhoto ? (
                      <div className="relative rounded-xl overflow-hidden aspect-[4/3] border border-[#262B36]">
                        <img src={sessionForm.beforePhoto} alt="Antes" className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => setSessionForm((p) => ({ ...p, beforePhoto: '' }))}
                          className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/75 text-white flex items-center justify-center cursor-pointer"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setSessionPhotoTarget('before');
                          sessionCameraRef.current?.click();
                        }}
                        className="w-full py-3 px-2 rounded-xl bg-[#1C2029] hover:border-[#10B981] border border-[#262B36] text-xs font-semibold text-[#D1D5DB] flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Camera size={14} />
                        <span>Cámara Antes</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setSessionPhotoTarget('before');
                        sessionGalleryRef.current?.click();
                      }}
                      className="w-full text-xs text-[#9CA3AF] hover:text-white cursor-pointer"
                    >
                      Galería Antes
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    {sessionForm.afterPhoto ? (
                      <div className="relative rounded-xl overflow-hidden aspect-[4/3] border border-[#10B981]/60">
                        <img src={sessionForm.afterPhoto} alt="Después" className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => setSessionForm((p) => ({ ...p, afterPhoto: '' }))}
                          className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/75 text-white flex items-center justify-center cursor-pointer"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setSessionPhotoTarget('after');
                          sessionCameraRef.current?.click();
                        }}
                        className="w-full py-3 px-2 rounded-xl bg-[#10B981]/15 hover:bg-[#10B981]/25 border border-[#10B981]/40 text-xs font-bold text-[#34D399] flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Camera size={14} />
                        <span>Cámara Después</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setSessionPhotoTarget('after');
                        sessionGalleryRef.current?.click();
                      }}
                      className="w-full text-xs text-[#9CA3AF] hover:text-white cursor-pointer"
                    >
                      Galería Después
                    </button>
                  </div>
                </div>

                {sessionForm.afterPhoto && (
                  <label className="flex items-center gap-2 text-xs text-[#D1D5DB] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={sessionForm.setAfterAsPortrait}
                      onChange={(e) =>
                        setSessionForm((p) => ({ ...p, setAfterAsPortrait: e.target.checked }))
                      }
                      className="accent-[#10B981] w-4 h-4 rounded cursor-pointer"
                    />
                    <span>Usar también como foto de ficha</span>
                  </label>
                )}
              </div>

              {/* 4. Nota breve + Dictado por voz */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-sm font-bold text-white">Nota breve (opcional)</label>
                  <button
                    type="button"
                    onClick={toggleVoiceDictation}
                    className={`inline-flex items-center space-x-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      isListening
                        ? 'bg-rose-500/20 text-rose-400 border border-rose-500/40'
                        : 'bg-[#1C2029] text-[#34D399] border border-[#262B36] hover:border-[#10B981]'
                    }`}
                  >
                    <Mic size={13} className={isListening ? 'animate-pulse text-rose-400' : 'text-[#10B981]'} />
                    <span>{isListening ? 'Detener voz' : 'Dictar voz'}</span>
                  </button>
                </div>

                {speechError && (
                  <div className="mb-2 p-2.5 bg-[#F59E0B]/10 border border-[#F59E0B]/30 rounded-xl text-xs text-[#FBBF24]">
                    {speechError}
                  </div>
                )}

                <input
                  type="text"
                  value={sessionForm.notes}
                  onChange={(e) => setSessionForm({ ...sessionForm, notes: e.target.value })}
                  className="w-full px-4 py-2.5 bg-[#1C2029] border border-[#262B36] rounded-xl text-sm text-white placeholder-[#6B7280] focus:outline-none focus:border-[#10B981]"
                  placeholder="Ej. Remolino controlado, acabado mate..."
                />
              </div>

              <div className="pt-3 flex justify-end space-x-3 border-t border-[#262B36]">
                <button
                  type="button"
                  onClick={() => {
                    if (isListening) stopVoiceDictation();
                    setSpeechError(null);
                    setIsNewSessionOpen(false);
                  }}
                  className="px-4 py-2.5 text-sm font-semibold text-[#9CA3AF] hover:text-white cursor-pointer"
                >
                  Cancelar
                </button>
                <button type="submit" className="btn-author text-sm py-2.5 px-6 cursor-pointer">
                  Guardar corte
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: Editar Cliente (4 Cosas) */}
      <ClientModal
        isOpen={isEditClientOpen}
        onClose={() => setIsEditClientOpen(false)}
        initialClient={client}
        onSubmit={(patch) => {
          updateClient(client.id, patch);
          setIsEditClientOpen(false);
          showToast('Datos del cliente actualizados.');
        }}
      />

      {/* MODAL 4: Consentimiento RGPD */}
      <RGPDConsentModal
        isOpen={isConsentModalOpen}
        onClose={() => setIsConsentModalOpen(false)}
        client={client}
        onSaveConsent={updateClientConsent}
        initialTab={consentModalTab}
      />

      {/* MODAL 5: Nuevo Bono VIP */}
      {isNewBonoModalOpen && (
        <div className="fixed inset-0 bg-[#090B0E]/82 backdrop-blur-md z-50 flex items-center justify-center p-4">
          <div className="bg-[#161920] rounded-3xl border border-[#262B36] shadow-2xl w-full max-w-md overflow-hidden">
            <div className="p-5 border-b border-[#262B36] flex justify-between items-center bg-[#14171D]">
              <h3 className="text-lg font-serif font-bold text-white">Nuevo Bono VIP</h3>
              <button
                type="button"
                onClick={() => setIsNewBonoModalOpen(false)}
                className="w-8 h-8 rounded-xl bg-[#1C2029] border border-[#262B36] text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X size={17} />
              </button>
            </div>

            <form onSubmit={handleCreateBono} className="p-5 space-y-4">
              <div className="flex flex-wrap gap-1.5">
                {[
                  { name: 'Bono 4 Cortes Skin Fade', sessions: 4, price: '70€' },
                  { name: 'Bono 4 Cortes + Barba', sessions: 4, price: '105€' },
                  { name: 'Pack 5 Perfilados Barba', sessions: 5, price: '65€' },
                ].map((preset) => (
                  <button
                    key={preset.name}
                    type="button"
                    onClick={() =>
                      setBonoForm({
                        name: preset.name,
                        totalSessions: preset.sessions,
                        price: preset.price,
                        notes: '',
                      })
                    }
                    className="text-xs px-3 py-1.5 rounded-xl bg-[#1C2029] border border-[#262B36] hover:border-[#10B981] text-[#D1D5DB] cursor-pointer"
                  >
                    + {preset.name}
                  </button>
                ))}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">Nombre del bono *</label>
                <input
                  type="text"
                  required
                  value={bonoForm.name}
                  onChange={(e) => setBonoForm({ ...bonoForm, name: e.target.value })}
                  className="w-full px-3.5 py-2.5 bg-[#1C2029] border border-[#262B36] rounded-xl text-sm text-white"
                  placeholder="Ej. Bono 4 Cortes VIP"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">Sesiones</label>
                  <input
                    type="number"
                    min="1"
                    max="20"
                    value={bonoForm.totalSessions}
                    onChange={(e) => setBonoForm({ ...bonoForm, totalSessions: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-[#1C2029] border border-[#262B36] rounded-xl text-sm text-white tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">Precio</label>
                  <input
                    type="text"
                    value={bonoForm.price}
                    onChange={(e) => setBonoForm({ ...bonoForm, price: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-[#1C2029] border border-[#262B36] rounded-xl text-sm text-white tabular-nums"
                    placeholder="Ej. 70€"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2.5 pt-2 border-t border-[#262B36]">
                <button
                  type="button"
                  onClick={() => setIsNewBonoModalOpen(false)}
                  className="px-4 py-2 text-sm text-[#9CA3AF] hover:text-white cursor-pointer"
                >
                  Cancelar
                </button>
                <button type="submit" className="btn-author text-sm py-2 px-5 cursor-pointer">
                  Crear bono
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 6: Exportador real 9:16 Antes/Después PNG */}
      <ReelStudioModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        client={client}
        treatment={exportTreatment}
      />

      {/* MODAL 7: Confirmación visible para Eliminar Cliente (Art. 17 RGPD) */}
      {isConfirmDeleteOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            onClick={() => setIsConfirmDeleteOpen(false)}
            className="fixed inset-0 z-[95] bg-[#07090C]/80 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <div
              data-testid="delete-client-confirm-modal"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md bg-[#161920] border border-red-500/40 rounded-3xl p-6 shadow-2xl space-y-4"
            >
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-red-500/15 border border-red-500/40 text-red-400 flex items-center justify-center shrink-0">
                  <Trash2 size={20} />
                </div>
                <div>
                  <h3 className="text-lg font-serif font-bold text-white">Eliminar cliente</h3>
                  <p className="text-xs text-[#9CA3AF]">Borrado definitivo (Art. 17 RGPD)</p>
                </div>
              </div>

              <p className="text-sm text-[#D1D5DB] leading-relaxed">
                ¿Seguro que quieres eliminar a <strong className="text-white">{client.name}</strong>? Se borrarán permanentemente su ficha, historial de cortes, fotos y firma.
              </p>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#262B36]">
                <button
                  type="button"
                  onClick={() => setIsConfirmDeleteOpen(false)}
                  className="px-4 py-2.5 rounded-xl bg-[#1C2029] hover:bg-[#252A36] border border-[#262B36] text-sm font-semibold text-[#D1D5DB] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  data-testid="confirm-delete-client-btn"
                  onClick={() => {
                    soundFx.playClick();
                    deleteClient(client.id);
                    setIsConfirmDeleteOpen(false);
                    navigate('/clients');
                  }}
                  className="px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 size={15} />
                  <span>Sí, eliminar</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

export default ClientProfile;
