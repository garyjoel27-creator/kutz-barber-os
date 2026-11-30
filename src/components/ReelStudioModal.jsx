import React, { useState, useEffect } from 'react';
import { X, Download, Share2, ShieldCheck, ShieldAlert, Loader2, Camera, CheckCircle2 } from 'lucide-react';
import { useShop } from '../context/ShopContext';
import { generateBeforeAfterCardPng, downloadOrShareBeforeAfterCard } from '../lib/imageUtils';
import { soundFx } from '../lib/soundFx';

/**
 * Generador real en HTML5 Canvas de Tarjeta 9:16 Antes/Después descargable en PNG
 * (Sustituye la simulación CSS anterior; nunca comparte la URL privada del panel)
 */
const ReelStudioModal = ({ isOpen, onClose, client, treatment }) => {
  const shopCtx = useShop();
  const activeShop = shopCtx?.activeShop || null;

  const [previewDataUrl, setPreviewDataUrl] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [statusNotice, setStatusNotice] = useState('');

  const targetTreatment =
    treatment ||
    client?.treatments?.find((t) => t.photos?.before || t.photos?.after) ||
    client?.treatments?.[0] ||
    null;

  const beforePhoto = targetTreatment?.photos?.before || '';
  const afterPhoto = targetTreatment?.photos?.after || '';
  const hasAnyPhoto = Boolean(beforePhoto || afterPhoto);
  const recipeFormula = targetTreatment?.formula || client?.treatment || '';
  const treatmentName = targetTreatment?.name || client?.treatment || 'Corte & Fade';
  const shopName = activeShop?.name || 'KUTZ Barber Studio';
  const barberName = targetTreatment?.barber || activeShop?.barbers?.[0]?.name || '';
  const instagramHandle = activeShop?.instagramBarber || activeShop?.instagramSalon || '';
  const isMarketingAuthorized = Boolean(client?.consent?.permissions?.photosMarketing);

  useEffect(() => {
    if (!isOpen || !hasAnyPhoto) {
      setPreviewDataUrl('');
      return;
    }
    let cancelled = false;
    setIsGenerating(true);
    generateBeforeAfterCardPng({
      beforeUrl: beforePhoto,
      afterUrl: afterPhoto,
      clientName: client?.name || 'Cliente',
      serviceName: treatmentName,
      formula: recipeFormula,
      shopName,
      barberName,
      instagramHandle,
    })
      .then((res) => {
        if (!cancelled) setPreviewDataUrl(res.dataUrl);
      })
      .catch(() => {
        if (!cancelled) setPreviewDataUrl('');
      })
      .finally(() => {
        if (!cancelled) setIsGenerating(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, hasAnyPhoto, beforePhoto, afterPhoto, client?.name, treatmentName, recipeFormula, shopName, barberName, instagramHandle]);

  if (!isOpen) return null;

  const handleExport = async (preferShare = false) => {
    if (!hasAnyPhoto) return;
    soundFx.playClick();
    setIsExporting(true);
    try {
      const res = await downloadOrShareBeforeAfterCard(
        {
          beforeUrl: beforePhoto,
          afterUrl: afterPhoto,
          clientName: client?.name || 'Cliente',
          serviceName: treatmentName,
          formula: recipeFormula,
          shopName,
          barberName,
          instagramHandle,
        },
        preferShare
      );
      if (res.shared) {
        setStatusNotice('Imagen 9:16 lista para compartir en Instagram o WhatsApp.');
      } else if (res.downloaded) {
        setStatusNotice(`Tarjeta guardada: ${res.filename}`);
      }
      setTimeout(() => setStatusNotice(''), 3500);
    } catch {
      setStatusNotice('No se pudo generar el PNG. Prueba con fotos subidas desde tu móvil.');
      setTimeout(() => setStatusNotice(''), 3500);
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#07080B]/88 backdrop-blur-md flex items-center justify-center p-4">
      <div className="luxury-card w-full max-w-2xl max-h-[92vh] overflow-y-auto p-5 sm:p-6 border border-[#10B981]/50 space-y-5">
        {/* Cabecera */}
        <div className="flex items-center justify-between pb-3 border-b border-[#252A36] gap-3">
          <div className="flex items-center space-x-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#10B981] text-[#07090C] flex items-center justify-center shrink-0">
              <Camera size={20} strokeWidth={2.5} />
            </div>
            <div className="min-w-0">
              <span className="text-xs font-semibold text-[#34D399] block">
                Tarjeta vertical 9:16 (PNG real)
              </span>
              <h2 className="text-xl font-serif font-bold text-white tracking-tight truncate">
                Exportar Antes y Después
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="p-2 rounded-xl bg-[#141820] border border-[#252A36] text-[#9CA3AF] hover:text-white transition-all cursor-pointer shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {statusNotice && (
          <div className="p-3 bg-[#10B981]/15 border border-[#10B981]/60 rounded-xl text-xs font-semibold text-[#34D399] flex items-center gap-2">
            <CheckCircle2 size={15} className="shrink-0" />
            <span>{statusNotice}</span>
          </div>
        )}

        {/* Estado RGPD de cesión de imagen */}
        <div
          className={`p-3.5 rounded-xl border flex items-center gap-3 text-xs ${
            isMarketingAuthorized
              ? 'bg-[#10B981]/10 border-[#10B981]/40 text-[#34D399]'
              : 'bg-[#F59E0B]/12 border-[#F59E0B]/40 text-[#FBBF24]'
          }`}
        >
          {isMarketingAuthorized ? (
            <ShieldCheck size={18} className="text-[#10B981] shrink-0" />
          ) : (
            <ShieldAlert size={18} className="text-[#FBBF24] shrink-0" />
          )}
          <div>
            <strong className="block text-white">
              {isMarketingAuthorized
                ? 'Permiso de redes sociales firmado (RGPD)'
                : 'Firma de difusión en redes pendiente'}
            </strong>
            <span className="text-[#D1D5DB]">
              {isMarketingAuthorized
                ? `${client?.name || 'El cliente'} autorizó publicar sus resultados en redes.`
                : 'Recoge su firma en la pestaña Privacidad / RGPD antes de subir la imagen a Instagram.'}
            </span>
          </div>
        </div>

        {/* Vista previa real del PNG 9:16 */}
        {!hasAnyPhoto ? (
          <div className="p-8 rounded-2xl bg-[#0E1117] border border-[#252A36] text-center space-y-2">
            <p className="text-sm font-bold text-white">Este corte aún no tiene fotos</p>
            <p className="text-xs text-[#9CA3AF]">
              Sube primero una foto de “Antes” o “Después” en la ficha del cliente para descargar la tarjeta 9:16.
            </p>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row items-center justify-center gap-6">
            <div className="w-[240px] aspect-[9/16] rounded-2xl bg-[#0A0C0F] border-2 border-[#252A36] overflow-hidden shadow-2xl flex items-center justify-center shrink-0">
              {isGenerating ? (
                <div className="flex flex-col items-center gap-2 text-xs text-[#9CA3AF]">
                  <Loader2 size={24} className="animate-spin text-[#10B981]" />
                  <span>Generando PNG 9:16...</span>
                </div>
              ) : previewDataUrl ? (
                <img
                  src={previewDataUrl}
                  alt={`Tarjeta Antes y Después de ${client?.name || 'cliente'}`}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="p-4 text-center text-xs text-[#9CA3AF]">
                  Vista previa lista al descargar
                </div>
              )}
            </div>

            <div className="space-y-4 w-full sm:w-64">
              <div className="p-3.5 rounded-xl bg-[#0E1117] border border-[#252A36] space-y-1.5 text-xs">
                <p className="font-bold text-white">{treatmentName}</p>
                {recipeFormula && <p className="text-[#34D399] font-medium">{recipeFormula}</p>}
                <p className="text-[#9CA3AF]">
                  {shopName}
                  {instagramHandle ? ` · @${instagramHandle.replace(/^@/, '')}` : ''}
                </p>
              </div>

              <button
                type="button"
                disabled={isExporting || isGenerating}
                onClick={() => handleExport(false)}
                className="btn-author w-full py-3 cursor-pointer disabled:opacity-50"
              >
                <Download size={16} />
                <span>{isExporting ? 'Generando...' : 'Descargar PNG 9:16'}</span>
              </button>

              <button
                type="button"
                disabled={isExporting || isGenerating}
                onClick={() => handleExport(true)}
                className="btn-author-secondary w-full py-3 cursor-pointer disabled:opacity-50"
              >
                <Share2 size={16} />
                <span>Compartir imagen (Stories / WhatsApp)</span>
              </button>

              <p className="text-xs text-[#9CA3AF] leading-relaxed">
                Formato HD 1080×1920 listo para Instagram Stories, Reels o enviar al cliente por WhatsApp.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default ReelStudioModal;
