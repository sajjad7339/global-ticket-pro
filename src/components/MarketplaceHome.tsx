import { useMemo, useState } from 'react';
import { Calendar, Flame, Globe, MapPin, Search, Shield, Ticket, Trophy } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { EVENT_CATEGORIES, HERO_BANNER_IMAGE } from '../data/catalog';
import { DEMO_EVENTS } from '../data/demoCatalog';
import { LANGUAGES, t } from '../i18n/translations';
import type { CategoryGroup, EventItem, LanguageCode } from '../types/models';
import {
  CATEGORY_GROUP_META,
  isFestivalEvent,
  isTournamentEvent,
  matchesCategoryFilter,
} from '../utils/categoryMeta';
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
  const [cityFilter, setCityFilter] = useState<string>('ALL');
  const [formatFilter, setFormatFilter] = useState<'ALL' | 'tournament' | 'festival'>('ALL');
  const [dateFilter, setDateFilter] = useState<string>('');
  const [showDemoListings, setShowDemoListings] = useState(true);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const visibleCategories = useMemo(() => {
    if (groupFilter === 'ALL') return EVENT_CATEGORIES;
    return EVENT_CATEGORIES.filter((c) => c.group === groupFilter);
  }, [groupFilter]);

  const discoverableEvents = useMemo(() => {
    const byId = new Map<string, (typeof events)[number]>();
    for (const evt of events) {
      if (evt.status === 'draft') continue;
      byId.set(evt.id, evt);
    }
    if (showDemoListings) {
      for (const demoEvt of DEMO_EVENTS) {
        if (!byId.has(demoEvt.id)) {
          byId.set(demoEvt.id, demoEvt);
        }
      }
    }
    return Array.from(byId.values());
  }, [events, showDemoListings]);

  const availableCities = useMemo(() => {
    const citySet = new Set<string>();
    for (const evt of discoverableEvents) {
      if (selectedCountry !== 'ALL' && evt.country !== selectedCountry) continue;
      if (!matchesCategoryFilter(evt, groupFilter, categoryFilter)) continue;
      if (formatFilter === 'tournament' && !isTournamentEvent(evt)) continue;
      if (formatFilter === 'festival' && !isFestivalEvent(evt)) continue;
      if (evt.city?.trim()) citySet.add(evt.city.trim());
    }
    return Array.from(citySet).sort((a, b) => a.localeCompare(b));
  }, [discoverableEvents, selectedCountry, groupFilter, categoryFilter, formatFilter]);

  const effectiveCityFilter =
    cityFilter === 'ALL' || availableCities.includes(cityFilter) ? cityFilter : 'ALL';

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return discoverableEvents
      .filter((evt) => {
        if (!evt.isDemo && evt.status === 'draft') return false;
        if (selectedCountry !== 'ALL' && evt.country !== selectedCountry) return false;
        if (
          effectiveCityFilter !== 'ALL' &&
          (evt.city || '').trim().toLowerCase() !== effectiveCityFilter.toLowerCase()
        ) {
          return false;
        }
        if (!matchesCategoryFilter(evt, groupFilter, categoryFilter)) return false;
        if (formatFilter === 'tournament' && !isTournamentEvent(evt)) return false;
        if (formatFilter === 'festival' && !isFestivalEvent(evt)) return false;
        if (dateFilter && evt.eventDate < dateFilter) return false;
        if (q) {
          const teamsStr = (evt.participatingTeams || []).join(' ');
          const perfStr = (evt.festivalMeta?.performers || []).join(' ');
          const tMetaStr = evt.tournamentMeta
            ? `${evt.tournamentMeta.tournamentName || ''} ${evt.tournamentMeta.gameOrSport || ''} ${evt.tournamentMeta.prizePool || ''}`
            : '';
          const fMetaStr = evt.festivalMeta
            ? `${evt.festivalMeta.festivalName || ''} ${evt.festivalMeta.festivalType || ''}`
            : '';
          const hay =
            `${evt.title} ${evt.shortDescription || ''} ${evt.city} ${evt.country} ${evt.venue} ${evt.category} ${evt.organizerName} ${evt.isDemo ? 'demo sample' : ''} ${teamsStr} ${perfStr} ${tMetaStr} ${fMetaStr}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const demoDiff = Number(Boolean(a.isDemo)) - Number(Boolean(b.isDemo));
        if (demoDiff !== 0) return demoDiff;
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      });
  }, [discoverableEvents, selectedCountry, effectiveCityFilter, groupFilter, categoryFilter, formatFilter, dateFilter, searchQuery]);

  const { featuredEvents, popularTournaments, trendingEvents, upcomingEvents } = useMemo(() => {
    const usedIds = new Set<string>();
    const pickUnique = (list: EventItem[], limit: number) => {
      const out: EventItem[] = [];
      for (const item of list) {
        if (!usedIds.has(item.id)) {
          usedIds.add(item.id);
          out.push(item);
          if (out.length >= limit) break;
        }
      }
      return out;
    };

    const featured = pickUnique(filteredEvents.filter((e) => e.featured), 6);

    const popular = pickUnique(
      filteredEvents
        .filter((e) => isTournamentEvent(e))
        .sort((a, b) => {
          const demoDiff = Number(Boolean(a.isDemo)) - Number(Boolean(b.isDemo));
          if (demoDiff !== 0) return demoDiff;
          return (b.soldQuantity || 0) - (a.soldQuantity || 0);
        }),
      6
    );

    const trending = pickUnique(
      filteredEvents
        .filter((e) => e.trending)
        .sort((a, b) => {
          const demoDiff = Number(Boolean(a.isDemo)) - Number(Boolean(b.isDemo));
          if (demoDiff !== 0) return demoDiff;
          return (b.soldQuantity || 0) - (a.soldQuantity || 0);
        }),
      6
    );

    const todayIso = new Date().toISOString().slice(0, 10);
    const upcoming = pickUnique(
      filteredEvents
        .filter((e) => !e.eventDate || e.eventDate >= todayIso)
        .sort((a, b) => {
          const demoDiff = Number(Boolean(a.isDemo)) - Number(Boolean(b.isDemo));
          if (demoDiff !== 0) return demoDiff;
          return (a.eventDate || '9999').localeCompare(b.eventDate || '9999');
        }),
      6
    );

    return {
      featuredEvents: featured,
      popularTournaments: popular,
      trendingEvents: trending,
      upcomingEvents: upcoming,
    };
  }, [filteredEvents]);

  const hasActiveFilters =
    selectedCountry !== 'ALL' ||
    effectiveCityFilter !== 'ALL' ||
    groupFilter !== 'ALL' ||
    categoryFilter !== 'ALL' ||
    formatFilter !== 'ALL' ||
    Boolean(dateFilter) ||
    Boolean(searchQuery);

  const resetAllFilters = () => {
    setSelectedCountry('ALL');
    setCityFilter('ALL');
    setGroupFilter('ALL');
    setCategoryFilter('ALL');
    setFormatFilter('ALL');
    setDateFilter('');
    setSearchQuery('');
  };

  return (
    <div className="space-y-12 pb-20">
      {mode === 'home' && (
        <section className="relative bg-[#09142B] text-white overflow-hidden border-b border-white/10">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 lg:py-16 grid lg:grid-cols-12 gap-8 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
              <p className="text-xs font-semibold tracking-wider text-[#EAB308]">
                Global Sports · Esports Tournaments · Music, Cultural & Live Events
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
                  Host an Event or Tournament
                </button>
              </div>

              <div className="grid grid-cols-3 gap-6 pt-6 border-t border-white/10 text-sm">
                <div>
                  <div className="font-mono tabular-nums text-xl font-bold text-white">8</div>
                  <div className="text-xs text-slate-400">Global Categories</div>
                </div>
                <div>
                  <div className="font-mono tabular-nums text-xl font-bold text-[#EAB308]">15+ / 12</div>
                  <div className="text-xs text-slate-400">Countries & Currencies</div>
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

      {/* Worldwide Search, Country, City, Currency, Language & 8-Group Category Toolbar */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 space-y-5">
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
            <div className="sm:col-span-2 lg:col-span-4 relative">
              <Search className="w-4 h-4 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search events, tournaments, performers, cities..."
                className="w-full ps-10 pe-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <div className="lg:col-span-2">
              <select
                aria-label="Country"
                value={selectedCountry}
                onChange={(e) => {
                  setSelectedCountry(e.target.value);
                  setCityFilter('ALL');
                }}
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

            <div className="lg:col-span-2 relative">
              <MapPin className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                aria-label="City"
                value={effectiveCityFilter}
                onChange={(e) => setCityFilter(e.target.value)}
                className="w-full ps-8 pe-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
              >
                <option value="ALL">All Cities</option>
                {availableCities.map((cityName) => (
                  <option key={cityName} value={cityName}>
                    {cityName}
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-2">
              <input
                type="date"
                aria-label="From date"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <div className="lg:col-span-1">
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

            <div className="lg:col-span-1">
              <select
                aria-label="Language"
                value={language}
                onChange={(e) => setLanguage(e.target.value as LanguageCode)}
                className="w-full px-2.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
              >
                {LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.nativeLabel}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Interactive 8-Group Category Icon Selector */}
          <div className="pt-2 border-t border-slate-100 space-y-3">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => {
                  setGroupFilter('ALL');
                  setCategoryFilter('ALL');
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  groupFilter === 'ALL'
                    ? 'bg-[#09142B] text-white border-[#09142B]'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-slate-300 hover:text-[#09142B]'
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                All Categories
              </button>
              {CATEGORY_GROUP_META.map((grp) => {
                const Icon = grp.icon;
                const active = groupFilter === grp.id;
                return (
                  <button
                    key={grp.id}
                    type="button"
                    onClick={() => {
                      setGroupFilter(grp.id);
                      setCategoryFilter('ALL');
                    }}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[#09142B] text-white border-[#09142B]'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-slate-300 hover:text-[#09142B]'
                    }`}
                  >
                    <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#EAB308]' : 'text-[#2563EB]'}`} />
                    {grp.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Category"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="px-3 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                >
                  <option value="ALL">
                    {groupFilter === 'ALL'
                      ? t(language, 'allCategories')
                      : `All ${CATEGORY_GROUP_META.find((g) => g.id === groupFilter)?.label || ''} Categories`}
                  </option>
                  {visibleCategories.map((cat) => (
                    <option key={cat.id} value={cat.name}>
                      {cat.name}
                    </option>
                  ))}
                </select>

                <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                  {(
                    [
                      { id: 'ALL', label: 'All Formats' },
                      { id: 'tournament', label: 'Tournaments' },
                      { id: 'festival', label: 'Festivals' },
                    ] as const
                  ).map((fmt) => (
                    <button
                      key={fmt.id}
                      type="button"
                      onClick={() => setFormatFilter(fmt.id)}
                      className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        formatFilter === fmt.id
                          ? 'bg-white text-[#09142B] shadow-xs'
                          : 'text-slate-600 hover:text-[#09142B]'
                      }`}
                    >
                      {fmt.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setShowDemoListings((prev) => !prev)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                    showDemoListings
                      ? 'bg-amber-50 border-amber-300 text-amber-900'
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-slate-300'
                  }`}
                >
                  {showDemoListings ? `DEMO Samples Included (${DEMO_EVENTS.length})` : 'Live Organizer Events Only'}
                </button>
              </div>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="px-3 py-1.5 text-xs font-medium text-[#2563EB] hover:underline whitespace-nowrap cursor-pointer"
                >
                  Reset Filters
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Featured Events Section (Home mode without active filters) */}
      {mode === 'home' && !hasActiveFilters && featuredEvents.length > 0 && (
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
              Browse All ({filteredEvents.length})
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {featuredEvents.map((evt) => (
              <EventCard key={evt.id} event={evt} />
            ))}
          </div>
        </section>
      )}

      {/* Popular Tournaments Section (Home mode without active filters) */}
      {mode === 'home' && !hasActiveFilters && popularTournaments.length > 0 && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 space-y-6">
          <div className="flex items-end justify-between border-b border-slate-200 pb-3">
            <div>
              <h2 className="font-display text-2xl font-bold text-[#09142B] inline-flex items-center gap-2">
                <Trophy className="w-5 h-5 text-[#EAB308]" />
                Popular Tournaments
              </h2>
              <p className="text-sm text-slate-500">
                Sports championships, esports brackets, and competitive team qualifiers accepting players & spectators.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveView('players')}
              className="text-sm font-semibold text-[#2563EB] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Player Hub
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {popularTournaments.map((evt) => (
              <EventCard key={`tour_${evt.id}`} event={evt} />
            ))}
          </div>
        </section>
      )}

      {/* Trending Events Section (Home mode without active filters) */}
      {mode === 'home' && !hasActiveFilters && trendingEvents.length > 0 && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 space-y-6">
          <div className="flex items-end justify-between border-b border-slate-200 pb-3">
            <div>
              <h2 className="font-display text-2xl font-bold text-[#09142B] inline-flex items-center gap-2">
                <Flame className="w-5 h-5 text-[#2563EB]" />
                {t(language, 'trendingNow')}
              </h2>
              <p className="text-sm text-slate-500">
                Fast-selling concerts, festivals, summits, and stadium fixtures worldwide.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveView('explore')}
              className="text-sm font-semibold text-[#2563EB] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              View Directory
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {trendingEvents.map((evt) => (
              <EventCard key={`trend_${evt.id}`} event={evt} />
            ))}
          </div>
        </section>
      )}

      {/* Upcoming Events & Marketplace Directory */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 space-y-6">
        <div className="flex items-end justify-between border-b border-slate-200 pb-3">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#09142B] inline-flex items-center gap-2">
              <Calendar className="w-5 h-5 text-[#2563EB]" />
              {mode === 'home' && !hasActiveFilters
                ? 'Upcoming Events Worldwide'
                : mode === 'home'
                  ? 'Matching Events & Tournaments'
                  : 'Global Event & Tournament Directory'}
            </h2>
            <p className="text-sm text-slate-500">
              {mode === 'home' && !hasActiveFilters ? (
                <>
                  Showing{' '}
                  <span className="font-mono tabular-nums font-semibold text-[#09142B]">
                    {upcomingEvents.length}
                  </span>{' '}
                  upcoming events ·{' '}
                  <span className="font-mono tabular-nums font-semibold text-[#09142B]">
                    {filteredEvents.length}
                  </span>{' '}
                  unique events in marketplace
                </>
              ) : (
                <>
                  Showing{' '}
                  <span className="font-mono tabular-nums font-semibold text-[#09142B]">
                    {filteredEvents.length}
                  </span>{' '}
                  unique matching events
                </>
              )}{' '}
              · Prices converted to{' '}
              <span className="font-mono font-semibold text-[#09142B]">{selectedCurrency}</span>
            </p>
          </div>
          {mode === 'home' && !hasActiveFilters && filteredEvents.length > upcomingEvents.length && (
            <button
              type="button"
              onClick={() => setActiveView('explore')}
              className="text-sm font-semibold text-[#2563EB] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              See All ({filteredEvents.length})
            </button>
          )}
        </div>

        {(mode === 'home' && !hasActiveFilters ? upcomingEvents : filteredEvents).length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-3">
            <Globe className="w-10 h-10 text-slate-400 mx-auto" />
            <h3 className="font-display text-lg font-bold text-[#09142B]">No matching events found</h3>
            <p className="text-sm text-slate-500 max-w-md mx-auto">
              Adjust your country, city, category, or date filter—or create a verified event in Organizer Studio.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {(mode === 'home' && !hasActiveFilters ? upcomingEvents : filteredEvents).map((evt) => (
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
