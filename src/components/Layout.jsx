import React, { useState, useEffect } from 'react';
import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  Scissors,
  Radio,
  Tv,
  Zap,
  Search,
  Image as ImageIcon,
  Star,
  QrCode,
  Lock,
  Scale,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
  Palette,
  Plus,
  MoreHorizontal,
  UserPlus,
  CalendarPlus,
  Clock,
  X,
  Sparkles,
} from 'lucide-react';
import WalkInKioskModal from './WalkInKioskModal';
import NoShowShieldModal from './NoShowShieldModal';
import CommandPalette from './CommandPalette';
import SuperAdminModal from './SuperAdminModal';
import QRPosterModal, { BarberPinLockModal } from './QRPosterModal';
import LegalComplianceModal from './LegalComplianceModal';
import ThemePickerModal from './ThemePickerModal';
import ClientModal from './ClientModal';
import MarketingStudioModal from './MarketingStudioModal';
import { useClients } from '../context/ClientContext';
import { useShop } from '../context/ShopContext';
import { soundFx } from '../lib/soundFx';

const BARBER_WALLPAPER_THEMES = [
  {
    id: 'urban',
    name: 'Estudio Urbano',
    url: 'https://images.unsplash.com/photo-1503951914875-452162b0f3f1?auto=format&fit=crop&q=85&w=1920',
    opacityClass: 'opacity-75',
  },
  {
    id: 'razor',
    name: 'Navaja & Luces',
    url: 'https://images.unsplash.com/photo-1585747860715-2ba37e788b70?auto=format&fit=crop&q=85&w=1920',
    opacityClass: 'opacity-75',
  },
  {
    id: 'club',
    name: 'Barber Club',
    url: 'https://images.unsplash.com/photo-1599351431202-1e0f0137899a?auto=format&fit=crop&q=85&w=1920',
    opacityClass: 'opacity-75',
  },
  {
    id: 'matte',
    name: 'Negro Mate',
    url: null,
    opacityClass: 'opacity-0',
  },
];

const Layout = () => {
  const [isKioskOpen, setIsKioskOpen] = useState(false);
  const [isNoShowOpen, setIsNoShowOpen] = useState(false);
  const [isCmdKOpen, setIsCmdKOpen] = useState(false);
  const [isQRPosterOpen, setIsQRPosterOpen] = useState(false);
  const [isPinLocked, setIsPinLocked] = useState(false);
  const [isLegalOpen, setIsLegalOpen] = useState(false);
  const [isThemeOpen, setIsThemeOpen] = useState(false);
  const [isMarketingOpen, setIsMarketingOpen] = useState(false);
  const [showMoreTools, setShowMoreTools] = useState(false);
  const [isQuickCreateOpen, setIsQuickCreateOpen] = useState(false);
  const [isMobileMoreOpen, setIsMobileMoreOpen] = useState(false);
  const [isQuickClientModalOpen, setIsQuickClientModalOpen] = useState(false);

  const [wallpaperIdx, setWallpaperIdx] = useState(() => {
    try {
      const saved = localStorage.getItem('kutz_wallpaper_idx');
      const parsed = saved ? parseInt(saved, 10) : 0;
      return parsed >= 0 && parsed < BARBER_WALLPAPER_THEMES.length ? parsed : 0;
    } catch {
      return 0;
    }
  });

  const { clients, addClient } = useClients();
  const {
    activeShop,
    activeShopSlug,
    isSuperAdminOpen,
    openSuperAdmin,
    closeSuperAdmin,
    needsPinSync,
    verifyAndUnlockShopPin,
    toggleWalkInOpen,
  } = useShop();

  const walkInOpen = activeShop?.walkInOpen !== false;
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsCmdKOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleCycleWallpaper = () => {
    soundFx.playClick();
    soundFx.triggerHaptic(10);
    setWallpaperIdx((prev) => {
      const next = (prev + 1) % BARBER_WALLPAPER_THEMES.length;
      try {
        localStorage.setItem('kutz_wallpaper_idx', String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleToggleWalkIn = () => {
    soundFx.playClick();
    if (toggleWalkInOpen) toggleWalkInOpen();
  };

  const currentWallpaper = BARBER_WALLPAPER_THEMES[wallpaperIdx] || BARBER_WALLPAPER_THEMES[0];
  const starClient = clients.find((c) => c.isVip || c.bonos?.some((b) => b.totalSessions - b.usedSessions > 0)) || clients[0];

  const mainNav = [
    { path: '/', icon: LayoutDashboard, label: 'Hoy', desktopLabel: 'Salón Hoy' },
    { path: '/clients', icon: Users, label: 'Clientes', desktopLabel: 'Clientes' },
  ];

  return (
    <div className="flex h-screen min-h-[100dvh] bg-[#0A0C0F] text-[#F3F4F6] overflow-hidden relative">
      {/* Fondo Atmosférico Real */}
      <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden select-none" aria-hidden="true">
        {currentWallpaper.url && (
          <img
            key={currentWallpaper.id}
            src={currentWallpaper.url}
            alt=""
            className={`w-full h-full object-cover object-center ${currentWallpaper.opacityClass} filter saturate-105 contrast-105 transition-all duration-700 ease-out`}
            loading="eager"
          />
        )}
        <div
          className="absolute inset-0 opacity-[0.02] mix-blend-overlay"
          style={{
            backgroundImage: 'radial-gradient(rgba(255, 255, 255, 0.25) 1px, transparent 1px)',
            backgroundSize: '24px 24px',
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#0A0C0F]/45 via-[#0A0C0F]/30 to-[#0A0C0F]/55" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-[#10B981]/10 via-transparent to-[#0A0C0F]/45" />
      </div>

      {/* Sidebar Escritorio — Limpia y 100% Barbería */}
      <aside className="hidden md:flex w-72 bg-[#101318]/85 backdrop-blur-sm border-r border-[#252A36] flex-col justify-between shadow-[6px_0_35px_rgba(0,0,0,0.65)] z-20">
        <div className="overflow-y-auto no-scrollbar">
          {/* Marca */}
          <div className="p-5 border-b border-[#252A36]">
            <div className="flex items-center space-x-3">
              <div className="w-11 h-11 rounded-xl bg-[#10B981] text-[#07090C] flex items-center justify-center shadow-[3px_3px_0px_#065F46] shrink-0">
                <Scissors size={22} strokeWidth={2.5} />
              </div>
              <div className="min-w-0">
                <h1 className="text-xl font-serif font-bold tracking-tight text-white leading-none truncate">
                  KUTZ <span className="text-[#10B981]">Barber</span>
                </h1>
                <p className="text-xs text-[#9CA3AF] mt-1 font-medium truncate">
                  Control diario de barbería
                </p>
              </div>
            </div>

            {/* Estado del Local en 1 Toque (sincronizado con servidor) */}
            <button
              type="button"
              onClick={handleToggleWalkIn}
              className={`mt-3 w-full px-3.5 py-2.5 rounded-xl border flex items-center justify-between transition-all cursor-pointer ${
                walkInOpen
                  ? 'bg-[#10B981]/15 border-[#10B981]/50 hover:bg-[#10B981]/25'
                  : 'bg-[#F59E0B]/15 border-[#F59E0B]/50 hover:bg-[#F59E0B]/25'
              }`}
              title="Toca para cambiar si aceptas clientes sin cita hoy"
            >
              <div className="flex items-center space-x-2">
                <Radio size={15} className={walkInOpen ? 'text-[#10B981] animate-pulse' : 'text-[#F59E0B]'} />
                <span className="text-xs font-semibold text-white">
                  {walkInOpen ? 'Abiertos · Sin cita' : 'Solo con cita previa'}
                </span>
              </div>
              <span
                className={`text-xs font-bold px-2 py-0.5 rounded-md ${
                  walkInOpen ? 'bg-[#10B981] text-[#07090C]' : 'bg-[#F59E0B] text-[#07090C]'
                }`}
              >
                {walkInOpen ? 'ON' : 'CITA'}
              </span>
            </button>
          </div>

          {/* Navegación Principal */}
          <nav className="p-4 space-y-2">
            <p className="px-2 pb-1 text-xs font-semibold text-[#9CA3AF]">Menú diario</p>

            {mainNav.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  end={item.path === '/'}
                  onClick={() => soundFx.playClick()}
                  className={({ isActive }) => {
                    const isTabActive = isActive || (item.path === '/' && location.pathname === '/dashboard');
                    return `flex items-center space-x-3 px-4 py-3.5 rounded-xl text-sm font-bold transition-all duration-150 ${
                      isTabActive
                        ? 'bg-[#10B981] text-[#07090C] shadow-[3px_3px_0px_#065F46]'
                        : 'text-[#E5E7EB] bg-[#141820]/70 hover:bg-[#1B202B] hover:text-white border border-transparent hover:border-[#252A36]'
                    }`;
                  }}
                >
                  <Icon size={19} />
                  <span>{item.desktopLabel}</span>
                </NavLink>
              );
            })}

            <button
              type="button"
              onClick={() => {
                soundFx.playClick();
                setIsQuickClientModalOpen(true);
              }}
              className="w-full px-4 py-3 rounded-xl bg-[#141820]/90 hover:bg-[#1B202B] border border-[#10B981]/40 text-sm font-semibold text-[#34D399] flex items-center space-x-3 transition-all cursor-pointer"
            >
              <UserPlus size={18} />
              <span>+ Nuevo cliente</span>
            </button>

            <div className="pt-3 space-y-2">
              <button
                type="button"
                onClick={() => {
                  soundFx.playClick();
                  setIsQRPosterOpen(true);
                }}
                className="w-full px-3.5 py-3.5 rounded-xl bg-[#10B981]/15 hover:bg-[#10B981]/25 border border-[#10B981]/50 flex items-center space-x-3 text-left transition-all cursor-pointer"
              >
                <div className="w-9 h-9 rounded-lg bg-[#10B981] text-[#07090C] flex items-center justify-center shrink-0">
                  <QrCode size={18} />
                </div>
                <div className="min-w-0">
                  <span className="text-sm font-bold text-white block leading-tight">Compartir Reservas</span>
                  <span className="text-xs text-[#34D399] block truncate">WhatsApp, Instagram y QR</span>
                </div>
              </button>

              <button
                type="button"
                data-testid="toggle-more-tools"
                onClick={() => {
                  soundFx.playClick();
                  setShowMoreTools((v) => !v);
                }}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#141820]/90 hover:bg-[#1B202B] border border-[#252A36] flex items-center justify-between text-left transition-all cursor-pointer text-xs font-semibold text-[#D1D5DB]"
              >
                <span className="flex items-center gap-2">
                  <SlidersHorizontal size={15} className="text-[#10B981]" />
                  <span>Más herramientas</span>
                </span>
                {showMoreTools ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
              </button>

              {showMoreTools && (
                <div className="space-y-2 pl-1 pt-1">
                  <button
                    type="button"
                    data-testid="open-marketing-studio-desktop"
                    onClick={() => {
                      soundFx.playClick();
                      setIsMarketingOpen(true);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#10B981]/12 hover:bg-[#10B981]/20 border border-[#10B981]/45 flex items-center space-x-3 text-left transition-all cursor-pointer"
                  >
                    <div className="w-8 h-8 rounded-lg bg-[#10B981] text-[#07090C] flex items-center justify-center shrink-0">
                      <Sparkles size={16} />
                    </div>
                    <div className="min-w-0">
                      <span className="text-sm font-bold text-white block leading-tight">Estudio Marketing 9:16</span>
                      <span className="text-xs text-[#34D399] block truncate">Publicar en Citas &amp; Carteles Redes</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    data-testid="open-theme-picker"
                    onClick={() => {
                      soundFx.playClick();
                      setIsThemeOpen(true);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#141820]/80 hover:bg-[#1B202B] border border-[#252A36] hover:border-[#10B981]/60 flex items-center space-x-3 text-left transition-all cursor-pointer"
                  >
                    <div className="w-8 h-8 rounded-lg bg-[#10B981]/15 text-[#10B981] flex items-center justify-center shrink-0">
                      <Palette size={16} />
                    </div>
                    <div className="min-w-0">
                      <span className="text-sm font-semibold text-white block leading-tight">Estilo y Colores</span>
                      <span className="text-xs text-[#9CA3AF] block truncate">5 estilos y modo claro</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      soundFx.playClick();
                      setIsKioskOpen(true);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#141820]/80 hover:bg-[#1B202B] border border-[#252A36] hover:border-[#10B981]/60 flex items-center space-x-3 text-left transition-all cursor-pointer"
                  >
                    <div className="w-8 h-8 rounded-lg bg-[#10B981]/15 text-[#10B981] flex items-center justify-center shrink-0">
                      <Tv size={16} />
                    </div>
                    <div className="min-w-0">
                      <span className="text-sm font-semibold text-white block leading-tight">Pantalla TV</span>
                      <span className="text-xs text-[#9CA3AF] block truncate">Turnos en sala</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      soundFx.playClick();
                      setIsNoShowOpen(true);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#141820]/80 hover:bg-[#1B202B] border border-[#252A36] hover:border-[#F59E0B]/60 flex items-center space-x-3 text-left transition-all cursor-pointer"
                  >
                    <div className="w-8 h-8 rounded-lg bg-[#F59E0B]/15 text-[#F59E0B] flex items-center justify-center shrink-0">
                      <Zap size={16} />
                    </div>
                    <div className="min-w-0">
                      <span className="text-sm font-semibold text-white block leading-tight">Rellenar Huecos</span>
                      <span className="text-xs text-[#9CA3AF] block truncate">Avisar si cancelan</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      soundFx.playClick();
                      openSuperAdmin();
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#141820]/80 hover:bg-[#1B202B] border border-[#252A36] hover:border-[#10B981]/60 flex items-center space-x-3 text-left transition-all cursor-pointer"
                  >
                    <div className="w-8 h-8 rounded-lg bg-[#10B981]/15 text-[#10B981] flex items-center justify-center shrink-0">
                      <Lock size={16} />
                    </div>
                    <div className="min-w-0">
                      <span className="text-sm font-semibold text-white block leading-tight">Multi-Barbería</span>
                      <span className="text-xs text-[#9CA3AF] block truncate">Gestión de locales</span>
                    </div>
                  </button>
                </div>
              )}
            </div>
          </nav>
        </div>

        {/* Pie Sidebar */}
        <div className="p-4 border-t border-[#252A36] space-y-2.5 bg-[#0E1117]/80">
          {starClient && (
            <button
              type="button"
              onClick={() => {
                soundFx.playClick();
                navigate(`/clients/${starClient.id}`);
              }}
              className="w-full px-3 py-2.5 rounded-xl bg-[#141820] hover:bg-[#1B202B] border border-[#10B981]/40 flex items-center justify-between text-left transition-all cursor-pointer"
            >
              <div className="flex items-center space-x-2 min-w-0">
                <Star size={14} className="text-[#10B981] fill-[#10B981] shrink-0" />
                <span className="text-xs font-semibold text-white truncate">
                  Ficha: {starClient.name.split(' ')[0]}
                </span>
              </div>
              <span className="text-xs font-semibold text-[#34D399] shrink-0">Abrir →</span>
            </button>
          )}

          <div className="flex items-center justify-between px-1 text-xs text-[#9CA3AF]">
            <span className="font-semibold truncate">{activeShop?.name || 'KUTZ Barber'}</span>
            <span className={activeShop?.status === 'paused' ? 'text-[#F59E0B] font-semibold' : 'text-[#34D399] font-semibold'}>
              ● {activeShop?.status === 'paused' ? 'Pausado' : 'Online'}
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              soundFx.playClick();
              setIsLegalOpen(true);
            }}
            className="w-full px-3 py-2 rounded-xl bg-[#141820]/70 hover:bg-[#1B202B] border border-[#252A36] text-xs font-semibold text-[#9CA3AF] hover:text-[#34D399] flex items-center justify-center gap-1.5 transition-all cursor-pointer"
          >
            <Scale size={13} />
            <span>Legal &amp; RGPD · DPA</span>
          </button>
        </div>
      </aside>

      {/* Zona Principal */}
      <div className="flex-1 flex flex-col h-screen min-h-[100dvh] overflow-hidden relative z-10 min-w-0">
        {/* Barra Superior Limpia (0px overflow en 375px y 390px) */}
        <header className="bg-[#101318]/80 backdrop-blur-sm border-b border-[#252A36] px-3 sm:px-6 py-2.5 flex items-center justify-between gap-2 z-30">
          <div className="flex items-center space-x-2 min-w-0 flex-1 md:hidden">
            <div className="w-8 h-8 rounded-xl bg-[#10B981] text-[#07090C] shadow-[2px_2px_0px_#065F46] flex items-center justify-center shrink-0">
              <Scissors size={16} strokeWidth={2.5} />
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="text-sm font-serif font-bold text-white leading-tight truncate">
                {activeShop?.name || 'KUTZ Barber'}
              </h1>
              <button
                type="button"
                onClick={handleToggleWalkIn}
                className="text-xs font-semibold text-[#34D399] block truncate cursor-pointer"
              >
                {walkInOpen ? 'Abiertos (Sin cita)' : 'Solo con cita'}
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              soundFx.playClick();
              setIsCmdKOpen(true);
            }}
            className="hidden md:flex items-center justify-between flex-1 max-w-md px-4 py-2 rounded-xl bg-[#141820]/90 hover:bg-[#1B202B] border border-[#252A36] hover:border-[#10B981]/50 text-xs text-[#9CA3AF] hover:text-white transition-all cursor-pointer"
          >
            <span className="flex items-center space-x-2.5 truncate">
              <Search size={15} className="text-[#10B981]" />
              <span className="truncate">Buscar cliente, teléfono o corte...</span>
            </span>
            <span className="text-xs font-mono bg-[#0A0C0F] px-2 py-0.5 rounded border border-[#252A36] text-[#9CA3AF] shrink-0">
              Ctrl+K
            </span>
          </button>

          <div className="flex items-center space-x-1.5 sm:space-x-2 shrink-0">
            <div className="hidden md:flex px-3 py-2 min-h-[40px] rounded-xl bg-[#141820]/90 border border-[#252A36] text-xs font-semibold text-white items-center space-x-2">
              <span className={`w-2 h-2 rounded-full ${activeShop?.status === 'paused' ? 'bg-[#F59E0B]' : 'bg-[#10B981] animate-pulse'}`} />
              <span className="truncate max-w-[180px]">{activeShop?.name || activeShopSlug}</span>
            </div>

            <button
              type="button"
              onClick={() => {
                soundFx.playClick();
                setIsQRPosterOpen(true);
              }}
              className="px-2.5 sm:px-3 py-2 min-h-[40px] rounded-xl bg-[#10B981] hover:bg-[#34D399] text-[#07090C] text-xs font-bold flex items-center space-x-1 transition-all cursor-pointer shadow-sm shrink-0"
              title="Compartir enlace y cartel QR"
            >
              <QrCode size={15} />
              <span>Mi QR</span>
            </button>

            <button
              type="button"
              onClick={() => {
                soundFx.playClick();
                setIsCmdKOpen(true);
              }}
              className="md:hidden p-2 min-h-[40px] min-w-[38px] rounded-xl bg-[#141820] border border-[#252A36] text-[#D1D5DB] flex items-center justify-center shrink-0 cursor-pointer"
              aria-label="Buscar cliente"
            >
              <Search size={16} />
            </button>

            <button
              type="button"
              onClick={() => {
                soundFx.playClick();
                setIsThemeOpen(true);
              }}
              className="hidden sm:flex p-2 sm:px-3 sm:py-2 min-h-[40px] min-w-[38px] rounded-xl bg-[#141820]/90 hover:bg-[#1B202B] border border-[#252A36] hover:border-[#10B981]/50 text-xs font-semibold text-white items-center justify-center space-x-1.5 transition-all cursor-pointer shrink-0"
              title="Cambiar estilo y colores"
            >
              <Palette size={15} className="text-[#10B981]" />
              <span>Estilo</span>
            </button>

            <button
              type="button"
              onClick={handleCycleWallpaper}
              className="hidden lg:flex px-3 py-2 min-h-[40px] rounded-xl bg-[#141820]/90 hover:bg-[#1B202B] border border-[#252A36] hover:border-[#10B981]/50 text-xs font-semibold text-white items-center justify-center space-x-1.5 transition-all cursor-pointer shrink-0"
              title="Cambiar foto de fondo"
            >
              <ImageIcon size={15} className="text-[#10B981]" />
              <span>{currentWallpaper.name}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                soundFx.playClick();
                setIsLegalOpen(true);
              }}
              className="md:hidden p-2 min-h-[40px] min-w-[36px] rounded-xl bg-[#141820]/90 hover:bg-[#1B202B] border border-[#252A36] hover:border-[#10B981]/50 text-[#9CA3AF] hover:text-[#34D399] flex items-center justify-center transition-all cursor-pointer shrink-0"
              title="Legal y RGPD"
              aria-label="Legal y RGPD"
            >
              <Scale size={15} />
            </button>

            <button
              type="button"
              onClick={() => {
                soundFx.playClick();
                setIsPinLocked(true);
              }}
              className="p-2 min-h-[40px] min-w-[36px] rounded-xl bg-[#141820]/90 hover:bg-[#1B202B] border border-[#252A36] hover:border-[#F59E0B]/50 text-[#9CA3AF] hover:text-[#FBBF24] flex items-center justify-center transition-all cursor-pointer shrink-0"
              title="Bloquear con PIN"
              aria-label="Bloquear con PIN"
            >
              <Lock size={15} />
            </button>
          </div>
        </header>

        {/* Contenido Principal */}
        <main className="flex-1 overflow-y-auto overflow-x-hidden pb-24 md:pb-10 scroll-smooth">
          <div className="max-w-6xl mx-auto p-3.5 sm:p-6 lg:p-8">
            <Outlet
              context={{
                openKiosk: () => setIsKioskOpen(true),
                openNoShow: () => setIsNoShowOpen(true),
                openQRPoster: () => setIsQRPosterOpen(true),
                openThemePicker: () => setIsThemeOpen(true),
                openMarketingStudio: () => setIsMarketingOpen(true),
                openNewClientModal: () => setIsQuickClientModalOpen(true),
                lockScreen: () => setIsPinLocked(true),
                activeVertical: 'barber',
                isFemale: false,
              }}
            />
          </div>
        </main>

        {/* BARRA INFERIOR MÓVIL DIARIA: Hoy · Clientes · + Nuevo · Más */}
        <nav
          data-testid="mobile-bottom-nav"
          className="md:hidden fixed bottom-0 left-0 right-0 bg-[#101318]/96 backdrop-blur-lg border-t border-[#252A36] grid grid-cols-4 pt-2 px-2 z-40 shadow-[0_-4px_25px_rgba(0,0,0,0.65)]"
          style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
        >
          {mainNav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.path}
                to={item.path}
                end={item.path === '/'}
                onClick={() => {
                  soundFx.playClick();
                  setIsQuickCreateOpen(false);
                  setIsMobileMoreOpen(false);
                }}
                className={({ isActive }) => {
                  const isTabActive = isActive || (item.path === '/' && location.pathname === '/dashboard');
                  return `flex flex-col items-center justify-center py-1.5 rounded-xl transition-all ${
                    isTabActive ? 'text-[#10B981] font-bold' : 'text-[#9CA3AF]'
                  }`;
                }}
              >
                <Icon size={20} />
                <span className="text-xs mt-1">{item.label}</span>
              </NavLink>
            );
          })}

          <button
            type="button"
            data-testid="mobile-nav-new"
            onClick={() => {
              soundFx.playClick();
              setIsMobileMoreOpen(false);
              setIsQuickCreateOpen((v) => !v);
            }}
            className={`flex flex-col items-center justify-center py-1.5 rounded-xl transition-all cursor-pointer ${
              isQuickCreateOpen ? 'text-[#34D399] font-bold' : 'text-[#10B981] font-bold'
            }`}
          >
            <span className="w-7 h-7 rounded-full bg-[#10B981] text-[#07090C] flex items-center justify-center shadow-md -mt-1">
              <Plus size={18} strokeWidth={2.8} />
            </span>
            <span className="text-xs mt-0.5">Nuevo</span>
          </button>

          <button
            type="button"
            data-testid="mobile-nav-more"
            onClick={() => {
              soundFx.playClick();
              setIsQuickCreateOpen(false);
              setIsMobileMoreOpen((v) => !v);
            }}
            className={`flex flex-col items-center justify-center py-1.5 rounded-xl transition-all cursor-pointer ${
              isMobileMoreOpen ? 'text-[#10B981] font-bold' : 'text-[#9CA3AF]'
            }`}
          >
            <MoreHorizontal size={20} />
            <span className="text-xs mt-1">Más</span>
          </button>
        </nav>
      </div>

      {/* SHEET "+ NUEVO" EN MÓVIL (1 toque: Nuevo Cliente / Nueva Cita / Turno Hoy) */}
      {isQuickCreateOpen && (
        <div
          onClick={() => setIsQuickCreateOpen(false)}
          className="md:hidden fixed inset-0 bg-[#07080B]/70 backdrop-blur-xs z-50 flex items-end"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full bg-[#161920] border-t border-[#262B36] rounded-t-3xl p-5 pb-8 space-y-3 shadow-2xl animate-in slide-in-from-bottom-6"
          >
            <div className="flex items-center justify-between pb-2 border-b border-[#262B36]">
              <h3 className="text-base font-serif font-bold text-white">Crear en 1 toque</h3>
              <button
                type="button"
                onClick={() => setIsQuickCreateOpen(false)}
                className="p-2 rounded-xl bg-[#1C2029] text-[#9CA3AF] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                soundFx.playClick();
                setIsQuickCreateOpen(false);
                setIsQuickClientModalOpen(true);
              }}
              className="w-full p-4 rounded-2xl bg-[#10B981]/15 border border-[#10B981]/50 flex items-center gap-3.5 text-left cursor-pointer"
            >
              <div className="w-10 h-10 rounded-xl bg-[#10B981] text-[#07090C] flex items-center justify-center shrink-0">
                <UserPlus size={20} />
              </div>
              <div>
                <p className="text-sm font-bold text-white">Nuevo Cliente</p>
                <p className="text-xs text-[#34D399]">Foto, nombre, WhatsApp y corte en 4 pasos</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                soundFx.playClick();
                setIsQuickCreateOpen(false);
                navigate('/?quick=appointment');
              }}
              className="w-full p-4 rounded-2xl bg-[#1C2029] border border-[#262B36] flex items-center gap-3.5 text-left cursor-pointer"
            >
              <div className="w-10 h-10 rounded-xl bg-[#3B82F6]/20 text-[#60A5FA] flex items-center justify-center shrink-0">
                <CalendarPlus size={20} />
              </div>
              <div>
                <p className="text-sm font-bold text-white">Nueva Cita en Agenda</p>
                <p className="text-xs text-[#9CA3AF]">Apuntar hora en el calendario táctil</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                soundFx.playClick();
                setIsQuickCreateOpen(false);
                navigate('/?quick=walkin');
              }}
              className="w-full p-4 rounded-2xl bg-[#1C2029] border border-[#262B36] flex items-center gap-3.5 text-left cursor-pointer"
            >
              <div className="w-10 h-10 rounded-xl bg-[#F59E0B]/20 text-[#FBBF24] flex items-center justify-center shrink-0">
                <Clock size={20} />
              </div>
              <div>
                <p className="text-sm font-bold text-white">Turno Hoy (Sin cita)</p>
                <p className="text-xs text-[#9CA3AF]">Añadir a la cola de espera del local</p>
              </div>
            </button>
          </div>
        </div>
      )}

      {/* SHEET "MÁS" EN MÓVIL */}
      {isMobileMoreOpen && (
        <div
          onClick={() => setIsMobileMoreOpen(false)}
          className="md:hidden fixed inset-0 bg-[#07080B]/70 backdrop-blur-xs z-50 flex items-end"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full bg-[#161920] border-t border-[#262B36] rounded-t-3xl p-5 pb-8 space-y-2.5 shadow-2xl animate-in slide-in-from-bottom-6"
          >
            <div className="flex items-center justify-between pb-2 border-b border-[#262B36]">
              <h3 className="text-base font-serif font-bold text-white">Más herramientas</h3>
              <button
                type="button"
                onClick={() => setIsMobileMoreOpen(false)}
                className="p-2 rounded-xl bg-[#1C2029] text-[#9CA3AF] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {[
              {
                icon: Sparkles,
                title: 'Estudio Marketing 9:16',
                sub: 'Publicar en el Tablón de Citas + Carteles IG/WhatsApp',
                testId: 'open-marketing-studio-btn',
                highlight: true,
                action: () => setIsMarketingOpen(true),
              },
              {
                icon: QrCode,
                title: 'Compartir Reservas (QR & WhatsApp)',
                sub: 'Enlace directo y cartel imprimible',
                action: () => setIsQRPosterOpen(true),
              },
              {
                icon: Palette,
                title: 'Estilo y Colores',
                sub: '5 estilos y modo claro',
                action: () => setIsThemeOpen(true),
              },
              {
                icon: Tv,
                title: 'Pantalla TV (Sala de espera)',
                sub: 'Turnos en grande para el local',
                action: () => setIsKioskOpen(true),
              },
              {
                icon: Zap,
                title: 'Rellenar Huecos',
                sub: 'Avisar rápido si alguien cancela',
                action: () => setIsNoShowOpen(true),
              },
              {
                icon: ImageIcon,
                title: `Cambiar Fondo (${currentWallpaper.name})`,
                sub: 'Alternar fondo del estudio',
                action: handleCycleWallpaper,
              },
              {
                icon: Scale,
                title: 'Legal & RGPD · Contrato DPA',
                sub: 'Privacidad y cumplimiento España/UE',
                action: () => setIsLegalOpen(true),
              },
              {
                icon: Lock,
                title: 'Acceder a otro negocio',
                sub: 'Entrar con código y PIN propio',
                action: () => navigate('/entrar'),
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.title}
                  type="button"
                  data-testid={item.testId || undefined}
                  onClick={() => {
                    soundFx.playClick();
                    setIsMobileMoreOpen(false);
                    item.action();
                  }}
                  className={`w-full p-3.5 rounded-2xl border flex items-center gap-3 text-left cursor-pointer ${
                    item.highlight
                      ? 'bg-[#10B981]/12 border-[#10B981]/50'
                      : 'bg-[#1C2029] border-[#262B36]'
                  }`}
                >
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      item.highlight
                        ? 'bg-[#10B981] text-[#07090C]'
                        : 'bg-[#10B981]/15 text-[#34D399]'
                    }`}
                  >
                    <Icon size={18} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white truncate">{item.title}</p>
                    <p className="text-xs text-[#9CA3AF] truncate">{item.sub}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Modales */}
      <WalkInKioskModal isOpen={isKioskOpen} onClose={() => setIsKioskOpen(false)} />
      <NoShowShieldModal isOpen={isNoShowOpen} onClose={() => setIsNoShowOpen(false)} />

      <CommandPalette
        isOpen={isCmdKOpen}
        onClose={() => setIsCmdKOpen(false)}
        onOpenKiosk={() => setIsKioskOpen(true)}
        onOpenNoShow={() => setIsNoShowOpen(true)}
      />

      <SuperAdminModal isOpen={isSuperAdminOpen} onClose={closeSuperAdmin} />

      <QRPosterModal
        isOpen={isQRPosterOpen}
        onClose={() => setIsQRPosterOpen(false)}
        onLockScreen={() => setIsPinLocked(true)}
      />

      <LegalComplianceModal
        isOpen={isLegalOpen}
        onClose={() => setIsLegalOpen(false)}
        shop={activeShop}
        shopSlug={activeShopSlug}
        publicOnly={false}
      />

      <ThemePickerModal isOpen={isThemeOpen} onClose={() => setIsThemeOpen(false)} />

      <MarketingStudioModal isOpen={isMarketingOpen} onClose={() => setIsMarketingOpen(false)} />

      <ClientModal
        isOpen={isQuickClientModalOpen}
        onClose={() => setIsQuickClientModalOpen(false)}
        onSubmit={(clientData) => {
          const created = addClient(clientData);
          setIsQuickClientModalOpen(false);
          if (created?.id) navigate(`/clients/${created.id}`);
        }}
      />

      <BarberPinLockModal
        isOpen={isPinLocked || needsPinSync}
        expectedPin={activeShop?.pin || '1234'}
        shopName={activeShop?.name || 'KUTZ Barber'}
        onVerifyPin={verifyAndUnlockShopPin}
        onCancel={isPinLocked && !needsPinSync ? () => setIsPinLocked(false) : null}
        onUnlock={() => setIsPinLocked(false)}
      />
    </div>
  );
};

export default Layout;
