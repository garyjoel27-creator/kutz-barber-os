import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Scissors, Lock, ArrowRight, Sparkles } from 'lucide-react';
import { useShop } from '../context/ShopContext';
import { normalizeShopSlug, sanitizeSlugInput } from '../lib/shopUtils';
import { soundFx } from '../lib/soundFx';

export default function TenantLoginView() {
  const navigate = useNavigate();
  const { switchShop } = useShop();

  const [slugInput, setSlugInput] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [checking, setChecking] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    soundFx.playClick();
    setErrorMsg('');

    const cleanSlug = normalizeShopSlug(slugInput);
    const cleanPin = pinInput.trim();
    if (!cleanSlug) {
      setErrorMsg('Introduce el código de tu barbería (ej. mi-barberia).');
      return;
    }
    if (!/^\d{4}$/.test(cleanPin)) {
      setErrorMsg('El PIN debe tener exactamente 4 dígitos numéricos.');
      return;
    }

    setChecking(true);
    try {
      const res = await fetch(`/api/shops/${encodeURIComponent(cleanSlug)}/sync`, {
        method: 'GET',
        headers: {
          'x-shop-pin': cleanPin,
          Accept: 'application/json',
        },
      });

      if (res.status === 404) {
        setErrorMsg('No existe ningún negocio con ese código.');
        setChecking(false);
        return;
      }
      if (res.status === 429) {
        const errData = await res.json().catch(() => null);
        setErrorMsg(
          errData?.message || 'Demasiados intentos fallidos. Espera 15 minutos antes de volver a intentarlo.'
        );
        setChecking(false);
        return;
      }
      if (!res.ok) {
        setErrorMsg('PIN incorrecto para este negocio.');
        setChecking(false);
        return;
      }

      const data = await res.json().catch(() => null);
      try {
        localStorage.setItem(`kutz_${cleanSlug}_verified_pin`, cleanPin);
        if (data?.config) {
          localStorage.setItem(
            `kutz_${cleanSlug}_config`,
            JSON.stringify({ ...data.config, pin: cleanPin })
          );
        }
      } catch {
        // ignore storage quota errors
      }

      soundFx.playSuccess();
      if (switchShop) switchShop(cleanSlug, cleanPin);
      navigate(`/?shop=${encodeURIComponent(cleanSlug)}`);
    } catch {
      setErrorMsg('Error de conexión con el servidor. Comprueba tu red.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[#0A0C0F] text-[#F3F4F6] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#101318] border border-[#252A36] rounded-3xl p-6 sm:p-8 shadow-2xl space-y-6">
        <div className="text-center space-y-2">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-[#10B981]/15 border border-[#10B981]/40 text-[#10B981] flex items-center justify-center">
            <Scissors size={26} />
          </div>
          <p className="text-[11px] font-mono font-bold uppercase tracking-[0.22em] text-[#34D399]">
            KUTZ // BARBER OS
          </p>
          <h1 className="text-2xl sm:text-3xl font-serif font-bold text-white">
            Acceder a mi negocio
          </h1>
          <p className="text-xs text-[#9CA3AF]">
            Entra directo a tu barbería con tu código y PIN de 4 dígitos sin pasar por la demo.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-[#9CA3AF] mb-1.5">
              Código de tu barbería
            </label>
            <input
              type="text"
              data-testid="tenant-slug-input"
              value={slugInput}
              onChange={(e) => {
                setErrorMsg('');
                setSlugInput(sanitizeSlugInput(e.target.value));
              }}
              onBlur={(e) => setSlugInput(normalizeShopSlug(e.target.value))}
              placeholder="ej. mi-barberia"
              autoCapitalize="none"
              autoCorrect="off"
              className="w-full px-4 py-3 rounded-xl bg-[#0A0C0F] border border-[#252A36] focus:border-[#10B981] focus:outline-none text-sm font-mono text-white"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-[#9CA3AF] mb-1.5">
              PIN de acceso (4 dígitos)
            </label>
            <div className="relative">
              <Lock size={16} className="absolute left-3.5 top-3.5 text-[#6B7280]" />
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                data-testid="tenant-pin-input"
                value={pinInput}
                onChange={(e) => {
                  setErrorMsg('');
                  setPinInput(e.target.value.replace(/\D/g, '').slice(0, 4));
                }}
                placeholder="••••"
                className="w-full pl-10 pr-4 py-3 rounded-xl bg-[#0A0C0F] border border-[#252A36] focus:border-[#10B981] focus:outline-none text-base font-mono tracking-[0.35em] text-white"
                required
              />
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/40 text-xs font-bold text-rose-300">
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            data-testid="tenant-login-submit"
            disabled={checking}
            className="w-full py-3.5 px-4 rounded-xl bg-[#10B981] hover:bg-[#34D399] text-[#07090C] text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition-all disabled:opacity-50"
          >
            <span>{checking ? 'Verificando acceso...' : 'Entrar a mi negocio'}</span>
            <ArrowRight size={16} />
          </button>
        </form>

        <div className="pt-4 border-t border-[#252A36] text-center">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#9CA3AF] hover:text-[#34D399] transition-colors"
          >
            <Sparkles size={13} />
            <span>Explorar demo interactiva →</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
