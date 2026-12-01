import { useState } from 'react';
import { Calendar, Ticket } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatCurrencyValue, t } from '../i18n/translations';
import type { EventItem } from '../types/models';

export function EventCard({ event }: { event: EventItem }) {
  const { openEventDetail, selectedCurrency, currencies, language } = useApp();
  const [imgFailed, setImgFailed] = useState(false);

  const remaining = Math.max(0, event.totalQuantity - event.soldQuantity);
  const priceLabel = formatCurrencyValue(event.basePrice, selectedCurrency, currencies);
  const summary = event.shortDescription || event.description;
  const ageLabel = event.minimumAge && event.minimumAge > 0 ? `${event.minimumAge}+` : t(language, 'allAgesWelcome');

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
            <Ticket className="w-8 h-8 text-[#EAB308] mb-2" />
            <span className="text-sm font-semibold text-white/90">{event.category}</span>
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#09142B]/80 via-transparent to-transparent pointer-events-none" />
        <div className="absolute bottom-3 inset-x-4 flex items-center justify-between text-xs text-slate-200 font-medium">
          <span>
            {event.city}, {event.country}
          </span>
          <span className="font-mono tabular-nums text-[#FDE047] font-semibold">
            {event.basePrice === 0 ? t(language, 'freeEntry') : `${priceLabel}+`}
          </span>
        </div>
      </div>

      <div className="p-5 flex-1 flex flex-col justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mb-1.5">
            <span className="font-medium text-[#2563EB]">{event.category}</span>
            <span aria-hidden="true">·</span>
            <span>{event.eventDate}</span>
            <span aria-hidden="true">·</span>
            <span>{event.status === 'paused' ? 'Paused' : event.status === 'cancelled' ? 'Cancelled' : `${remaining.toLocaleString()} left`}</span>
          </div>
          <h3 className="font-display text-base font-bold text-[#09142B] leading-snug line-clamp-2 group-hover:text-[#2563EB] transition-colors">
            {event.title}
          </h3>
          <p className="text-xs text-slate-600 mt-1.5 line-clamp-2 leading-relaxed">{summary}</p>
          <p className="text-[11px] text-slate-500 mt-2 truncate">
            {event.venue} · {ageLabel}
          </p>
        </div>

        <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
          <span className="text-slate-600 truncate max-w-[160px]">{event.organizerName}</span>
          <span className="inline-flex items-center gap-1 text-[#09142B] font-semibold group-hover:text-[#2563EB]">
            <Calendar className="w-3.5 h-3.5" />
            {t(language, 'bookNow')}
          </span>
        </div>
      </div>
    </article>
  );
}
