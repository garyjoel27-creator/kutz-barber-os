import React, { useState, useRef } from 'react';
import {
  X,
  Scissors,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Check,
  Camera,
  Image as ImageIcon,
  Plus,
  Trash2,
  Loader2,
} from 'lucide-react';
import { compressAvatar, getClientPortrait } from '../lib/imageUtils';
import { soundFx } from '../lib/soundFx';

const QUICK_CUT_PRESETS = [
  'Skin Fade',
  'Low Taper Fade',
  'Corte Clásico',
  'Corte + Barba',
  'Solo Barba',
];

const ClientModalForm = ({ onClose, onSubmit, initialClient = null }) => {
  const isEditing = Boolean(initialClient);
  const cameraInputRef = useRef(null);
  const galleryInputRef = useRef(null);

  const [avatar, setAvatar] = useState(() => getClientPortrait(initialClient));
  const [name, setName] = useState(initialClient?.name || '');
  const [phone, setPhone] = useState(initialClient?.phone || '');
  const [treatment, setTreatment] = useState(
    initialClient?.treatment && initialClient.treatment !== 'Sin tratamiento previo'
      ? initialClient.treatment
      : ''
  );
  const [notes, setNotes] = useState(initialClient?.notes || '');
  const [email, setEmail] = useState(initialClient?.email || '');
  const [allergies, setAllergies] = useState(initialClient?.allergies || '');
  const [bonoName, setBonoName] = useState('');
  const [bonoSessions, setBonoSessions] = useState(4);
  const [bonoPrice, setBonoPrice] = useState('');
  const [customFields, setCustomFields] = useState(
    Array.isArray(initialClient?.customFields) ? initialClient.customFields : []
  );
  const [showMore, setShowMore] = useState(
    Boolean(
      initialClient &&
        (initialClient.email ||
          initialClient.allergies ||
          (Array.isArray(initialClient.customFields) && initialClient.customFields.length > 0))
    )
  );
  const [isProcessingPhoto, setIsProcessingPhoto] = useState(false);

  const handlePhotoChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      setIsProcessingPhoto(true);
      const compressed = await compressAvatar(file);
      setAvatar(compressed);
      soundFx.playClick();
    } catch {
      alert('No se pudo procesar la foto. Prueba con otra imagen.');
    } finally {
      setIsProcessingPhoto(false);
    }
  };

  const handleAddCustomField = () => {
    soundFx.playClick();
    setCustomFields((prev) => [...prev, { id: `cf-${Date.now()}`, label: '', value: '' }]);
  };

  const handleUpdateCustomField = (id, key, val) => {
    setCustomFields((prev) => prev.map((f) => (f.id === id ? { ...f, [key]: val } : f)));
  };

  const handleRemoveCustomField = (id) => {
    setCustomFields((prev) => prev.filter((f) => f.id !== id));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    soundFx.playClick();

    const cleanedCustomFields = customFields
      .map((f) => ({
        id: f.id || `cf-${Date.now()}`,
        label: String(f.label || '').trim(),
        value: String(f.value || '').trim(),
      }))
      .filter((f) => f.label || f.value);

    const payload = {
      name: name.trim(),
      phone: phone.trim(),
      avatar: avatar || '',
      photo: avatar || '',
      treatment: treatment.trim(),
      notes: notes.trim(),
      email: email.trim(),
      allergies: allergies.trim(),
      customFields: cleanedCustomFields,
    };

    if (!isEditing && bonoName.trim()) {
      payload.bonos = [
        {
          id: `bono-${Date.now()}`,
          name: bonoName.trim(),
          totalSessions: Math.max(1, Number(bonoSessions) || 4),
          usedSessions: 0,
          price: bonoPrice.trim(),
          createdAt: new Date().toISOString(),
          status: 'active',
        },
      ];
    }

    onSubmit(payload);
  };

  const initials = name.trim()
    ? name
        .trim()
        .split(/\s+/)
        .map((n) => n[0])
        .join('')
        .slice(0, 2)
        .toUpperCase()
    : 'CL';

  return (
    <div className="fixed inset-0 bg-[#090B0E]/82 backdrop-blur-md z-50 flex items-end sm:items-center justify-center p-0 sm:p-6 overflow-y-auto animate-in fade-in duration-200">
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={handlePhotoChange}
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handlePhotoChange}
      />

      <div className="bg-[#161920] rounded-t-3xl sm:rounded-3xl border border-[#262B36] shadow-[0_25px_70px_rgba(0,0,0,0.75)] w-full max-w-lg max-h-[92vh] overflow-y-auto my-auto">
        {/* Cabecera limpia */}
        <div className="p-5 sm:p-6 border-b border-[#262B36] flex justify-between items-start bg-[#14171D] sticky top-0 z-10">
          <div>
            <div className="inline-flex items-center space-x-1.5 text-xs font-semibold text-[#34D399] mb-1">
              <Scissors size={14} />
              <span>{isEditing ? 'Editar ficha del cliente' : 'Ficha rápida · 4 cosas'}</span>
            </div>
            <h2 className="text-2xl font-serif font-bold text-white tracking-tight">
              {isEditing ? `Editar a ${initialClient.name}` : 'Nuevo Cliente'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="w-10 h-10 rounded-xl bg-[#1C2029] border border-[#262B36] text-[#D1D5DB] hover:text-white flex items-center justify-center cursor-pointer shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-5">
          {/* 1. FOTO DE FICHA EN 1 TOQUE */}
          <div className="flex items-center gap-4 p-3.5 rounded-2xl bg-[#11141B] border border-[#262B36]">
            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              className="relative w-18 h-18 rounded-2xl overflow-hidden border-2 border-[#10B981]/60 bg-[#1C2029] flex items-center justify-center shrink-0 cursor-pointer group"
              title="Hacer foto del cliente"
            >
              {isProcessingPhoto ? (
                <Loader2 size={22} className="animate-spin text-[#10B981]" />
              ) : avatar ? (
                <img src={avatar} alt={name || 'Foto cliente'} className="w-full h-full object-cover" />
              ) : (
                <span className="text-xl font-bold text-[#34D399]">{initials}</span>
              )}
              <span className="absolute bottom-1 right-1 w-6 h-6 rounded-lg bg-[#10B981] text-[#07090C] flex items-center justify-center shadow">
                <Camera size={13} />
              </span>
            </button>

            <div className="flex-1 min-w-0 space-y-2">
              <p className="text-sm font-bold text-white">1. Foto de ficha (opcional)</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-xl bg-[#10B981]/15 hover:bg-[#10B981]/25 border border-[#10B981]/40 text-xs font-semibold text-[#34D399] flex items-center gap-1.5 cursor-pointer"
                >
                  <Camera size={14} />
                  <span>Cámara</span>
                </button>
                <button
                  type="button"
                  onClick={() => galleryInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-xl bg-[#1C2029] hover:bg-[#252A36] border border-[#262B36] text-xs font-semibold text-[#E5E7EB] flex items-center gap-1.5 cursor-pointer"
                >
                  <ImageIcon size={14} />
                  <span>Galería</span>
                </button>
                {avatar && (
                  <button
                    type="button"
                    onClick={() => setAvatar('')}
                    className="px-2.5 py-1.5 rounded-xl text-xs font-semibold text-[#9CA3AF] hover:text-rose-400 cursor-pointer"
                  >
                    Quitar
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* 2. NOMBRE + WHATSAPP */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-sm font-bold text-white mb-1.5">
                2. Nombre o apodo <span className="text-[#34D399]">*</span>
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-4 py-3 min-h-[48px] bg-[#1C2029] border border-[#262B36] rounded-xl text-base text-white placeholder-[#9CA3AF] focus:outline-none focus:border-[#10B981]"
                placeholder="Ej. Carlos Pérez"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-white mb-1.5">
                WhatsApp
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-4 py-3 min-h-[48px] bg-[#1C2029] border border-[#262B36] rounded-xl text-base text-white placeholder-[#9CA3AF] focus:outline-none focus:border-[#10B981] tabular-nums"
                placeholder="Ej. 612 345 678"
              />
            </div>
          </div>

          {/* 3. CORTE HABITUAL / PEINES (escribe en treatment, NO en notes) */}
          <div className="space-y-2.5">
            <label className="block text-sm font-bold text-white">
              3. Corte habitual o peines
            </label>
            <div className="flex flex-wrap gap-2">
              {QUICK_CUT_PRESETS.map((cut) => {
                const active = treatment === cut;
                return (
                  <button
                    key={cut}
                    type="button"
                    onClick={() => {
                      soundFx.playClick();
                      setTreatment(active ? '' : cut);
                    }}
                    className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                      active
                        ? 'bg-[#10B981] text-[#07090C] border-[#10B981]'
                        : 'bg-[#1C2029] text-[#E5E7EB] border-[#262B36] hover:border-[#10B981]/60'
                    }`}
                  >
                    {cut}
                  </button>
                );
              })}
            </div>
            <input
              type="text"
              value={treatment}
              onChange={(e) => setTreatment(e.target.value)}
              className="w-full px-4 py-3 min-h-[46px] bg-[#1C2029] border border-[#262B36] rounded-xl text-sm text-white placeholder-[#9CA3AF] focus:outline-none focus:border-[#10B981]"
              placeholder="Ej. Skin Fade #0.5 → #1.5 + Barba"
            />
          </div>

          {/* 4. NOTA / AVISO CORTO */}
          <div>
            <label className="block text-sm font-bold text-white mb-1.5">
              4. Nota o aviso rápido
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-4 py-3 min-h-[46px] bg-[#1C2029] border border-[#262B36] rounded-xl text-sm text-white placeholder-[#9CA3AF] focus:outline-none focus:border-[#10B981]"
              placeholder="Ej. Remolino atrás derecha, piel sensible, toma café solo..."
            />
          </div>

          {/* ACORDEÓN "+ MÁS DATOS" EXTENSIBLE */}
          <button
            type="button"
            data-testid="toggle-client-details"
            onClick={() => setShowMore((v) => !v)}
            className="w-full px-4 py-3 rounded-xl bg-[#14171D] hover:bg-[#1C2029] border border-[#262B36] text-sm font-semibold text-[#D1D5DB] flex items-center justify-between cursor-pointer transition-all"
          >
            <span>{showMore ? 'Ocultar más datos' : '+ Más datos (Instagram, alergias, bono, campos extra)'}</span>
            {showMore ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
          </button>

          {showMore && (
            <div className="space-y-4 pt-2 border-t border-[#262B36]">
              <div>
                <label className="block text-sm font-semibold text-[#E5E7EB] mb-1.5">
                  Instagram o email
                </label>
                <input
                  type="text"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-4 py-2.5 bg-[#1C2029] border border-[#262B36] rounded-xl text-sm text-white placeholder-[#9CA3AF] focus:outline-none focus:border-[#10B981]"
                  placeholder="@usuario o correo"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#E5E7EB] mb-1.5 flex items-center justify-between">
                  <span>Piel sensible o alergias</span>
                  <span className="text-xs text-[#F59E0B] font-semibold flex items-center gap-1">
                    <AlertCircle size={13} />
                    Aviso
                  </span>
                </label>
                <textarea
                  value={allergies}
                  onChange={(e) => setAllergies(e.target.value)}
                  className="w-full px-4 py-2.5 bg-[#1C2029] border border-[#262B36] rounded-xl text-sm text-white placeholder-[#9CA3AF] focus:outline-none focus:border-[#10B981] h-20 resize-none"
                  placeholder="Ej. Irritación en cuello al pasar shaver, alergia a tinte..."
                />
              </div>

              {!isEditing && (
                <div className="p-3.5 rounded-2xl bg-[#11141B] border border-[#262B36] space-y-2.5">
                  <span className="block text-xs font-bold text-[#34D399]">Bono VIP inicial (opcional)</span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="text"
                      value={bonoName}
                      onChange={(e) => setBonoName(e.target.value)}
                      placeholder="Ej. Bono 4 Cortes"
                      className="sm:col-span-2 px-3 py-2 bg-[#1C2029] border border-[#262B36] rounded-xl text-sm text-white placeholder-[#9CA3AF]"
                    />
                    <input
                      type="number"
                      min="1"
                      max="20"
                      value={bonoSessions}
                      onChange={(e) => setBonoSessions(e.target.value)}
                      placeholder="Sesiones"
                      className="px-3 py-2 bg-[#1C2029] border border-[#262B36] rounded-xl text-sm text-white tabular-nums"
                    />
                  </div>
                  <input
                    type="text"
                    value={bonoPrice}
                    onChange={(e) => setBonoPrice(e.target.value)}
                    placeholder="Precio opcional (ej. 70€)"
                    className="w-full px-3 py-2 bg-[#1C2029] border border-[#262B36] rounded-xl text-sm text-white placeholder-[#9CA3AF]"
                  />
                </div>
              )}

              {/* Campos personalizados extensibles */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#D1D5DB]">Campos extra personalizados</span>
                  <button
                    type="button"
                    onClick={handleAddCustomField}
                    className="text-xs font-bold text-[#34D399] hover:text-white flex items-center gap-1 cursor-pointer"
                  >
                    <Plus size={13} />
                    <span>Añadir campo</span>
                  </button>
                </div>

                {customFields.map((field) => (
                  <div key={field.id} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={field.label}
                      onChange={(e) => handleUpdateCustomField(field.id, 'label', e.target.value)}
                      placeholder="Dato (ej. Bebida)"
                      className="w-2/5 px-3 py-2 bg-[#1C2029] border border-[#262B36] rounded-xl text-sm text-white placeholder-[#9CA3AF]"
                    />
                    <input
                      type="text"
                      value={field.value}
                      onChange={(e) => handleUpdateCustomField(field.id, 'value', e.target.value)}
                      placeholder="Valor (ej. Café solo)"
                      className="flex-1 px-3 py-2 bg-[#1C2029] border border-[#262B36] rounded-xl text-sm text-white placeholder-[#9CA3AF]"
                    />
                    <button
                      type="button"
                      onClick={() => handleRemoveCustomField(field.id)}
                      className="p-2 text-[#9CA3AF] hover:text-rose-400 cursor-pointer"
                      aria-label="Eliminar campo"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Aviso RGPD compacto */}
          <div className="bg-[#14171D] border border-[#262B36] rounded-2xl p-3 text-xs text-[#D1D5DB] leading-relaxed">
            <strong className="text-[#34D399]">Protección de datos (RGPD):</strong> Ficha para historial de corte y avisos. Podrás recoger su firma RGPD en pantalla desde su perfil.
          </div>

          {/* Footer Acciones */}
          <div className="pt-2 flex items-center justify-end space-x-3 border-t border-[#262B36]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-3 text-sm font-semibold text-[#D1D5DB] hover:text-white hover:bg-[#1C2029] rounded-xl transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="btn-author text-sm py-3 px-6 flex items-center gap-2 cursor-pointer"
            >
              <Check size={17} />
              <span>{isEditing ? 'Guardar cambios' : 'Guardar cliente'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

const ClientModal = ({ isOpen, onClose, onSubmit, initialClient = null }) => {
  if (!isOpen) return null;
  const modalKey = initialClient ? `edit-${initialClient.id}-${initialClient.updatedAt || ''}` : 'new-client';
  return <ClientModalForm key={modalKey} onClose={onClose} onSubmit={onSubmit} initialClient={initialClient} />;
};

export default ClientModal;
