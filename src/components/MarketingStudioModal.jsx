import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Share2,
  Download,
  Copy,
  Check,
  Sparkles,
  Camera,
  Ticket,
  Clock,
  ShieldCheck,
  ShieldAlert,
  Upload,
  Trash2,
  Globe,
  Link2,
} from 'lucide-react';
import { useShop } from '../context/ShopContext';
import { useClients } from '../context/ClientContext';
import { compressImage } from '../lib/imageUtils';
import {
  MARKETING_RATIOS,
  MARKETING_TEMPLATES,
  BARBER_BONO_PRESETS,
  BARBER_SLOT_PRESETS,
  getClientMarketingPhotos,
  buildMarketingCaption,
  buildPromoBookingLink,
  renderMarketingPosterCanvas,
  shareOrDownloadMarketingPoster,
} from '../lib/marketingStudioUtils';
import { soundFx } from '../lib/soundFx';

const TEMPLATE_ICONS = {
  before_after: Camera,
  bono_promo: Ticket,
  free_slot: Clock,
};

export default function MarketingStudioModal({ isOpen, onClose }) {
  const { activeShop, activeShopSlug, updateShopScheduleAndServices } = useShop();
  const { clients } = useClients();

  const [templateId, setTemplateId] = useState('bono_promo');
  const [ratioId, setRatioId] = useState('story');
  const [selectedClientId, setSelectedClientId] = useState('');

  // Estado editable por plantilla
  const [beforeUrl, setBeforeUrl] = useState('');
  const [afterUrl, setAfterUrl] = useState('');
  const [baService, setBaService] = useState('Skin Fade & Barba Ritual');
  const [baDetail, setBaDetail] = useState('Degradado limpio al 0 + perfilado a navaja');

  const [bonoTitle, setBonoTitle] = useState(BARBER_BONO_PRESETS[0].title);
  const [bonoPrice, setBonoPrice] = useState(BARBER_BONO_PRESETS[0].price);
  const [bonoDetail, setBonoDetail] = useState(BARBER_BONO_PRESETS[0].detail);
  const [bonoCta, setBonoCta] = useState(BARBER_BONO_PRESETS[0].cta);
  const [promoImageUrl, setPromoImageUrl] = useState('');
  const [promoServiceId, setPromoServiceId] = useState('');
  const [isPublishingPromo, setIsPublishingPromo] = useState(false);
  const [copiedPromoId, setCopiedPromoId] = useState('');

  const [slotLabel, setSlotLabel] = useState(BARBER_SLOT_PRESETS[0].slotLabel);
  const [slotService, setSlotService] = useState(BARBER_SLOT_PRESETS[0].serviceName);
  const [slotNote, setSlotNote] = useState(BARBER_SLOT_PRESETS[0].note);

  const [previewResult, setPreviewResult] = useState(null);
  const [isRendering, setIsRendering] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [copiedCaption, setCopiedCaption] = useState(false);

  const beforeInputRef = useRef(null);
  const afterInputRef = useRef(null);
  const promoInputRef = useRef(null);

  const publishedPromos = useMemo(
    () => (Array.isArray(activeShop?.marketingPromos) ? activeShop.marketingPromos.filter((p) => p && p.active !== false) : []),
    [activeShop?.marketingPromos]
  );
  const shopServices = useMemo(
    () => (Array.isArray(activeShop?.services) ? activeShop.services : []),
    [activeShop?.services]
  );

  const clientsWithPhotos = useMemo(() => {
    return (Array.isArray(clients) ? clients : [])
      .map((client) => ({ client, media: getClientMarketingPhotos(client) }))
      .filter((entry) => entry.media.hasAnyPhoto);
  }, [clients]);

  const selectedClientEntry = useMemo(
    () => clientsWithPhotos.find((entry) => entry.client.id === selectedClientId) || null,
    [clientsWithPhotos, selectedClientId]
  );

  // Preseleccionar el primer cliente con foto al abrir si no hay fotos manuales
  useEffect(() => {
    if (!isOpen) return;
    if (!beforeUrl && !afterUrl && clientsWithPhotos.length > 0 && !selectedClientId) {
      const first = clientsWithPhotos[0];
      setSelectedClientId(first.client.id);
      setBeforeUrl(first.media.beforeUrl);
      setAfterUrl(first.media.afterUrl);
      if (first.media.serviceName) setBaService(first.media.serviceName);
      if (first.media.formula) setBaDetail(first.media.formula);
    }
  }, [isOpen, clientsWithPhotos, beforeUrl, afterUrl, selectedClientId]);

  const activeData = useMemo(() => {
    if (templateId === 'before_after') {
      return {
        beforeUrl,
        afterUrl,
        serviceName: baService,
        detail: baDetail,
      };
    }
    if (templateId === 'bono_promo') {
      return {
        title: bonoTitle,
        price: bonoPrice,
        detail: bonoDetail,
        cta: bonoCta,
        promoImageUrl,
      };
    }
    return {
      slotLabel,
      serviceName: slotService,
      note: slotNote,
    };
  }, [
    templateId,
    beforeUrl,
    afterUrl,
    baService,
    baDetail,
    bonoTitle,
    bonoPrice,
    bonoDetail,
    bonoCta,
    promoImageUrl,
    slotLabel,
    slotService,
    slotNote,
  ]);

  const captionText = useMemo(
    () =>
      buildMarketingCaption({
        templateId,
        shop: activeShop,
        shopSlug: activeShopSlug,
        data: activeData,
      }),
    [templateId, activeShop, activeShopSlug, activeData]
  );

  // Renderizado en vivo del Canvas HD con debounce suave
  useEffect(() => {
    if (!isOpen) return undefined;
    let cancelled = false;
    setIsRendering(true);

    const timer = setTimeout(async () => {
      try {
        const rendered = await renderMarketingPosterCanvas({
          templateId,
          ratioId,
          shop: activeShop,
          shopSlug: activeShopSlug,
          data: activeData,
          includeQr: templateId === 'free_slot',
        });
        if (!cancelled) {
          setPreviewResult(rendered);
          setIsRendering(false);
        }
      } catch {
        if (!cancelled) {
          setIsRendering(false);
        }
      }
    }, 160);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, templateId, ratioId, activeShop, activeShopSlug, activeData]);

  if (!isOpen || typeof document === 'undefined') return null;

  const handleSelectClient = (clientId) => {
    setSelectedClientId(clientId);
    const entry = clientsWithPhotos.find((c) => c.client.id === clientId);
    if (entry) {
      setBeforeUrl(entry.media.beforeUrl);
      setAfterUrl(entry.media.afterUrl);
      if (entry.media.serviceName) setBaService(entry.media.serviceName);
      if (entry.media.formula) setBaDetail(entry.media.formula);
    }
  };

  const handlePhotoUpload = async (file, slot) => {
    if (!file) return;
    try {
      const compressed = await compressImage(file, 960, 960, 0.82);
      if (slot === 'promo') {
        setPromoImageUrl(compressed);
      } else {
        setSelectedClientId('');
        if (slot === 'before') setBeforeUrl(compressed);
        else setAfterUrl(compressed);
      }
      soundFx.playClick();
    } catch {
      setStatusMessage('No se pudo leer la imagen seleccionada.');
    }
  };

  const handlePublishPromoToWeb = async () => {
    const promoPayload =
      templateId === 'free_slot'
        ? {
            title: String(slotService || 'Hueco Libre Hoy').trim(),
            price: String(slotLabel || '').trim(),
            detail: String(slotNote || '').trim(),
            cta: 'Reservar hueco',
            imageUrl: promoImageUrl || '',
          }
        : templateId === 'before_after'
        ? {
            title: String(baService || 'Resultado Destacado').trim(),
            price: String(bonoPrice || 'Promo Look').trim(),
            detail: String(baDetail || '').trim(),
            cta: 'Reservar este look',
            imageUrl: afterUrl || beforeUrl || promoImageUrl || '',
          }
        : {
            title: String(bonoTitle || '').trim(),
            price: String(bonoPrice || '').trim(),
            detail: String(bonoDetail || '').trim(),
            cta: String(bonoCta || 'Picar y reservar').trim(),
            imageUrl: promoImageUrl || '',
          };

    if (!promoPayload.title) {
      setStatusMessage('Escribe un título para tu oferta o promoción antes de publicar.');
      return;
    }
    soundFx.playClick();
    setIsPublishingPromo(true);
    setStatusMessage('');
    try {
      const newPromo = {
        id: `promo-${Date.now()}`,
        ...promoPayload,
        serviceId: promoServiceId || '',
        active: true,
        createdAt: Date.now(),
      };
      const nextList = [newPromo, ...publishedPromos].slice(0, 8);
      const res =
        typeof updateShopScheduleAndServices === 'function'
          ? await updateShopScheduleAndServices({ marketingPromos: nextList })
          : { success: false };
      if (res?.remoteSynced || res?.serverData?.success || res?.action === 'update_shop_schedule') {
        setStatusMessage('¡Publicada en la nube! Tus clientes ya la ven en directo en tu web de reservas.');
      } else if (res?.queued) {
        setStatusMessage('Guardada en este dispositivo. Conéctate o desbloquea el PIN para sincronizarla con tus clientes.');
      } else {
        setStatusMessage('Publicada en tu ficha local. Revisa la conexión para sincronizar con el portal.');
      }
    } catch {
      setStatusMessage('No se pudo publicar la promoción. Inténtalo de nuevo.');
    } finally {
      setIsPublishingPromo(false);
    }
  };

  const handleRemovePublishedPromo = async (promoId) => {
    soundFx.playClick();
    const nextList = publishedPromos.filter((p) => p.id !== promoId);
    if (typeof updateShopScheduleAndServices === 'function') {
      await updateShopScheduleAndServices({ marketingPromos: nextList });
    }
    setStatusMessage('Promoción retirada de tu página de reservas.');
  };

  const handleCopyPromoDirectLink = async (promoId) => {
    soundFx.playClick();
    const link = buildPromoBookingLink(activeShopSlug, promoId);
    try {
      await navigator.clipboard.writeText(link);
      setCopiedPromoId(promoId);
      setTimeout(() => setCopiedPromoId(''), 2000);
    } catch {
      setStatusMessage(link);
    }
  };

  const handleShareOrDownload = async (preferShare) => {
    soundFx.playClick();
    setStatusMessage('');
    try {
      const poster =
        previewResult ||
        (await renderMarketingPosterCanvas({
          templateId,
          ratioId,
          shop: activeShop,
          shopSlug: activeShopSlug,
          data: activeData,
          includeQr: templateId === 'free_slot',
        }));

      const res = await shareOrDownloadMarketingPoster({
        ...poster,
        title: `${activeShop?.name || 'KUTZ Barber'} · Marketing`,
        text: captionText,
        preferShare,
      });

      if (res.shared) {
        setStatusMessage('¡Listo! Cartel enviado al menú nativo de compartir.');
      } else if (res.downloaded) {
        setStatusMessage(`PNG HD guardado (${poster.width}×${poster.height}px).`);
      }
    } catch {
      setStatusMessage('Error al generar la imagen. Inténtalo de nuevo.');
    }
  };

  const handleCopyCaption = async () => {
    soundFx.playClick();
    try {
      await navigator.clipboard.writeText(captionText);
      setCopiedCaption(true);
      setTimeout(() => setCopiedCaption(false), 2200);
    } catch {
      setStatusMessage('Copia el texto manualmente desde tu portapapeles.');
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[90] bg-[#07090C]/85 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        data-testid="marketing-studio-modal"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl bg-[#12161E] border border-[#252B38] rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[94dvh]"
      >
        {/* Cabecera */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-[#252B38] bg-[#161B24] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#10B981]/15 border border-[#10B981]/40 text-[#34D399] flex items-center justify-center shrink-0">
              <Sparkles size={18} />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-serif font-bold text-white leading-tight truncate">
                Estudio Marketing 9:16
              </h2>
              <p className="text-xs text-[#9CA3AF] truncate">
                Publica en tu Tablón de Clientes y comparte en redes
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <div className="inline-flex rounded-xl bg-[#0D1016] border border-[#252B38] p-0.5">
              {Object.values(MARKETING_RATIOS).map((r) => (
                <button
                  key={r.id}
                  type="button"
                  data-testid={`marketing-ratio-${r.id}`}
                  onClick={() => {
                    soundFx.playClick();
                    setRatioId(r.id);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    ratioId === r.id
                      ? 'bg-[#10B981] text-[#07090C]'
                      : 'text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  {r.shortLabel}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar Estudio Marketing"
              className="p-2 rounded-xl bg-[#1C212C] hover:bg-[#252B38] text-[#9CA3AF] hover:text-white cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Selector de 3 plantillas */}
        <div className="px-4 sm:px-6 pt-3 pb-2 bg-[#12161E] border-b border-[#1E2430] shrink-0">
          <div className="grid grid-cols-3 gap-2">
            {MARKETING_TEMPLATES.map((tpl) => {
              const Icon = TEMPLATE_ICONS[tpl.id] || Sparkles;
              const active = templateId === tpl.id;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  data-testid={`marketing-tpl-${tpl.id}`}
                  onClick={() => {
                    soundFx.playClick();
                    setTemplateId(tpl.id);
                  }}
                  className={`px-2.5 py-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    active
                      ? 'bg-[#10B981]/15 border-[#10B981] text-[#34D399]'
                      : 'bg-[#181D27] border-[#252B38] text-[#D1D5DB] hover:border-[#374151]'
                  }`}
                >
                  <Icon size={15} className="shrink-0" />
                  <span className="truncate">{tpl.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Cuerpo principal scrollable */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
            {/* Vista previa en vivo (en móvil va debajo del formulario para no tapar los botones) */}
            <div className="md:col-span-5 order-2 md:order-1 flex flex-col items-center">
              <div
                className={`w-full max-w-[270px] sm:max-w-[300px] rounded-2xl overflow-hidden border border-[#2A3140] bg-[#090C11] shadow-xl relative flex items-center justify-center ${
                  ratioId === 'post' ? 'aspect-square' : 'aspect-[9/16]'
                }`}
              >
                {previewResult?.dataUrl ? (
                  <img
                    data-testid="marketing-preview-img"
                    src={previewResult.dataUrl}
                    alt="Vista previa del cartel marketing"
                    className="w-full h-full object-contain block"
                  />
                ) : (
                  <div className="text-xs text-[#9CA3AF] p-4 text-center">
                    Generando cartel HD...
                  </div>
                )}
                {isRendering && (
                  <div className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-full bg-[#090C11]/85 border border-[#10B981]/40 text-[11px] font-semibold text-[#34D399]">
                    Actualizando...
                  </div>
                )}
              </div>
              <p className="text-[11px] text-[#9CA3AF] mt-2 text-center">
                PNG HD {ratioId === 'post' ? '1080×1080 px (Feed / WhatsApp)' : '1080×1920 px (Stories / TikTok)'}
              </p>
            </div>

            {/* Editor compacto (primero en móvil) */}
            <div className="md:col-span-7 order-1 md:order-2 space-y-4">
              {/* Estado en directo de tu Tablón público /r/slug */}
              <div className="p-3 rounded-2xl bg-[#0D1118] border border-[#F59E0B]/40 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-bold text-[#FBBF24] flex items-center gap-1.5">
                    <Globe size={14} />
                    <span>Tablón en tu web /r/{activeShopSlug} ({publishedPromos.length} activas)</span>
                  </span>
                </div>
                {publishedPromos.length === 0 ? (
                  <p className="text-[11px] text-[#9CA3AF] leading-relaxed">
                    Aún no hay ofertas publicadas. Configura tu promo aquí y pulsa <strong className="text-[#34D399]">Guardar y Publicar en Tablón Clientes</strong> abajo.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-36 overflow-y-auto">
                    {publishedPromos.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-2 p-2 rounded-xl bg-[#161B24] border border-[#252B38]"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {p.imageUrl && (
                            <img
                              src={p.imageUrl}
                              alt={p.title}
                              className="w-9 h-9 rounded-lg object-cover border border-[#2A3140] shrink-0"
                            />
                          )}
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-white truncate">{p.title}</p>
                            <p className="text-[11px] text-[#34D399] truncate">{p.price || 'Promoción'}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleCopyPromoDirectLink(p.id)}
                            className="px-2 py-1.5 rounded-lg bg-[#1E2430] hover:bg-[#283040] text-[11px] font-semibold text-[#34D399] flex items-center gap-1 cursor-pointer"
                            title="Copiar enlace directo a esta promo"
                          >
                            {copiedPromoId === p.id ? <Check size={12} /> : <Link2 size={12} />}
                            <span>{copiedPromoId === p.id ? 'Copiado' : 'Enlace'}</span>
                          </button>
                          <button
                            type="button"
                            data-testid="marketing-unpublish-promo-btn"
                            onClick={() => handleRemovePublishedPromo(p.id)}
                            className="p-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 text-red-400 cursor-pointer"
                            title="Quitar de tu web"
                            aria-label="Quitar promo"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              {templateId === 'before_after' && (
                <div className="space-y-3.5">
                  {clientsWithPhotos.length > 0 && (
                    <div>
                      <label className="text-xs font-semibold text-[#D1D5DB] block mb-1.5">
                        Usar fotos de un cliente guardado
                      </label>
                      <select
                        value={selectedClientId}
                        onChange={(e) => handleSelectClient(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#181D27] border border-[#2A3140] text-sm text-white focus:outline-none focus:border-[#10B981]"
                      >
                        <option value="">-- Fotos manuales / cámara --</option>
                        {clientsWithPhotos.map(({ client }) => (
                          <option key={client.id} value={client.id}>
                            {client.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {selectedClientEntry && (
                    <div
                      className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                        selectedClientEntry.media.hasMarketingConsent
                          ? 'bg-[#10B981]/10 border-[#10B981]/40 text-[#34D399]'
                          : 'bg-[#F59E0B]/10 border-[#F59E0B]/45 text-[#FBBF24]'
                      }`}
                    >
                      {selectedClientEntry.media.hasMarketingConsent ? (
                        <ShieldCheck size={16} className="shrink-0 mt-0.5" />
                      ) : (
                        <ShieldAlert size={16} className="shrink-0 mt-0.5" />
                      )}
                      <span>
                        {selectedClientEntry.media.hasMarketingConsent
                          ? 'Consentimiento RGPD para publicación en redes sociales verificado en su ficha.'
                          : 'Aviso RGPD: este cliente no marcó autorización de fotos en redes. Pide permiso antes de publicar.'}
                      </span>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <input
                        ref={beforeInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => handlePhotoUpload(e.target.files?.[0], 'before')}
                      />
                      <button
                        type="button"
                        onClick={() => beforeInputRef.current?.click()}
                        className="w-full px-3 py-2.5 rounded-xl bg-[#181D27] hover:bg-[#1E2532] border border-[#2A3140] text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Upload size={14} className="text-[#9CA3AF]" />
                        <span>{beforeUrl ? 'Cambiar Antes' : 'Subir Antes'}</span>
                      </button>
                      {beforeUrl && (
                        <button
                          type="button"
                          onClick={() => setBeforeUrl('')}
                          className="mt-1 text-[11px] text-[#9CA3AF] hover:text-red-400 flex items-center gap-1 mx-auto cursor-pointer"
                        >
                          <Trash2 size={11} /> Quitar Antes
                        </button>
                      )}
                    </div>

                    <div>
                      <input
                        ref={afterInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => handlePhotoUpload(e.target.files?.[0], 'after')}
                      />
                      <button
                        type="button"
                        onClick={() => afterInputRef.current?.click()}
                        className="w-full px-3 py-2.5 rounded-xl bg-[#10B981]/15 hover:bg-[#10B981]/25 border border-[#10B981]/45 text-xs font-semibold text-[#34D399] flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Camera size={14} />
                        <span>{afterUrl ? 'Cambiar Después' : 'Subir Después'}</span>
                      </button>
                      {afterUrl && (
                        <button
                          type="button"
                          onClick={() => setAfterUrl('')}
                          className="mt-1 text-[11px] text-[#9CA3AF] hover:text-red-400 flex items-center gap-1 mx-auto cursor-pointer"
                        >
                          <Trash2 size={11} /> Quitar Después
                        </button>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-[#D1D5DB] block mb-1">
                      Servicio o estilo destacado
                    </label>
                    <input
                      type="text"
                      value={baService}
                      onChange={(e) => setBaService(e.target.value)}
                      maxLength={40}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#181D27] border border-[#2A3140] text-sm text-white focus:outline-none focus:border-[#10B981]"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-[#D1D5DB] block mb-1">
                      Detalle / técnica (opcional)
                    </label>
                    <input
                      type="text"
                      value={baDetail}
                      onChange={(e) => setBaDetail(e.target.value)}
                      maxLength={70}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#181D27] border border-[#2A3140] text-sm text-white focus:outline-none focus:border-[#10B981]"
                    />
                  </div>
                </div>
              )}

              {templateId === 'bono_promo' && (
                <div className="space-y-3.5">
                  <div>
                    <span className="text-xs font-semibold text-[#9CA3AF] block mb-1.5">
                      Plantillas rápidas (1 toque)
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {BARBER_BONO_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => {
                            soundFx.playClick();
                            setBonoTitle(preset.title);
                            setBonoPrice(preset.price);
                            setBonoDetail(preset.detail);
                            setBonoCta(preset.cta);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#181D27] hover:bg-[#222938] border border-[#2A3140] text-xs font-semibold text-[#FBBF24] cursor-pointer"
                        >
                          {preset.title} · {preset.price}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="sm:col-span-2">
                      <label className="text-xs font-semibold text-[#D1D5DB] block mb-1">
                        Título de la oferta o bono
                      </label>
                      <input
                        type="text"
                        value={bonoTitle}
                        onChange={(e) => setBonoTitle(e.target.value)}
                        maxLength={34}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#181D27] border border-[#2A3140] text-sm text-white focus:outline-none focus:border-[#10B981]"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-[#D1D5DB] block mb-1">
                        Precio
                      </label>
                      <input
                        type="text"
                        value={bonoPrice}
                        onChange={(e) => setBonoPrice(e.target.value)}
                        maxLength={12}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#181D27] border border-[#2A3140] text-sm font-bold text-[#FBBF24] focus:outline-none focus:border-[#10B981]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-[#D1D5DB] block mb-1">
                      Qué incluye el bono
                    </label>
                    <input
                      type="text"
                      value={bonoDetail}
                      onChange={(e) => setBonoDetail(e.target.value)}
                      maxLength={85}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#181D27] border border-[#2A3140] text-sm text-white focus:outline-none focus:border-[#10B981]"
                    />
                  </div>

                  <div>
                    <span className="text-xs font-semibold text-[#9CA3AF] block mb-1.5">
                      Foto de producto, servicio o promoción (opcional)
                    </span>
                    <input
                      ref={promoInputRef}
                      data-testid="marketing-promo-photo-input"
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handlePhotoUpload(e.target.files?.[0], 'promo')}
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => promoInputRef.current?.click()}
                        className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#181D27] hover:bg-[#1E2532] border border-[#2A3140] text-xs font-semibold text-white flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Upload size={14} className="text-[#34D399]" />
                        <span>{promoImageUrl ? 'Cambiar foto de producto/promo' : 'Subir foto de producto o promo'}</span>
                      </button>
                      {promoImageUrl && (
                        <button
                          type="button"
                          onClick={() => setPromoImageUrl('')}
                          className="px-3 py-2.5 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/40 text-red-400 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 size={13} />
                          <span>Quitar</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-[#D1D5DB] block mb-1">
                      Llamada a la acción
                    </label>
                    <input
                      type="text"
                      value={bonoCta}
                      onChange={(e) => setBonoCta(e.target.value)}
                      maxLength={54}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#181D27] border border-[#2A3140] text-sm text-white focus:outline-none focus:border-[#10B981]"
                    />
                  </div>

                  {shopServices.length > 0 && (
                    <div>
                      <label className="text-xs font-semibold text-[#D1D5DB] block mb-1">
                        Al picar en tu web, reservar el servicio (opcional)
                      </label>
                      <select
                        value={promoServiceId}
                        onChange={(e) => setPromoServiceId(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#181D27] border border-[#2A3140] text-sm text-white focus:outline-none focus:border-[#10B981]"
                      >
                        <option value="">Reserva general (anotar esta promo/producto en la cita)</option>
                        {shopServices.map((svc) => (
                          <option key={svc.id} value={svc.id}>
                            {svc.name} ({svc.price}€)
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}

              {templateId === 'free_slot' && (
                <div className="space-y-3.5">
                  <div>
                    <span className="text-xs font-semibold text-[#9CA3AF] block mb-1.5">
                      Avisos rápidos
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {BARBER_SLOT_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => {
                            soundFx.playClick();
                            setSlotLabel(preset.slotLabel);
                            setSlotService(preset.serviceName);
                            setSlotNote(preset.note);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#181D27] hover:bg-[#222938] border border-[#2A3140] text-xs font-semibold text-[#34D399] cursor-pointer"
                        >
                          {preset.slotLabel}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-[#D1D5DB] block mb-1">
                      Día y hora libre
                    </label>
                    <input
                      type="text"
                      value={slotLabel}
                      onChange={(e) => setSlotLabel(e.target.value)}
                      maxLength={20}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#181D27] border border-[#2A3140] text-sm font-bold text-[#34D399] focus:outline-none focus:border-[#10B981]"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-[#D1D5DB] block mb-1">
                      Servicio disponible
                    </label>
                    <input
                      type="text"
                      value={slotService}
                      onChange={(e) => setSlotService(e.target.value)}
                      maxLength={40}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#181D27] border border-[#2A3140] text-sm text-white focus:outline-none focus:border-[#10B981]"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-[#D1D5DB] block mb-1">
                      Mensaje corto
                    </label>
                    <input
                      type="text"
                      value={slotNote}
                      onChange={(e) => setSlotNote(e.target.value)}
                      maxLength={80}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#181D27] border border-[#2A3140] text-sm text-white focus:outline-none focus:border-[#10B981]"
                    />
                  </div>
                </div>
              )}

              {/* Caja de texto listo para Instagram / TikTok / WhatsApp */}
              <div className="p-3.5 rounded-2xl bg-[#0D1118] border border-[#222836] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#9CA3AF]">
                    Texto + enlace público de reserva
                  </span>
                  <button
                    type="button"
                    data-testid="marketing-copy-caption-btn"
                    onClick={handleCopyCaption}
                    className="px-2.5 py-1 rounded-lg bg-[#181D27] hover:bg-[#222938] border border-[#2A3140] text-xs font-bold text-[#34D399] flex items-center gap-1 cursor-pointer"
                  >
                    {copiedCaption ? <Check size={13} /> : <Copy size={13} />}
                    <span>{copiedCaption ? '¡Copiado!' : 'Copiar texto'}</span>
                  </button>
                </div>
                <p className="text-xs text-[#D1D5DB] whitespace-pre-line leading-relaxed break-words">
                  {captionText}
                </p>
              </div>

            </div>
          </div>
        </div>

        {/* Barra inferior fija SIEMPRE visible: Publicar en Tablón + Redes */}
        <div className="px-4 sm:px-6 py-3 border-t border-[#252B38] bg-[#161B24] space-y-2 shrink-0">
          {statusMessage && (
            <p className="text-xs font-semibold text-[#34D399] bg-[#10B981]/10 border border-[#10B981]/30 rounded-xl px-3 py-2">
              {statusMessage}
            </p>
          )}
          <div className="flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              data-testid="marketing-publish-promo-btn"
              disabled={isPublishingPromo}
              onClick={handlePublishPromoToWeb}
              className="flex-1 px-4 py-3 rounded-xl bg-[#10B981] hover:bg-[#34D399] text-[#07090C] text-sm font-black flex items-center justify-center gap-2 transition-all cursor-pointer shadow-md disabled:opacity-60"
            >
              <Globe size={17} />
              <span>
                {isPublishingPromo
                  ? 'Guardando y publicando...'
                  : 'Guardar y Publicar en Tablón Clientes'}
              </span>
            </button>

            <div className="flex gap-2">
              <button
                type="button"
                data-testid="marketing-share-btn"
                onClick={() => handleShareOrDownload(true)}
                className="flex-1 sm:flex-initial px-3.5 py-2.5 sm:py-3 rounded-xl bg-[#1E2430] hover:bg-[#283040] border border-[#323B4D] text-[#D1D5DB] text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
              >
                <Share2 size={15} />
                <span>WhatsApp / IG / TikTok</span>
              </button>

              <button
                type="button"
                data-testid="marketing-download-btn"
                onClick={() => handleShareOrDownload(false)}
                className="px-3.5 py-2.5 sm:py-3 rounded-xl bg-[#1E2430] hover:bg-[#283040] border border-[#323B4D] text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                title="Descargar imagen PNG HD"
              >
                <Download size={15} />
                <span>PNG</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
