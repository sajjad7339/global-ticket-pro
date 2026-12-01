import { useState } from 'react';
import { AlertTriangle, Ban, CheckCircle2, QrCode, RefreshCw, ShieldCheck, Users } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { getRuleCategoryLabel, t, translateRuleContent } from '../i18n/translations';
import type { EventRule, EventRuleCategory } from '../types/models';

const CATEGORY_ORDER: EventRuleCategory[] = [
  'refund_cancellation',
  'ticket_transfer',
  'age_restriction',
  'entry_qr',
  'prohibited_safety',
];

function CategoryIcon({ category }: { category: EventRuleCategory }) {
  switch (category) {
    case 'refund_cancellation':
      return <RefreshCw className="w-4 h-4 text-[#2563EB]" />;
    case 'ticket_transfer':
      return <Users className="w-4 h-4 text-[#2563EB]" />;
    case 'age_restriction':
      return <ShieldCheck className="w-4 h-4 text-[#2563EB]" />;
    case 'entry_qr':
      return <QrCode className="w-4 h-4 text-[#2563EB]" />;
    case 'prohibited_safety':
      return <Ban className="w-4 h-4 text-red-600" />;
  }
}

export function EventRulesSection({
  rules,
  minimumAge,
  ageRestrictionNote,
  compact = false,
}: {
  rules: EventRule[];
  minimumAge?: number;
  ageRestrictionNote?: string;
  compact?: boolean;
}) {
  const { language } = useApp();
  const [activeCategory, setActiveCategory] = useState<'ALL' | EventRuleCategory>('ALL');

  const sortedRules = [...rules].sort((a, b) => a.sortOrder - b.sortOrder);
  const filtered = activeCategory === 'ALL' ? sortedRules : sortedRules.filter((r) => r.category === activeCategory);

  const effectiveAge =
    typeof minimumAge === 'number' && minimumAge > 0
      ? minimumAge
      : sortedRules.find((r) => r.category === 'age_restriction' && typeof r.minimumAge === 'number')?.minimumAge ?? 0;

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <h2 className="font-display text-lg font-bold text-[#09142B]">
            {t(language, 'eventRulesPolicies')}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {ageRestrictionNote || (effectiveAge > 0 ? `${t(language, 'ageRestriction')}: ${effectiveAge}+` : t(language, 'allAgesWelcome'))}
          </p>
        </div>

        <div className="text-xs font-mono font-semibold text-[#09142B] bg-slate-100 px-3 py-1.5 rounded-lg">
          {effectiveAge > 0 ? `${t(language, 'ageRestriction')}: ${effectiveAge}+` : t(language, 'allAgesWelcome')}
        </div>
      </div>

      {!compact && (
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveCategory('ALL')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap cursor-pointer ${
              activeCategory === 'ALL' ? 'bg-[#09142B] text-white' : 'text-slate-600 hover:text-[#09142B]'
            }`}
          >
            {t(language, 'allCategories')} ({sortedRules.length})
          </button>
          {CATEGORY_ORDER.map((cat) => {
            const count = sortedRules.filter((r) => r.category === cat).length;
            if (count === 0) return null;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap cursor-pointer ${
                  activeCategory === cat ? 'bg-[#09142B] text-white' : 'text-slate-600 hover:text-[#09142B]'
                }`}
              >
                {getRuleCategoryLabel(cat, language)}
              </button>
            );
          })}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          <span>Standard Global Ticket Pro gate entry and anti-scalping rules apply to this event.</span>
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {filtered.map((rule) => {
            const localized = translateRuleContent(rule, language);
            return (
              <div key={rule.id} className="py-4 first:pt-0 last:pb-0 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CategoryIcon category={rule.category} />
                    <span className="text-xs font-semibold text-[#2563EB]">
                      {getRuleCategoryLabel(rule.category, language)}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <h3 className="text-sm font-bold text-[#09142B]">{localized.title}</h3>
                  </div>

                  <div className="flex items-center gap-2 text-[11px] font-medium text-slate-600">
                    {rule.category === 'ticket_transfer' && typeof rule.transferAllowed === 'boolean' && (
                      <span className="font-mono text-[#09142B]">
                        {rule.transferAllowed ? t(language, 'transferAllowedYes') : t(language, 'transferAllowedNo')}
                      </span>
                    )}
                    <span className={rule.mandatory ? 'text-emerald-700 font-semibold inline-flex items-center gap-1' : 'text-slate-500'}>
                      {rule.mandatory && <CheckCircle2 className="w-3 h-3" />}
                      {rule.mandatory ? t(language, 'mandatoryRule') : t(language, 'optionalRule')}
                    </span>
                  </div>
                </div>

                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{localized.description}</p>

                {rule.prohibitedItems && rule.prohibitedItems.length > 0 && (
                  <div className="pt-1 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                    <span className="font-semibold text-[#09142B]">{t(language, 'prohibitedItemsLabel')}:</span>{' '}
                    <span>{rule.prohibitedItems.join(' · ')}</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
