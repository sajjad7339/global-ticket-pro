import { Calendar, Compass, Home, ShieldCheck, Ticket, User } from 'lucide-react';
import { useApp, type ActiveView } from '../context/AppContext';
import { t } from '../i18n/translations';

export function Navbar() {
  const { firebaseUser, profile, isAdmin, activeView, setActiveView, language } = useApp();

  const navItems: { id: ActiveView; label: string }[] = [
    { id: 'explore', label: t(language, 'explore') },
    { id: 'my_tickets', label: t(language, 'myTickets') },
    { id: 'organizer', label: t(language, 'organize') },
    { id: 'seller', label: t(language, 'sellerPortal') },
    { id: 'players', label: t(language, 'tournaments') },
    { id: 'scanner', label: t(language, 'qrScanner') },
    ...(isAdmin ? [{ id: 'admin' as ActiveView, label: t(language, 'admin') }] : []),
  ];

  const handlePrimaryAuth = () => {
    setActiveView('profile');
  };

  return (
    <>
      <header className="sticky top-0 z-40 bg-[#09142B] border-b border-white/10 text-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
          <button
            type="button"
            onClick={() => setActiveView('home')}
            className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 hover:text-[#EAB308] transition-colors cursor-pointer"
          >
            {t(language, 'brand')}
          </button>

          <nav className="hidden md:flex items-center gap-5 lg:gap-6 text-xs lg:text-sm font-medium text-slate-300">
            {navItems.map((item) => {
              const active = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveView(item.id)}
                  className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                    active
                      ? 'text-white border-[#EAB308]'
                      : 'border-transparent hover:text-white hover:border-white/30'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handlePrimaryAuth}
              className="px-4 py-2 text-xs font-semibold bg-[#2563EB] hover:bg-blue-500 text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {firebaseUser ? profile?.fullName?.split(' ')[0] || t(language, 'profile') : t(language, 'signIn')}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Bottom Navigation (<= 15% viewport height) */}
      <nav
        aria-label="Mobile Navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-[#09142B] border-t border-white/10 text-slate-300 grid grid-cols-5 h-14"
      >
        {[
          { id: 'home' as ActiveView, label: 'Home', Icon: Home },
          { id: 'explore' as ActiveView, label: t(language, 'explore'), Icon: Compass },
          { id: 'my_tickets' as ActiveView, label: t(language, 'myTickets'), Icon: Ticket },
          {
            id: (isAdmin ? 'admin' : 'organizer') as ActiveView,
            label: isAdmin ? t(language, 'admin') : 'Organize',
            Icon: isAdmin ? ShieldCheck : Calendar,
          },
          { id: 'profile' as ActiveView, label: t(language, 'profile'), Icon: User },
        ].map(({ id, label, Icon }) => {
          const active = activeView === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveView(id)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                active ? 'text-[#EAB308]' : 'text-slate-300 hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="truncate max-w-[68px]">{label}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
