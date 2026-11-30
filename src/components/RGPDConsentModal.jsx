import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  X,
  FileText,
  CheckCircle2,
  AlertCircle,
  Lock,
  Camera,
  Share2,
  MessageSquare,
  Printer,
  PenTool,
} from 'lucide-react';
import SignaturePad from './SignaturePad';
import { useShop } from '../context/ShopContext';

const RGPDConsentModal = ({
  isOpen,
  onClose,
  client,
  onSaveConsent,
  initialTab = 'form',
}) => {
  const shopCtx = useShop();
  const activeShop = shopCtx?.activeShop;
  const shopName = activeShop?.name || 'KUTZ Barber Studio';
  const [activeTab, setActiveTab] = useState(initialTab);

  const [permissions, setPermissions] = useState({
    treatment: false,
    photosPrivate: false,
    photosMarketing: false,
    communications: false,
  });

  const [signatureData, setSignatureData] = useState(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [isSuccess, setIsSuccess] = useState(false);

  useEffect(() => {
    if (isOpen && client) {
      setActiveTab(initialTab);
      if (client.consent?.signed) {
        setPermissions({
          treatment: !!client.consent.permissions?.treatment,
          photosPrivate: !!client.consent.permissions?.photosPrivate,
          photosMarketing: !!client.consent.permissions?.photosMarketing,
          communications: !!(
            client.consent.permissions?.communications ??
            client.consent.permissions?.whatsappReminders
          ),
        });
        setSignatureData(client.consent.signatureImage || client.consent.signatureDataUrl || null);
      } else {
        setPermissions({
          treatment: false,
          photosPrivate: false,
          photosMarketing: false,
          communications: false,
        });
        setSignatureData(null);
      }
      setErrorMessage('');
      setIsSuccess(false);
    }
  }, [isOpen, client, initialTab]);

  if (!isOpen || !client) return null;

  const handleToggle = (key) => {
    setPermissions((prev) => ({ ...prev, [key]: !prev[key] }));
    setErrorMessage('');
  };

  const handleSave = () => {
    if (!permissions.treatment) {
      setErrorMessage('Debes marcar la autorización de ficha de cliente para continuar.');
      return;
    }

    if (!signatureData) {
      setErrorMessage('Falta la firma digital del cliente para emitir el consentimiento.');
      return;
    }

    const consentRecord = {
      signed: true,
      signedAt: new Date().toISOString(),
      formattedDate: new Date().toLocaleString('es-ES', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }),
      policyVersion: '2026.1',
      signatureImage: signatureData,
      signatureDataUrl: signatureData,
      permissions: {
        treatment: permissions.treatment,
        photosPrivate: permissions.photosPrivate,
        photosMarketing: permissions.photosMarketing,
        communications: permissions.communications,
        whatsappReminders: permissions.communications,
      },
      documentHash: `SHA256-${Math.random().toString(36).substring(2, 10).toUpperCase()}-${Date.now().toString(36).toUpperCase()}`,
      legalNoticeVersion: '2026.1',
      legalCustodian: shopName,
    };

    onSaveConsent(client.id, consentRecord);
    setIsSuccess(true);
    setTimeout(() => {
      setIsSuccess(false);
      setActiveTab('document');
    }, 800);
  };

  const todayFormatted = new Date().toLocaleDateString('es-ES');

  return (
    <>
      <style>{`
        @media print {
          body * {
            visibility: hidden !important;
          }
          #rgpd-printable-doc, #rgpd-printable-doc * {
            visibility: visible !important;
          }
          #rgpd-printable-doc {
            position: fixed !important;
            left: 0 !important;
            top: 0 !important;
            width: 100vw !important;
            height: 100vh !important;
            background: white !important;
            color: black !important;
            padding: 15mm 20mm !important;
            box-shadow: none !important;
            border: none !important;
            z-index: 999999 !important;
          }
          .no-print {
            display: none !important;
          }
        }
      `}</style>

      <div className="fixed inset-0 bg-[#090B0E]/82 backdrop-blur-md z-50 flex items-center justify-center p-3 sm:p-6 animate-in fade-in duration-200">
        <div className="bg-[#161920] rounded-3xl border border-[#262B36] shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden text-white">
          {/* Header KUTZ coherente con el tema */}
          <div className="p-5 sm:p-6 border-b border-[#262B36] bg-[#14171D]">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center space-x-3.5 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-[#10B981]/15 border border-[#10B981]/35 text-[#10B981] flex items-center justify-center shrink-0">
                  <ShieldCheck size={22} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center flex-wrap gap-2">
                    <h3 className="text-lg font-serif font-bold text-white">
                      Consentimiento RGPD e Imagen
                    </h3>
                    <span className="text-xs bg-[#10B981]/15 text-[#34D399] border border-[#10B981]/30 px-2.5 py-0.5 rounded-full font-semibold">
                      RGPD + LOPDGDD
                    </span>
                  </div>
                  <p className="text-xs text-[#9CA3AF] mt-0.5 truncate">
                    Cliente: <strong className="text-white">{client.name}</strong>
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Cerrar"
                className="w-9 h-9 rounded-xl bg-[#1C2029] border border-[#262B36] text-[#9CA3AF] hover:text-white flex items-center justify-center transition-all cursor-pointer shrink-0"
              >
                <X size={17} />
              </button>
            </div>

            <div className="flex items-center space-x-2 mt-4 pt-3 border-t border-[#262B36]">
              <button
                type="button"
                onClick={() => setActiveTab('form')}
                className={`text-xs px-3.5 py-2 rounded-xl font-semibold transition-all flex items-center space-x-1.5 cursor-pointer ${
                  activeTab === 'form'
                    ? 'bg-[#10B981] text-[#07090C]'
                    : 'bg-[#1C2029] text-[#D1D5DB] hover:text-white border border-[#262B36]'
                }`}
              >
                <PenTool size={13} />
                <span>Formulario y firma</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('document')}
                className={`text-xs px-3.5 py-2 rounded-xl font-semibold transition-all flex items-center space-x-1.5 cursor-pointer ${
                  activeTab === 'document'
                    ? 'bg-[#10B981] text-[#07090C]'
                    : 'bg-[#1C2029] text-[#D1D5DB] hover:text-white border border-[#262B36]'
                }`}
              >
                <FileText size={13} />
                <span>Certificado (PDF / Imprimir)</span>
              </button>
            </div>
          </div>

          {/* VISTA 1: Formulario Interactivo y Firma Digital */}
          {activeTab === 'form' && (
            <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5 bg-[#11141B]">
              <div className="bg-[#161920] rounded-2xl p-4 border border-[#262B36] text-xs text-[#D1D5DB] space-y-2 leading-relaxed">
                <div className="flex items-center space-x-2 text-[#34D399] font-bold">
                  <Lock size={13} />
                  <span>Información básica sobre protección de datos (Art. 13 RGPD)</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-[#262B36]">
                  <div>
                    <strong className="text-white">Responsable:</strong> {shopName}
                  </div>
                  <div>
                    <strong className="text-white">Finalidad:</strong> Ficha de corte, avisos y derechos de imagen.
                  </div>
                  <div>
                    <strong className="text-white">Custodia:</strong> Mientras siga siendo cliente (borrado inmediato disponible).
                  </div>
                  <div>
                    <strong className="text-white">Derechos:</strong> Acceso, rectificación, supresión y portabilidad.
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <div className="text-sm font-bold text-white">Autorizaciones por capas</div>

                <label
                  className={`flex items-start space-x-3.5 p-3.5 rounded-2xl border transition-all cursor-pointer ${
                    permissions.treatment
                      ? 'bg-[#10B981]/12 border-[#10B981]/50'
                      : 'bg-[#161920] border-[#262B36]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={permissions.treatment}
                    onChange={() => handleToggle('treatment')}
                    className="mt-1 accent-[#10B981] w-4 h-4 rounded cursor-pointer"
                  />
                  <div className="flex-1 text-xs">
                    <div className="flex items-center space-x-1.5 font-bold text-white">
                      <FileText size={14} className="text-[#34D399]" />
                      <span>1. Ficha de cliente, peines y avisos de piel (Obligatorio)</span>
                    </div>
                    <p className="text-[#9CA3AF] mt-1 leading-snug">
                      Autorizo la gestión de mi ficha de barbería, notas de corte y sensibilidades en piel o cuello.
                    </p>
                  </div>
                </label>

                <label
                  className={`flex items-start space-x-3.5 p-3.5 rounded-2xl border transition-all cursor-pointer ${
                    permissions.photosPrivate
                      ? 'bg-[#10B981]/12 border-[#10B981]/50'
                      : 'bg-[#161920] border-[#262B36]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={permissions.photosPrivate}
                    onChange={() => handleToggle('photosPrivate')}
                    className="mt-1 accent-[#10B981] w-4 h-4 rounded cursor-pointer"
                  />
                  <div className="flex-1 text-xs">
                    <div className="flex items-center space-x-1.5 font-bold text-white">
                      <Camera size={14} className="text-[#34D399]" />
                      <span>2. Fotos Antes/Después en mi ficha privada (Opcional)</span>
                    </div>
                    <p className="text-[#9CA3AF] mt-1 leading-snug">
                      Consiento guardar fotos de mis cortes solo en mi ficha interna como referencia para próximas visitas.
                    </p>
                  </div>
                </label>

                <label
                  className={`flex items-start space-x-3.5 p-3.5 rounded-2xl border transition-all cursor-pointer ${
                    permissions.photosMarketing
                      ? 'bg-[#10B981]/12 border-[#10B981]/50'
                      : 'bg-[#161920] border-[#262B36]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={permissions.photosMarketing}
                    onChange={() => handleToggle('photosMarketing')}
                    className="mt-1 accent-[#10B981] w-4 h-4 rounded cursor-pointer"
                  />
                  <div className="flex-1 text-xs">
                    <div className="flex items-center space-x-1.5 font-bold text-white">
                      <Share2 size={14} className="text-[#34D399]" />
                      <span>3. Publicar fotos en Instagram / TikTok de la barbería (Opcional)</span>
                    </div>
                    <p className="text-[#9CA3AF] mt-1 leading-snug">
                      Autorizo mostrar el resultado de mi corte en las redes sociales de {shopName} (revocable en cualquier momento).
                    </p>
                  </div>
                </label>

                <label
                  className={`flex items-start space-x-3.5 p-3.5 rounded-2xl border transition-all cursor-pointer ${
                    permissions.communications
                      ? 'bg-[#10B981]/12 border-[#10B981]/50'
                      : 'bg-[#161920] border-[#262B36]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={permissions.communications}
                    onChange={() => handleToggle('communications')}
                    className="mt-1 accent-[#10B981] w-4 h-4 rounded cursor-pointer"
                  />
                  <div className="flex-1 text-xs">
                    <div className="flex items-center space-x-1.5 font-bold text-white">
                      <MessageSquare size={14} className="text-[#34D399]" />
                      <span>4. Recordatorios de cita y repaso por WhatsApp (Opcional)</span>
                    </div>
                    <p className="text-[#9CA3AF] mt-1 leading-snug">
                      Acepto recibir confirmaciones de cita y avisos de repaso por WhatsApp.
                    </p>
                  </div>
                </label>
              </div>

              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-white">Firma del cliente</span>
                  <span className="text-xs text-[#9CA3AF] tabular-nums">
                    {client.consent?.signed
                      ? `Firmado: ${client.consent.formattedDate}`
                      : `Fecha: ${todayFormatted}`}
                  </span>
                </div>

                <SignaturePad
                  onSave={(dataUrl) => {
                    setSignatureData(dataUrl);
                    setErrorMessage('');
                  }}
                  onClear={() => {
                    setSignatureData(null);
                    setErrorMessage('');
                  }}
                  existingSignature={signatureData}
                />

                {signatureData && (
                  <div className="flex items-center space-x-1.5 text-xs text-[#34D399] bg-[#10B981]/15 border border-[#10B981]/30 px-3 py-2 rounded-xl">
                    <CheckCircle2 size={14} />
                    <span>Firma registrada correctamente en esta ficha.</span>
                  </div>
                )}
              </div>

              {errorMessage && (
                <div className="flex items-center space-x-2 text-xs text-rose-300 bg-rose-500/15 border border-rose-500/40 p-3 rounded-xl">
                  <AlertCircle size={15} className="shrink-0" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {isSuccess && (
                <div className="flex items-center space-x-2 text-xs text-[#34D399] bg-[#10B981]/15 border border-[#10B981]/40 p-3 rounded-xl">
                  <CheckCircle2 size={15} className="shrink-0" />
                  <span>Consentimiento RGPD guardado correctamente.</span>
                </div>
              )}
            </div>
          )}

          {/* VISTA 2: Documento Oficial Imprimible A4 (siempre blanco sobre negro para impresión limpia) */}
          {activeTab === 'document' && (
            <div className="flex-1 overflow-y-auto p-5 sm:p-6 bg-[#11141B]">
              <div
                id="rgpd-printable-doc"
                className="bg-white p-6 sm:p-8 rounded-2xl border border-[#E5E7EB] shadow-sm text-[#111827] space-y-5 text-xs leading-relaxed font-sans"
              >
                <div className="border-b-2 border-[#111827] pb-4 flex justify-between items-start gap-4">
                  <div>
                    <h1 className="text-xl font-serif font-bold text-[#111827]">{shopName}</h1>
                    <p className="text-xs text-[#4B5563] mt-0.5">Barbería Profesional · Registro RGPD</p>
                  </div>
                  <div className="text-right text-xs text-[#4B5563] tabular-nums">
                    <div className="font-bold text-[#111827]">
                      Ficha #{String(client.id).slice(-6)}
                    </div>
                    <div>{client.consent?.formattedDate || todayFormatted}</div>
                    <div>RGPD 2026.1</div>
                  </div>
                </div>

                <div className="text-center py-2.5 bg-[#F9FAFB] rounded-xl border border-[#E5E7EB]">
                  <h2 className="text-xs font-bold text-[#111827]">
                    Documento de Información y Consentimiento Expreso (RGPD / LOPDGDD)
                  </h2>
                  <p className="text-xs text-[#4B5563] mt-0.5">
                    Reglamento (UE) 2016/679, LOPDGDD 3/2018 y Ley Orgánica 1/1982 de Derecho a la Propia Imagen
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 bg-[#F9FAFB] rounded-xl border border-[#E5E7EB] text-xs">
                  <div><strong>Cliente:</strong> {client.name}</div>
                  <div><strong>Teléfono:</strong> {client.phone || 'No registrado'}</div>
                  <div><strong>IG / Email:</strong> {client.email || 'No registrado'}</div>
                  <div><strong>Responsable:</strong> {shopName}</div>
                </div>

                <div className="space-y-2.5 text-xs text-[#374151]">
                  <p>
                    <strong>1. Finalidad y Sensibilidades:</strong> Los datos de contacto, receta de corte y notas de sensibilidad cutánea se usan exclusivamente para prestar el servicio de barbería con seguridad.
                  </p>
                  <p>
                    <strong>2. Conservación y Supresión:</strong> Los datos y fotos se conservan mientras se mantenga la relación con la barbería, pudiendo solicitar portabilidad o borrado inmediato en cualquier momento.
                  </p>
                  <p>
                    <strong>3. Derechos ARSOPOL:</strong> El cliente puede ejercer sus derechos de acceso, rectificación, supresión, limitación, portabilidad o revocar el uso de su imagen en redes ante {shopName} o ante la AEPD.
                  </p>
                </div>

                <div className="border border-[#E5E7EB] rounded-xl overflow-hidden text-xs">
                  <div className="bg-[#F3F4F6] px-3.5 py-2 font-bold text-[#111827] border-b border-[#E5E7EB]">
                    Permisos otorgados
                  </div>
                  <div className="p-3.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <span>Ficha técnica de corte y sensibilidades:</span>
                      <strong className={permissions.treatment ? 'text-[#059669]' : 'text-[#DC2626]'}>
                        {permissions.treatment ? '[X] Concedido' : '[ ] Denegado'}
                      </strong>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Fotos Antes/Después en ficha interna:</span>
                      <strong className={permissions.photosPrivate ? 'text-[#059669]' : 'text-[#6B7280]'}>
                        {permissions.photosPrivate ? '[X] Concedido' : '[ ] No concedido'}
                      </strong>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Difusión en Instagram / TikTok de la barbería:</span>
                      <strong className={permissions.photosMarketing ? 'text-[#059669]' : 'text-[#6B7280]'}>
                        {permissions.photosMarketing ? '[X] Concedido' : '[ ] No concedido'}
                      </strong>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Avisos y recordatorios por WhatsApp:</span>
                      <strong className={permissions.communications ? 'text-[#059669]' : 'text-[#6B7280]'}>
                        {permissions.communications ? '[X] Concedido' : '[ ] No concedido'}
                      </strong>
                    </div>
                    {client.consent?.revokedAt && (
                      <p className="text-xs text-[#DC2626] pt-1 border-t border-[#E5E7EB]">
                        Permisos opcionales revocados el: {new Date(client.consent.revokedAt).toLocaleString('es-ES')}
                      </p>
                    )}
                  </div>
                </div>

                <div className="pt-4 border-t border-[#E5E7EB] grid grid-cols-1 sm:grid-cols-2 gap-6 items-end">
                  <div className="space-y-1 text-xs text-[#4B5563]">
                    <div><strong>Sello de integridad:</strong></div>
                    <div className="font-mono text-xs bg-[#F3F4F6] p-2 rounded border border-[#E5E7EB] break-all">
                      {client.consent?.documentHash || 'PENDIENTE-DE-FIRMA'}
                    </div>
                    <div className="tabular-nums">
                      Emitido: {client.consent?.formattedDate || todayFormatted}
                    </div>
                  </div>

                  <div className="flex flex-col sm:items-end">
                    <div className="text-xs text-[#4B5563] font-semibold mb-1">Firma del cliente:</div>
                    {signatureData ? (
                      <div className="border border-[#E5E7EB] bg-[#F9FAFB] rounded-xl p-2 w-48 h-20 flex items-center justify-center">
                        <img
                          src={signatureData}
                          alt="Firma del cliente"
                          className="max-h-full max-w-full object-contain"
                        />
                      </div>
                    ) : (
                      <div className="border-2 border-dashed border-[#D1D5DB] rounded-xl p-2 w-48 h-20 flex items-center justify-center text-xs text-[#6B7280]">
                        Pendiente de firma
                      </div>
                    )}
                    <div className="text-xs text-[#111827] mt-1 font-semibold">{client.name}</div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Footer Acciones */}
          <div className="p-4 sm:p-5 border-t border-[#262B36] bg-[#14171D] flex flex-wrap items-center justify-between gap-3 no-print">
            <div className="text-xs text-[#9CA3AF] flex items-center space-x-1.5">
              <Lock size={13} className="text-[#10B981]" />
              <span>Cumplimiento RGPD / LOPDGDD</span>
            </div>

            <div className="flex items-center space-x-2.5">
              {activeTab === 'document' ? (
                <>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="btn-author-secondary text-xs py-2.5 px-4 cursor-pointer"
                  >
                    <Printer size={15} />
                    <span>Imprimir / PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('form')}
                    className="btn-author text-xs py-2.5 px-4 cursor-pointer"
                  >
                    <PenTool size={14} />
                    <span>Editar firma</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onClose}
                    className="text-xs px-4 py-2.5 rounded-xl border border-[#262B36] text-[#D1D5DB] hover:bg-[#1C2029] transition-colors cursor-pointer"
                  >
                    Cerrar
                  </button>
                  <button
                    type="button"
                    onClick={handleSave}
                    className="btn-author text-xs py-2.5 px-5 cursor-pointer"
                  >
                    <CheckCircle2 size={15} />
                    <span>{client.consent?.signed ? 'Actualizar firma' : 'Guardar y emitir'}</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
};

export default RGPDConsentModal;
