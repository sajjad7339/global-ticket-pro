import { useMemo, useState } from 'react';
import { Globe, Search, Shield, Ticket, Trophy } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { EVENT_CATEGORIES, HERO_BANNER_IMAGE } from '../data/catalog';
import { LANGUAGES, t } from '../i18n/translations';
import type { CategoryGroup, LanguageCode } from '../types/models';
import { EventCard } from './EventCard';

export function MarketplaceHome({ mode }: { mode: 'home' | 'explore' }) {
  const {
    events,
    countries,
    currencies,
    selectedCountry,
    setSelectedCountry,
    selectedCurrency,
    setSelectedCurrency,
    language,
    setLanguage,
    setActiveView,
  } = useApp();

  const [searchQuery, setSearchQuery] = useState('');
  const [groupFilter, setGroupFilter] = useState<'ALL' | CategoryGroup>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [dateFilter, setDateFilter] = useState<string>('');
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const visibleCategories = useMemo(() => {
    if (groupFilter === 'ALL') return EVENT_CATEGORIES;
    return EVENT_CATEGORIES.filter((c) => c.group === groupFilter);
  }, [groupFilter]);

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return events
      .filter((evt) => {
        if (evt.status === 'draft') return false;
        if (selectedCountry !== 'ALL' && evt.country !== selectedCountry) return false;
        if (groupFilter !== 'ALL' && evt.categoryGroup !== groupFilter) return false;
        if (categoryFilter !== 'ALL' && evt.category !== categoryFilter) return false;
        if (dateFilter && evt.eventDate < dateFilter) return false;
        if (q) {
          const hay = `${evt.title} ${evt.city} ${evt.country} ${evt.venue} ${evt.category} ${evt.organizerName}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }, [events, selectedCountry, groupFilter, categoryFilter, dateFilter, searchQuery]);

  const featuredEvents = useMemo(
    () => filteredEvents.filter((e) => e.featured).slice(0, 3),
    [filteredEvents]
  );

  const displayEvents = mode === 'home' ? filteredEvents : filteredEvents;

  return (
    <div className="space-y-12 pb-20">
      {mode === 'home' && (
        <section className="relative bg-[#09142B] text-white overflow-hidden border-b border-white/10">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 lg:py-16 grid lg:grid-cols-12 gap-8 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
              <p className="text-xs font-semibold tracking-wider text-[#EAB308]">
                International Sports · Esports · Live Entertainment
              </p>
              <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.1] text-balance">
                {t(language, 'heroTitle')}
              </h1>
              <p className="text-base text-slate-300 max-w-xl leading-relaxed">
                {t(language, 'heroSubtitle')}
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setActiveView('explore')}
                  className="px-6 py-3 bg-[#2563EB] hover:bg-blue-500 text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {t(language, 'bookNow')}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveView('organizer')}
                  className="px-5 py-3 bg-white/10 hover:bg-white/15 text-white text-sm font-medium rounded-lg border border-white/15 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Host an Event
                </button>
              </div>

              <div className="grid grid-cols-3 gap-6 pt-6 border-t border-white/10 text-sm">
                <div>
                  <div className="font-mono tabular-nums text-xl font-bold text-white">15+</div>
                  <div className="text-xs text-slate-400">Countries & Tax Rules</div>
                </div>
                <div>
                  <div className="font-mono tabular-nums text-xl font-bold text-[#EAB308]">12</div>
                  <div className="text-xs text-slate-400">Live Currencies</div>
                </div>
                <div>
                  <div className="font-mono tabular-nums text-xl font-bold text-white">HMAC</div>
                  <div className="text-xs text-slate-400">Signed QR Gate Pass</div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative h-64 sm:h-80 lg:h-full min-h-[300px] rounded-xl overflow-hidden border border-white/15 bg-[#0F1E3D]">
                {!heroImgFailed ? (
                  <img
                    src={HERO_BANNER_IMAGE}
                    alt="International championship stadium at twilight"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#09142B] to-[#1D4ED8]">
                    <Trophy className="w-16 h-16 text-[#EAB308]" />
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-[#09142B]/85 via-transparent to-transparent" />
                <div className="absolute bottom-4 inset-x-5 flex items-center justify-between text-xs text-slate-200">
                  <span>Verified Organizer & Gate Check-In Network</span>
                  <span className="font-mono text-[#FDE047]">2026–2027 Season</span>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Search, Country, Currency, Language & Category Toolbar */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 space-y-5">
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-5 relative">
              <Search className="w-4 h-4 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t(language, 'searchPlaceholder')}
                className="w-full ps-10 pe-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <div className="md:col-span-2">
              <select
                aria-label="Country"
                value={selectedCountry}
                onChange={(e) => setSelectedCountry(e.target.value)}
                className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
              >
                <option value="ALL">{t(language, 'allCountries')}</option>
                {countries.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <input
                type="date"
                aria-label="From date"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <div className="md:col-span-1">
              <select
                aria-label="Currency"
                value={selectedCurrency}
                onChange={(e) => setSelectedCurrency(e.target.value)}
                className="w-full px-2.5 py-2.5 text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
              >
                {currencies.map((cur) => (
                  <option key={cur.id} value={cur.id}>
                    {cur.id}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <select
                aria-label="Language"
                value={language}
                onChange={(e) => setLanguage(e.target.value as LanguageCode)}
                className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
              >
                {LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.nativeLabel}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Interactive Category Group Tabs & Specific Category Filter */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
              {(['ALL', 'SPORTS', 'GAMING', 'OTHER'] as const).map((grp) => (
                <button
                  key={grp}
                  type="button"
                  onClick={() => {
                    setGroupFilter(grp);
                    setCategoryFilter('ALL');
                  }}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    groupFilter === grp
                      ? 'bg-[#09142B] text-white'
                      : 'text-slate-600 hover:text-[#09142B]'
                  }`}
                >
                  {grp === 'ALL' ? 'All Events' : grp === 'SPORTS' ? 'Sports' : grp === 'GAMING' ? 'Gaming & Esports' : 'Concerts & More'}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <select
                aria-label="Category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="px-3 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
              >
                <option value="ALL">{t(language, 'allCategories')}</option>
                {visibleCategories.map((cat) => (
                  <option key={cat.id} value={cat.name}>
                    {cat.name}
                  </option>
                ))}
              </select>

              {(selectedCountry !== 'ALL' || groupFilter !== 'ALL' || categoryFilter !== 'ALL' || dateFilter || searchQuery) && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCountry('ALL');
                    setGroupFilter('ALL');
                    setCategoryFilter('ALL');
                    setDateFilter('');
                    setSearchQuery('');
                  }}
                  className="px-3 py-1.5 text-xs font-medium text-[#2563EB] hover:underline whitespace-nowrap cursor-pointer"
                >
                  Reset
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Featured Events Section (Home mode) */}
      {mode === 'home' && featuredEvents.length > 0 && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 space-y-6">
          <div className="flex items-end justify-between border-b border-slate-200 pb-3">
            <div>
              <h2 className="font-display text-2xl font-bold text-[#09142B]">
                {t(language, 'featuredEvents')}
              </h2>
              <p className="text-sm text-slate-500">
                Curated international championships and live events with verified capacity.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveView('explore')}
              className="text-sm font-semibold text-[#2563EB] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Browse All
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {featuredEvents.map((evt) => (
              <EventCard key={evt.id} event={evt} />
            ))}
          </div>
        </section>
      )}

      {/* Trending / All Filtered Events */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 space-y-6">
        <div className="flex items-end justify-between border-b border-slate-200 pb-3">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#09142B]">
              {mode === 'home' ? t(language, 'trendingNow') : 'Marketplace Directory'}
            </h2>
            <p className="text-sm text-slate-500">
              Showing <span className="font-mono tabular-nums font-semibold text-[#09142B]">{displayEvents.length}</span> events · Prices converted to{' '}
              <span className="font-mono font-semibold text-[#09142B]">{selectedCurrency}</span>
            </p>
          </div>
        </div>

        {displayEvents.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-3">
            <Globe className="w-10 h-10 text-slate-400 mx-auto" />
            <h3 className="font-display text-lg font-bold text-[#09142B]">No matching events found</h3>
            <p className="text-sm text-slate-500 max-w-md mx-auto">
              Adjust your country, category, or date filter—or launch your own event as an organizer.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {displayEvents.map((evt) => (
              <EventCard key={evt.id} event={evt} />
            ))}
          </div>
        )}
      </section>

      {/* Role Shortcuts Strip */}
      {mode === 'home' && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="bg-[#09142B] text-white rounded-xl p-8 grid grid-cols-1 md:grid-cols-3 gap-8">
            <div className="space-y-2">
              <Ticket className="w-5 h-5 text-[#EAB308]" />
              <h3 className="font-display text-lg font-bold">Instant PDF & QR Passes</h3>
              <p className="text-sm text-slate-300 leading-relaxed">
                Every ticket carries a unique server-signed HMAC signature and downloads as a printable PDF.
              </p>
              <button
                type="button"
                onClick={() => setActiveView('my_tickets')}
                className="text-xs font-semibold text-[#EAB308] hover:underline pt-1 cursor-pointer"
              >
                Open My Tickets
              </button>
            </div>
            <div className="space-y-2">
              <Trophy className="w-5 h-5 text-[#EAB308]" />
              <h3 className="font-display text-lg font-bold">Player & Team Registration</h3>
              <p className="text-sm text-slate-300 leading-relaxed">
                Register solo or as a squad for global sports and esports brackets with live match scheduling.
              </p>
              <button
                type="button"
                onClick={() => setActiveView('players')}
                className="text-xs font-semibold text-[#EAB308] hover:underline pt-1 cursor-pointer"
              >
                Open Player Hub
              </button>
            </div>
            <div className="space-y-2">
              <Shield className="w-5 h-5 text-[#EAB308]" />
              <h3 className="font-display text-lg font-bold">Seller Desk & Gate Scanner</h3>
              <p className="text-sm text-slate-300 leading-relaxed">
                Authorized ticket sellers earn automated commissions and gate staff verify entries online or offline.
              </p>
              <button
                type="button"
                onClick={() => setActiveView('scanner')}
                className="text-xs font-semibold text-[#EAB308] hover:underline pt-1 cursor-pointer"
              >
                Launch QR Scanner
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
