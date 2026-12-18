import { useState } from 'react';
import { Calendar, Ticket } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatCurrencyValue, t } from '../i18n/translations';
import type { EventItem } from '../types/models';
import {
  getCategoryGroupMeta,
  isFestivalEvent,
  isTournamentEvent,
  resolveEffectiveGroup,
} from '../utils/categoryMeta';
import { stripMarkdownSymbols } from './FormattedDescription';

export function EventCard({ event }: { event: EventItem }) {
  const { openEventDetail, selectedCurrency, currencies, language } = useApp();
  const [imgFailed, setImgFailed] = useState(false);

  const remaining = Math.max(0, (event.totalQuantity ?? 0) - (event.soldQuantity ?? 0));
  const priceLabel = formatCurrencyValue(event.basePrice ?? 0, selectedCurrency, currencies);
  const summary = stripMarkdownSymbols(event.shortDescription || event.description || '');
  const ageLabel = event.minimumAge && event.minimumAge > 0 ? `${event.minimumAge}+` : t(language, 'allAgesWelcome');
  const effectiveGroup = resolveEffectiveGroup(event);
  const groupMeta = getCategoryGroupMeta(effectiveGroup);
  const GroupIcon = groupMeta.icon;
  const isTournament = isTournamentEvent(event);
  const isFestival = !isTournament && isFestivalEvent(event);

  const formatHighlight =
    isTournament && event.tournamentMeta?.prizePool
      ? `Prize Pool: ${event.tournamentMeta.prizePool}`
      : isFestival && event.festivalMeta?.festivalType
        ? event.festivalMeta.festivalType
        : isTournament
          ? 'Tournament'
          : isFestival
            ? 'Festival'
            : null;

  return (
    <article
      onClick={() => openEventDetail(event.id)}
      className="group bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col cursor-pointer transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-md"
    >
      <div className="relative aspect-[4/3] bg-[#09142B] overflow-hidden">
        {!imgFailed && event.posterUrl ? (
          <img
            src={event.posterUrl}
            alt={event.title}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-[#09142B] via-[#122652] to-[#1E3A8A] flex flex-col items-center justify-center p-6 text-center text-white">
            <GroupIcon className="w-8 h-8 text-[#EAB308] mb-2" />
            <span className="text-sm font-semibold text-white/90">{event.category}</span>
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#09142B]/85 via-transparent to-transparent pointer-events-none" />
        {event.isDemo && (
          <div className="absolute top-3 start-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-400 text-[#09142B] font-mono text-[11px] font-extrabold tracking-wider shadow-sm">
            DEMO / SAMPLE
          </div>
        )}
        <div className="absolute bottom-3 inset-x-4 flex items-center justify-between text-xs text-slate-200 font-medium">
          <span className="truncate pe-2">
            {event.city}, {event.country}
          </span>
          <span className="font-mono tabular-nums text-[#FDE047] font-semibold shrink-0">
            {event.basePrice === 0 ? t(language, 'freeEntry') : `${priceLabel}+`}
          </span>
        </div>
      </div>

      <div className="p-5 flex-1 flex flex-col justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 mb-1.5">
            {event.isDemo && (
              <>
                <span className="font-mono font-bold tracking-wide text-amber-700">DEMO</span>
                <span aria-hidden="true">·</span>
              </>
            )}
            <span className="inline-flex items-center gap-1 font-medium text-[#2563EB]">
              <GroupIcon className="w-3.5 h-3.5 shrink-0" />
              {event.category}
            </span>
            <span aria-hidden="true">·</span>
            <span>{event.eventDate}</span>
            <span aria-hidden="true">·</span>
            <span>
              {event.isDemo
                ? 'Sample Preview'
                : event.status === 'paused'
                  ? 'Paused'
                  : event.status === 'cancelled'
                    ? 'Cancelled'
                    : `${remaining.toLocaleString()} left`}
            </span>
          </div>
          <h3 className="font-display text-base font-bold text-[#09142B] leading-snug line-clamp-2 group-hover:text-[#2563EB] transition-colors">
            {event.title}
          </h3>
          <p className="text-xs text-slate-600 mt-1.5 line-clamp-2 leading-relaxed">{summary}</p>
          <p className="text-[11px] text-slate-500 mt-2 truncate">
            {event.venue} · {ageLabel}
            {formatHighlight ? ` · ${formatHighlight}` : ''}
          </p>
        </div>

        <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
          <span className="text-slate-600 truncate max-w-[160px] inline-flex items-center gap-1">
            <Ticket className="w-3 h-3 text-slate-400 shrink-0" />
            {event.organizerName}
          </span>
          <span className="inline-flex items-center gap-1 text-[#09142B] font-semibold group-hover:text-[#2563EB]">
            <Calendar className="w-3.5 h-3.5" />
            {event.isDemo ? 'View Demo' : t(language, 'bookNow')}
          </span>
        </div>
      </div>
    </article>
  );
}
