import React, { useState } from 'react';
import { Search, Plus, User, Flame, Ticket, Zap } from 'lucide-react';
import ClientModal from '../components/ClientModal';
import ClientBentoCard from '../components/ClientBentoCard';
import { useClients, getFadeAlert, normalizeText } from '../context/ClientContext';
import { soundFx } from '../lib/soundFx';

/**
 * Directorio Visual de Clientes con Tarjetas 3D Giratorias
 */
const Clients = () => {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState('all'); // 'all' | 'vip' | 'urgent' | 'walkin'
  const { clients, addClient } = useClients();

  const handleCreateClient = (newClientData) => {
    addClient(newClientData);
    setIsModalOpen(false);
  };

  const filteredClients = clients.filter((c) => {
    const q = normalizeText(searchQuery);
    const clientName = normalizeText(c.name || '');
    const clientPhone = (c.phone || '').toString();
    const formula = normalizeText(c.treatments?.[0]?.formula || '');
    const treatment = normalizeText(c.treatment || '');

    const matchesSearch =
      !q ||
      clientName.includes(q) ||
      (clientPhone && clientPhone.includes(q)) ||
      formula.includes(q) ||
      treatment.includes(q);

    if (!matchesSearch) return false;

    if (activeFilter === 'urgent' || activeFilter === 'overdue') {
      const alert = getFadeAlert(c);
      return (
        alert.requiresRetouch ||
        alert.alertLevel === 'urgent' ||
        alert.alertLevel === 'warning'
      );
    }
    if (activeFilter === 'vip') {
      return c.bonos?.some((b) => b.totalSessions - b.usedSessions > 0);
    }
    if (activeFilter === 'walkin') {
      return (
        !c.bonos ||
        c.bonos.length === 0 ||
        c.bonos.every((b) => b.totalSessions - b.usedSessions <= 0) ||
        c.isWalkInOnly
      );
    }
    return true;
  });

  const filterTabs = [
    { id: 'all', label: `Todos (${clients.length})`, icon: User },
    { id: 'vip', label: 'Con Bono VIP', icon: Ticket },
    { id: 'urgent', label: 'Toca Repaso', icon: Flame },
    { id: 'walkin', label: 'Sin Bono', icon: Zap },
  ];

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <header className="luxury-card p-5 sm:p-6 border-l-4 border-l-[#10B981] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-serif font-bold text-white tracking-tight">
            Tus Clientes
          </h1>
          <p className="text-sm text-[#D1D5DB] mt-1">
            Toca una tarjeta para ver su corte habitual o abre su ficha para fotos, bonos y datos.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            soundFx.playClick();
            setIsModalOpen(true);
          }}
          className="btn-author self-start sm:self-auto cursor-pointer shrink-0"
        >
          <Plus size={17} />
          <span>Nuevo Cliente</span>
        </button>
      </header>

      {/* Buscador & Filtros */}
      <div className="space-y-3">
        <div className="relative w-full">
          <Search
            className="absolute left-4 top-1/2 -translate-y-1/2 text-[#10B981]"
            size={18}
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar por nombre, móvil o corte (ej. Skin Fade, #0.5)..."
            className="w-full pl-11 pr-4 py-3.5 bg-[#141820]/90 backdrop-blur-md border border-[#262C3A] rounded-xl text-sm text-white placeholder-[#9CA3AF] focus:outline-none focus:border-[#10B981] transition-all"
          />
        </div>

        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {filterTabs.map((tab) => {
            const isActive = activeFilter === tab.id;
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  soundFx.playClick();
                  setActiveFilter(tab.id);
                }}
                className={`px-4 py-2.5 rounded-xl text-xs font-bold shrink-0 transition-all cursor-pointer border flex items-center gap-1.5 tabular-nums ${
                  isActive
                    ? 'bg-[#10B981] text-[#07090C] border-[#34D399]'
                    : 'bg-[#141820]/90 backdrop-blur-md text-[#D1D5DB] border-[#262C3A] hover:text-white'
                }`}
              >
                <Icon size={14} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Rejilla de Tarjetas 3D */}
      {filteredClients.length === 0 ? (
        <div className="luxury-card p-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-xl bg-[#10B981]/15 text-[#10B981] flex items-center justify-center mx-auto">
            <User size={22} />
          </div>
          <h3 className="text-lg font-serif font-bold text-white">No hay clientes aquí</h3>
          <p className="text-sm text-[#9CA3AF] max-w-sm mx-auto">
            Limpia el buscador o pulsa “Nuevo Cliente” arriba para crear tu primera ficha.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredClients.map((client) => {
            const isHero = Boolean(client.isHero || client.isVip);
            return (
              <div
                key={client.id}
                className={isHero ? 'col-span-1 md:col-span-2' : 'col-span-1'}
              >
                <ClientBentoCard client={client} isHero={isHero} />
              </div>
            );
          })}
        </div>
      )}

      <ClientModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSubmit={handleCreateClient}
      />
    </div>
  );
};

export default Clients;
