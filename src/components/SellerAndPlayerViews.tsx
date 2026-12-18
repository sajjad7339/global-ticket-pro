import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FlaskConical,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Ticket,
  Trophy,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { buildDefaultRulesForEvent } from '../data/catalog';
import { formatCurrencyValue, t } from '../i18n/translations';
import { formatPermissionError, signInWithGooglePopup } from '../lib/firebase';
import {
  completeBookingTransaction,
  deleteTournamentTeam,
  fetchMyPlayerRegistrations,
  fetchUserDashboardData,
  normalizeTeamKey,
  registerPlayerForTournament,
  registerTournamentTeam,
  selfActivateSellerAccount,
  subscribeMyTournamentTeams,
  subscribeTournamentMatches,
} from '../services/firestoreService';
import type {
  BookingRecord,
  PlayerRegistration,
  SellerProfile,
  TicketRecord,
  TournamentMatch,
  TournamentTeamRegistration,
  WalletRecord,
} from '../types/models';
import { buildRulesSummaryText, downloadTicketPdf, generateQrDataUrl } from '../utils/pdfTicket';
import {
  validateEmail,
  validateOptionalText,
  validatePhone,
  validateQuantityValue,
  validateRequiredText,
} from '../utils/formValidation';
import { isTournamentEvent } from '../utils/categoryMeta';
import {
  buildTournamentBracketPreview,
  type BracketSize,
} from '../utils/tournamentBracket';
import { resolveTeamBracketSlotStatus } from '../utils/teamSlotStatus';
import { computeTournamentStandings } from '../utils/tournamentStandings';
import { SalesReportPanel } from './SalesReportPanel';
import { TournamentBracketCard } from './TournamentBracketCard';
import { MatchOutcomeBadge, TournamentStandingsCard } from './TournamentStandingsCard';
import {
  FieldErrorText,
  FieldStatusIcon,
  getValidatedInputClass,
  RequiredMark,
} from './ValidationIndicator';

function PosQrPreview({ payload }: { payload: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    generateQrDataUrl(payload).then(setSrc).catch(() => {});
  }, [payload]);
  if (!src) return <div className="w-16 h-16 bg-slate-100 rounded animate-pulse shrink-0" />;
  return <img src={src} alt="Ticket QR" className="w-16 h-16 rounded border border-slate-200 bg-white p-0.5 shrink-0" />;
}

export function SellerDashboard() {
  const {
    firebaseUser,
    profile,
    events,
    ticketTypes,
    eventRules,
    countries,
    currencies,
    selectedCurrency,
    commissionConfig,
    language,
    setActiveView,
    openScannerWithPayload,
  } = useApp();

  const [sellers, setSellers] = useState<SellerProfile[]>([]);
  const [wallets, setWallets] = useState<WalletRecord[]>([]);
  const [sellerBookings, setSellerBookings] = useState<BookingRecord[]>([]);
  const [sellerTab, setSellerTab] = useState<'pos' | 'reports' | 'codes'>('pos');
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Seller POS state
  const publishedEvents = useMemo(() => events.filter((e) => e.status === 'published'), [events]);
  const [posEventId, setPosEventId] = useState('');
  const [posTierId, setPosTierId] = useState('');
  const [posQty, setPosQty] = useState(1);
  const [posCustomerName, setPosCustomerName] = useState('Walk-in Guest');
  const [posAcceptedRules, setPosAcceptedRules] = useState(false);
  const [posSelling, setPosSelling] = useState(false);
  const [posIssuedTickets, setPosIssuedTickets] = useState<TicketRecord[]>([]);

  const loadSellerData = async () => {
    if (!firebaseUser) return;
    try {
      const d = await fetchUserDashboardData(firebaseUser.uid);
      setSellers(d.sellerProfiles);
      setWallets(d.wallets);
      const activeCodes = new Set(d.sellerProfiles.map((s) => s.sellerCode));
      setSellerBookings(d.bookings.filter((b) => b.sellerId && (activeCodes.has(b.sellerId) || b.userId === firebaseUser.uid)));
    } catch (err) {
      setErrorMsg(formatPermissionError(err, 'Failed to load seller dashboard data.'));
    }
  };

  useEffect(() => {
    loadSellerData();
  }, [firebaseUser]);

  useEffect(() => {
    if (publishedEvents.length > 0 && !publishedEvents.some((e) => e.id === posEventId)) {
      setPosEventId(publishedEvents[0].id);
    }
  }, [publishedEvents, posEventId]);

  useEffect(() => {
    setPosAcceptedRules(false);
  }, [posEventId]);

  const posTiers = useMemo(() => ticketTypes.filter((t) => t.eventId === posEventId), [ticketTypes, posEventId]);

  useEffect(() => {
    if (posTiers.length > 0 && !posTiers.some((t) => t.id === posTierId)) {
      setPosTierId(posTiers[0].id);
    }
  }, [posTiers, posTierId]);

  const selectedPosEvent = publishedEvents.find((e) => e.id === posEventId);
  const selectedPosTier = posTiers.find((t) => t.id === posTierId);
  const posTierRemaining = selectedPosTier ? Math.max(0, selectedPosTier.quantity - selectedPosTier.sold) : 0;
  const activeSeller = sellers.find((s) => s.status === 'active') || sellers[0];

  useEffect(() => {
    if (posTierRemaining > 0 && posQty > posTierRemaining) {
      setPosQty(posTierRemaining);
    } else if (posQty < 1) {
      setPosQty(1);
    }
  }, [posTierRemaining, posQty]);

  const posEventRules = useMemo(() => {
    if (!selectedPosEvent) return [];
    const list = eventRules.filter((r) => r.eventId === selectedPosEvent.id);
    return list.length > 0
      ? list
      : buildDefaultRulesForEvent(selectedPosEvent.id, selectedPosEvent.organizerId, selectedPosEvent.refundPolicy, {
          minimumAge: selectedPosEvent.minimumAge ?? 0,
        });
  }, [eventRules, selectedPosEvent]);

  const [posFinancials, setPosFinancials] = useState({
    subtotal: 0,
    discountAmount: 0,
    taxAmount: 0,
    platformFee: 0,
    sellerCommission: 0,
    organizerNet: 0,
    totalAmount: 0,
  });

  useEffect(() => {
    if (!selectedPosEvent || !selectedPosTier) return;
    const taxRate = countries.find((c) => c.id === selectedPosEvent.country)?.taxRatePct ?? selectedPosEvent.taxRatePct ?? 0;
    const sellerPct = activeSeller?.commissionPct ?? commissionConfig.defaultSellerCommissionPct;
    fetch('/api/commissions/calculate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        unitPrice: selectedPosTier.price,
        quantity: posQty,
        discountPct: 0,
        taxRatePct: taxRate,
        platformPct: commissionConfig.percentagePct,
        fixedTicketFee: commissionConfig.fixedTicketFeeUsd,
        sellerCommissionPct: sellerPct,
      }),
    })
      .then((r) => r.json())
      .then(setPosFinancials)
      .catch(() => {});
  }, [selectedPosEvent, selectedPosTier, posQty, countries, commissionConfig, activeSeller]);

  if (!firebaseUser || !profile) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <h2 className="font-display text-2xl font-bold text-[#09142B]">Ticket Seller Portal</h2>
        <p className="text-sm text-slate-600">Sign in to activate your Seller ID, issue box-office tickets, and track commissions.</p>
        <button
          type="button"
          onClick={() => signInWithGooglePopup()}
          className="px-6 py-2.5 bg-[#2563EB] text-white text-sm font-semibold rounded-lg cursor-pointer"
        >
          Sign In to Access Seller Desk
        </button>
      </div>
    );
  }

  const handleActivateSelfSeller = async () => {
    setErrorMsg('');
    setStatusMsg('');
    try {
      const s = await selfActivateSellerAccount(profile.fullName, commissionConfig.defaultSellerCommissionPct);
      setStatusMsg(`Seller ID ${s.sellerCode} activated with ${s.commissionPct}% commission.`);
      await loadSellerData();
    } catch (err) {
      setErrorMsg(formatPermissionError(err, 'Unable to activate Seller ID.'));
    }
  };

  const posQtyMax = Math.max(1, Math.min(10, posTierRemaining || 1));
  const posQtyVal =
    posTierRemaining === 0
      ? { valid: false, error: 'Selected ticket tier is sold out.', showSuccess: false, showError: true }
      : validateQuantityValue(posQty, 1, posQtyMax, 'Quantity');
  const posCustomerNameVal = validateRequiredText(posCustomerName, 'Customer full name', 2, 120);
  const posRulesVal = posAcceptedRules
    ? { valid: true, error: null, showSuccess: true, showError: false }
    : {
        valid: false,
        error: 'Customer acceptance of event rules & policies is required.',
        showSuccess: false,
        showError: true,
      };
  const isPosFormValid = Boolean(
    selectedPosEvent &&
      selectedPosTier &&
      posTierRemaining > 0 &&
      posQtyVal.valid &&
      posCustomerNameVal.valid &&
      posAcceptedRules
  );

  const handlePosSellTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPosEvent || !selectedPosTier) return;
    setStatusMsg('');
    setErrorMsg('');

    if (!posCustomerNameVal.valid) {
      setStatusMsg(posCustomerNameVal.error || 'Customer full name is required.');
      return;
    }

    if (posTierRemaining === 0 || !posQtyVal.valid || posQty > posTierRemaining) {
      setStatusMsg(
        posTierRemaining === 0
          ? `${selectedPosTier.name} is sold out.`
          : `Only ${posTierRemaining} ticket(s) remaining in ${selectedPosTier.name}.`
      );
      return;
    }

    if (!posAcceptedRules) {
      setStatusMsg(t(language, 'mustAcceptRulesError'));
      return;
    }

    setPosSelling(true);
    try {
      let currentSeller = activeSeller;
      if (!currentSeller) {
        currentSeller = await selfActivateSellerAccount(profile.fullName, commissionConfig.defaultSellerCommissionPct);
      }

      let providerRef = 'FREE_POS';
      const isFree = posFinancials.totalAmount === 0;
      if (!isFree) {
        const authRes = await fetch('/api/payments/test-mode/authorize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            eventId: selectedPosEvent.id,
            totalAmount: posFinancials.totalAmount,
            currency: selectedPosEvent.baseCurrency,
          }),
        });
        const authData = (await authRes.json()) as { verified?: boolean; transactionRef?: string; error?: string };
        if (!authRes.ok || !authData.verified || !authData.transactionRef) {
          throw new Error(authData.error || 'TEST MODE authorization failed.');
        }
        providerRef = authData.transactionRef;
      }

      const res = await completeBookingTransaction({
        event: selectedPosEvent,
        ticketType: selectedPosTier,
        quantity: posQty,
        customer: { ...profile, fullName: posCustomerName.trim() || profile.fullName },
        paymentProvider: isFree ? 'free' : 'test_mode',
        paymentSessionId: providerRef,
        sellerId: currentSeller.sellerCode,
        acceptedEventRules: true,
        rulesSummary: buildRulesSummaryText(posEventRules, language),
        financials: posFinancials,
      });

      setPosIssuedTickets(res.tickets);
      setStatusMsg(
        `Sold ${posQty}x ${selectedPosTier.name} via ${isFree ? 'Free Entry' : 'TEST MODE'} under Seller Code ${currentSeller.sellerCode}.`
      );
      await loadSellerData();
    } catch (err) {
      setErrorMsg(formatPermissionError(err, 'Ticket sale failed.'));
    } finally {
      setPosSelling(false);
    }
  };

  const sellerWallet = wallets.find((w) => w.ownerType === 'seller');
  const totalCommissionDisplay = Math.max(
    sellerWallet?.availableBalance ?? 0,
    sellers.reduce((a, s) => a + (s.totalCommissionUsd ?? 0), 0)
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 pb-24 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#09142B]">Ticket Seller Desk</h1>
          <p className="text-sm text-slate-500">Point-of-sale ticket selling, seller commission ledger, daily reports, and QR verification.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!activeSeller && (
            <button
              type="button"
              onClick={handleActivateSelfSeller}
              className="px-4 py-2 text-xs font-semibold bg-[#EAB308] text-[#09142B] rounded-lg hover:bg-amber-400 cursor-pointer"
            >
              Activate My Seller ID
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveView('explore')}
            className="px-4 py-2 text-xs font-semibold bg-[#2563EB] text-white rounded-lg cursor-pointer"
          >
            Browse Marketplace
          </button>
          <button
            type="button"
            onClick={() => setActiveView('scanner')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <QrCode className="w-3.5 h-3.5" />
            QR Gate Check-In
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid sm:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Active Seller ID</div>
          <div className="font-mono tabular-nums text-lg font-bold text-[#09142B] mt-1">
            {activeSeller ? activeSeller.sellerCode : 'Not Activated'}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Total Tickets Sold</div>
          <div className="font-mono tabular-nums text-2xl font-bold text-[#09142B] mt-1">
            {sellers.reduce((a, s) => a + (s.totalSalesCount ?? 0), 0)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Commission Wallet</div>
          <div className="font-mono tabular-nums text-2xl font-bold text-emerald-700 mt-1">
            {formatCurrencyValue(totalCommissionDisplay, selectedCurrency, currencies)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Commission Rate</div>
          <div className="font-mono tabular-nums text-2xl font-bold text-[#2563EB] mt-1">
            {activeSeller?.commissionPct ?? commissionConfig.defaultSellerCommissionPct}%
          </div>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
        {(
          [
            { id: 'pos', label: 'Box Office POS' },
            { id: 'reports', label: 'Daily & Monthly Reports' },
            { id: 'codes', label: `Seller IDs (${sellers.length})` },
          ] as const
        ).map((tItem) => (
          <button
            key={tItem.id}
            type="button"
            onClick={() => setSellerTab(tItem.id)}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              sellerTab === tItem.id ? 'bg-[#09142B] text-white' : 'text-slate-600 hover:text-[#09142B]'
            }`}
          >
            {tItem.label}
          </button>
        ))}
      </div>

      {errorMsg && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800 flex items-center gap-2 font-medium">
          <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {statusMsg && (
        <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-[#09142B] flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-[#2563EB] shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {sellerTab === 'pos' && (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <form onSubmit={handlePosSellTicket} className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2 font-display text-base font-bold text-[#09142B]">
                <Ticket className="w-4 h-4 text-[#2563EB]" />
                Issue Ticket via Seller POS
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] font-mono font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded">
                <FlaskConical className="w-3 h-3" />
                TEST MODE
              </span>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Select Published Event <RequiredMark />
              </label>
              <select
                value={posEventId}
                onChange={(e) => setPosEventId(e.target.value)}
                className={`w-full px-3 py-2 text-sm border rounded-lg focus:outline-none ${
                  posEventId ? 'border-emerald-500' : 'border-red-500'
                }`}
              >
                {publishedEvents.length === 0 ? (
                  <option value="">No published events available</option>
                ) : (
                  publishedEvents.map((evt) => (
                    <option key={evt.id} value={evt.id}>
                      {evt.title} ({evt.city})
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Ticket Tier <RequiredMark />
                </label>
                <select
                  value={posTierId}
                  onChange={(e) => setPosTierId(e.target.value)}
                  className={`w-full px-3 py-2 text-sm border rounded-lg focus:outline-none ${
                    posTierId && posTierRemaining > 0 ? 'border-emerald-500' : 'border-red-500'
                  }`}
                >
                  {posTiers.map((tier) => (
                    <option key={tier.id} value={tier.id}>
                      {tier.name} — ${tier.price} ({Math.max(0, tier.quantity - tier.sold)} left)
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Quantity <RequiredMark />
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min={1}
                    max={posQtyMax}
                    disabled={posTierRemaining === 0}
                    value={Number.isNaN(posQty) ? '' : posQty}
                    onChange={(e) =>
                      setPosQty(e.target.value === '' ? Number.NaN : Math.floor(Number(e.target.value)))
                    }
                    className={getValidatedInputClass(
                      posQtyVal,
                      'w-full px-3 py-2 text-sm font-mono border rounded-lg focus:outline-none disabled:opacity-50 transition-colors'
                    )}
                  />
                  <FieldStatusIcon validation={posQtyVal} />
                </div>
                <FieldErrorText validation={posQtyVal} />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Customer Full Name <RequiredMark />
              </label>
              <div className="relative">
                <input
                  required
                  value={posCustomerName}
                  onChange={(e) => setPosCustomerName(e.target.value)}
                  placeholder="Customer Full Name"
                  className={getValidatedInputClass(posCustomerNameVal)}
                />
                <FieldStatusIcon validation={posCustomerNameVal} />
              </div>
              <FieldErrorText validation={posCustomerNameVal} />
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-1.5 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Total Charge ({posFinancials.totalAmount === 0 ? 'Free' : 'TEST MODE'})</span>
                <span className="font-mono tabular-nums font-bold text-[#09142B]">
                  {formatCurrencyValue(posFinancials.totalAmount, selectedCurrency, currencies)}
                </span>
              </div>
              <div className="flex justify-between text-emerald-700 font-semibold">
                <span>Your Seller Commission Earned</span>
                <span className="font-mono tabular-nums">
                  {formatCurrencyValue(posFinancials.sellerCommission, selectedCurrency, currencies)}
                </span>
              </div>
            </div>

            {selectedPosEvent && (
              <div
                className={`p-3.5 rounded-lg border space-y-2 text-xs transition-colors ${
                  posRulesVal.showError
                    ? 'bg-red-50/30 border-red-500'
                    : 'bg-emerald-50/30 border-emerald-500'
                }`}
              >
                <div className="flex items-center justify-between gap-2 font-semibold text-[#09142B]">
                  <span>
                    {t(language, 'eventRulesPolicies')} <RequiredMark /> ·{' '}
                    <span className="font-normal text-slate-600">
                      {selectedPosEvent.minimumAge && selectedPosEvent.minimumAge > 0
                        ? `${t(language, 'ageRestriction')}: ${selectedPosEvent.minimumAge}+`
                        : t(language, 'allAgesWelcome')}{' '}
                      · Refund: {selectedPosEvent.refundPolicy.replace('_', ' ')}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs" aria-label={posAcceptedRules ? 'Accepted' : 'Required'}>
                    {posAcceptedRules ? (
                      <span className="text-emerald-600 font-extrabold text-sm">✓</span>
                    ) : (
                      <span className="text-red-600 font-bold">❌</span>
                    )}
                  </span>
                </div>
                <label className="flex items-start gap-2.5 cursor-pointer select-none text-slate-700">
                  <input
                    type="checkbox"
                    checked={posAcceptedRules}
                    onChange={(e) => setPosAcceptedRules(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-[#2563EB] shrink-0"
                  />
                  <span>{t(language, 'acceptRulesCheckbox')}</span>
                </label>
                <FieldErrorText validation={posRulesVal} />
              </div>
            )}

            <button
              type="submit"
              disabled={posSelling || !isPosFormValid}
              className="w-full py-2.5 bg-[#2563EB] hover:bg-blue-700 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              {posTierRemaining === 0
                ? 'Tier Sold Out'
                : posSelling
                  ? 'Issuing Signed QR Pass...'
                  : 'Sell Ticket & Generate QR Pass'}
            </button>
          </form>

          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="font-display text-base font-bold text-[#09142B]">Issued POS Tickets</h2>
            {posIssuedTickets.length === 0 ? (
              <p className="text-xs text-slate-500">
                Complete a ticket sale on the left to generate HMAC-signed QR passes and printable PDF receipts immediately.
              </p>
            ) : (
              <div className="space-y-3">
                {posIssuedTickets.map((tkt) => (
                  <div key={tkt.id} className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <PosQrPreview payload={tkt.qrPayload} />
                      <div className="min-w-0 text-xs">
                        <div className="flex items-center gap-1.5 font-mono font-bold text-[#09142B]">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                          {tkt.ticketNumber}
                        </div>
                        <div className="text-slate-700 truncate">{tkt.customerName} · {tkt.ticketTypeName}</div>
                        <div className="text-slate-500 truncate">{tkt.eventTitle}</div>
                      </div>
                    </div>
                    <div className="flex flex-col gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => downloadTicketPdf(tkt, posEventRules, language)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#09142B] text-white text-xs font-semibold rounded cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                        PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => openScannerWithPayload(tkt.qrPayload)}
                        className="px-3 py-1 bg-white border border-slate-200 text-[#09142B] text-xs font-semibold rounded cursor-pointer"
                      >
                        Scan Gate
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {sellerTab === 'reports' && (
        <SalesReportPanel
          title="Seller Daily & Monthly Sales Reports"
          subtitle="Track tickets sold through your seller codes, gross order value, and commission payouts."
          bookings={sellerBookings}
          events={events}
          selectedCurrency={selectedCurrency}
          currencies={currencies}
          modeContext="seller"
        />
      )}

      {sellerTab === 'codes' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-[#09142B]">Your Seller Codes & Commissions</h2>
            {!activeSeller && (
              <button
                type="button"
                onClick={handleActivateSelfSeller}
                className="px-4 py-2 text-xs font-semibold bg-[#2563EB] text-white rounded-lg cursor-pointer"
              >
                Create Personal Seller ID
              </button>
            )}
          </div>
          {sellers.length === 0 ? (
            <p className="text-sm text-slate-500">
              No seller ID activated yet. Click Create Personal Seller ID above or receive an invite from an organizer.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {sellers.map((s) => (
                <div key={s.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
                  <div>
                    <div className="font-bold text-[#09142B]">{s.displayName}</div>
                    <div className="text-xs font-mono text-slate-500">Seller Code: {s.sellerCode}</div>
                  </div>
                  <div className="text-right font-mono text-xs">
                    <div className="font-bold text-[#2563EB]">{s.commissionPct}% Commission</div>
                    <div className="text-slate-500">
                      {s.totalSalesCount ?? 0} sales · ${(s.totalCommissionUsd ?? 0).toFixed(2)} earned · {s.status}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function PlayerHubView() {
  const { events, firebaseUser, profile, openEventDetail, selectedEventId: contextEventId } = useApp();
  const [entryMode, setEntryMode] = useState<'team' | 'solo'>('team');
  const [registrations, setRegistrations] = useState<PlayerRegistration[]>([]);
  const [myTeams, setMyTeams] = useState<TournamentTeamRegistration[]>([]);
  const [teamsLoading, setTeamsLoading] = useState(false);
  const [tournamentMatches, setTournamentMatches] = useState<TournamentMatch[]>([]);
  const [matchesLoading, setMatchesLoading] = useState(false);
  const [bracketSizeOverride, setBracketSizeOverride] = useState<BracketSize | 'auto'>('auto');

  const [hubEventId, setHubEventId] = useState('');
  // Solo player state
  const [gamerTag, setGamerTag] = useState('');
  const [soloTeamName, setSoloTeamName] = useState('');
  // Team registration state
  const [teamName, setTeamName] = useState('');
  const [captainName, setCaptainName] = useState('');
  const [captainTag, setCaptainTag] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [playersInput, setPlayersInput] = useState('');
  const [teamNotes, setTeamNotes] = useState('');
  const prefilledProfileUidRef = useRef<string | null>(null);
  const captainNameEditedRef = useRef(false);
  const contactEmailEditedRef = useRef(false);
  const contactPhoneEditedRef = useRef(false);

  const [division, setDivision] = useState('Open Bracket');
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const tournamentEvents = useMemo(
    () => events.filter((e) => e.status === 'published' && isTournamentEvent(e)),
    [events]
  );

  const selectedTournament = useMemo(
    () => tournamentEvents.find((e) => e.id === hubEventId) || null,
    [tournamentEvents, hubEventId]
  );

  const nonPublishedRequested = useMemo(() => {
    if (!contextEventId) return null;
    const raw = events.find((e) => e.id === contextEventId);
    if (raw && isTournamentEvent(raw) && raw.status !== 'published') return raw;
    return null;
  }, [events, contextEventId]);

  useEffect(() => {
    if (contextEventId && tournamentEvents.some((e) => e.id === contextEventId)) {
      setHubEventId(contextEventId);
      return;
    }
    if (tournamentEvents.length > 0 && !tournamentEvents.some((e) => e.id === hubEventId)) {
      setHubEventId(tournamentEvents[0].id);
    }
  }, [tournamentEvents, contextEventId, hubEventId]);

  useEffect(() => {
    if (!profile) {
      prefilledProfileUidRef.current = null;
      captainNameEditedRef.current = false;
      contactEmailEditedRef.current = false;
      contactPhoneEditedRef.current = false;
      return;
    }
    if (prefilledProfileUidRef.current === profile.uid) return;
    prefilledProfileUidRef.current = profile.uid;
    if (!captainNameEditedRef.current && profile.fullName) setCaptainName(profile.fullName);
    if (!contactEmailEditedRef.current && profile.email) setContactEmail(profile.email);
    if (!contactPhoneEditedRef.current && profile.phone) setContactPhone(profile.phone);
  }, [profile]);

  const loadPlayers = async () => {
    if (!firebaseUser) {
      setRegistrations([]);
      return;
    }
    try {
      const list = await fetchMyPlayerRegistrations(firebaseUser.uid);
      setRegistrations(list);
    } catch (err) {
      setErrorMsg(formatPermissionError(err, 'Unable to load your player registrations.'));
    }
  };

  useEffect(() => {
    loadPlayers();
  }, [firebaseUser]);

  useEffect(() => {
    if (!firebaseUser) {
      setMyTeams([]);
      setTeamsLoading(false);
      return;
    }
    setTeamsLoading(true);
    const unsub = subscribeMyTournamentTeams(
      firebaseUser.uid,
      (list) => {
        setMyTeams(list);
        setTeamsLoading(false);
      },
      (err) => {
        setTeamsLoading(false);
        setErrorMsg(formatPermissionError(err, 'Unable to subscribe to your team registrations.'));
      }
    );
    return () => unsub();
  }, [firebaseUser]);

  useEffect(() => {
    if (!hubEventId || selectedTournament?.isDemo) {
      setTournamentMatches([]);
      setMatchesLoading(false);
      return;
    }
    setMatchesLoading(true);
    const unsub = subscribeTournamentMatches(
      hubEventId,
      (list) => {
        setTournamentMatches(list);
        setMatchesLoading(false);
      },
      (err) => {
        setMatchesLoading(false);
        setErrorMsg(formatPermissionError(err, 'Unable to load tournament match schedule.'));
      }
    );
    return () => unsub();
  }, [hubEventId, selectedTournament?.isDemo]);

  const tournamentStandings = useMemo(
    () =>
      computeTournamentStandings({
        matches: tournamentMatches,
        participatingTeams: selectedTournament?.participatingTeams || [],
        registeredTeams: myTeams.filter((tItem) => tItem.eventId === hubEventId),
        categoryOrSport: selectedTournament?.tournamentMeta?.gameOrSport || selectedTournament?.category,
      }),
    [tournamentMatches, selectedTournament, myTeams, hubEventId]
  );

  const bracketPreview = useMemo(
    () =>
      buildTournamentBracketPreview({
        matches: tournamentMatches,
        standings: tournamentStandings,
        participatingTeams: selectedTournament?.participatingTeams || [],
        registeredTeams: myTeams.filter((tItem) => tItem.eventId === hubEventId),
        targetSize: bracketSizeOverride === 'auto' ? undefined : bracketSizeOverride,
      }),
    [tournamentMatches, tournamentStandings, selectedTournament, myTeams, hubEventId, bracketSizeOverride]
  );

  const parsedRoster = useMemo(() => {
    const items = playersInput
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    return Array.from(new Set(items)).slice(0, 25);
  }, [playersInput]);

  const duplicateTeamConflict = useMemo(() => {
    const key = teamName.trim() ? normalizeTeamKey(teamName) : '';
    if (!key || !hubEventId) return '';
    const inOwnTeams = myTeams.some(
      (tItem) =>
        tItem.eventId === hubEventId &&
        tItem.teamKey === key &&
        tItem.status !== 'rejected'
    );
    if (inOwnTeams) return `You have already registered "${teamName.trim()}" for this tournament.`;
    const inOfficialLineup = (selectedTournament?.participatingTeams || []).some(
      (existing) => normalizeTeamKey(existing) === key
    );
    if (inOfficialLineup) return `Team "${teamName.trim()}" is already registered in this tournament.`;
    return '';
  }, [teamName, hubEventId, myTeams, selectedTournament]);

  const rosterValidation = useMemo(() => {
    if (!playersInput.trim()) {
      return { valid: false, error: 'Add at least 1 player name (comma or newline separated).', showSuccess: false, showError: true };
    }
    if (parsedRoster.length < 1) {
      return { valid: false, error: 'Enter at least 1 valid player name.', showSuccess: false, showError: true };
    }
    if (parsedRoster.some((p) => p.length < 2 || p.length > 80)) {
      return { valid: false, error: 'Each player name must be between 2 and 80 characters.', showSuccess: false, showError: true };
    }
    return { valid: true, error: null, showSuccess: true, showError: false };
  }, [playersInput, parsedRoster]);

  const competitionVal = validateRequiredText(hubEventId, 'Competition', 1, 120);

  // Team validators
  const teamNameVal = duplicateTeamConflict
    ? { valid: false, error: duplicateTeamConflict, showSuccess: false, showError: true }
    : validateRequiredText(teamName, 'Team Name', 2, 80);
  const captainNameVal = validateRequiredText(captainName, 'Captain Full Name', 2, 120);
  const captainTagVal = validateRequiredText(captainTag, 'Captain Player Tag', 2, 64);
  const contactEmailVal = validateEmail(contactEmail, true, 'Captain Email');
  const contactPhoneVal = validatePhone(contactPhone, true, 'Captain Phone');
  const teamNotesVal = validateOptionalText(teamNotes, 'Notes', 300, 2);

  const isTeamFormValid =
    competitionVal.valid &&
    teamNameVal.valid &&
    captainNameVal.valid &&
    captainTagVal.valid &&
    contactEmailVal.valid &&
    contactPhoneVal.valid &&
    rosterValidation.valid &&
    teamNotesVal.valid;

  // Solo validators
  const gamerTagVal = validateRequiredText(gamerTag, 'Player / Gamer Tag', 2, 64);
  const soloTeamVal = validateOptionalText(soloTeamName, 'Team Name', 80, 2);
  const isPlayerFormValid = competitionVal.valid && gamerTagVal.valid && soloTeamVal.valid;

  const handleRegisterTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage('');
    setErrorMsg('');
    if (!firebaseUser || !profile) {
      try {
        await signInWithGooglePopup();
      } catch {
        setErrorMsg('Sign-in popup was closed or blocked.');
      }
      return;
    }
    if (!isTeamFormValid) return;
    setSubmitting(true);
    try {
      const created = await registerTournamentTeam({
        eventId: hubEventId,
        teamName: teamName.trim(),
        captainName: captainName.trim(),
        captainTag: captainTag.trim(),
        contactEmail: contactEmail.trim(),
        contactPhone: contactPhone.trim(),
        division,
        country: profile.country || 'PK',
        players: parsedRoster,
        notes: teamNotes.trim(),
      });
      setMessage(
        `Team "${created.teamName}" (${created.players.length} players) submitted with status PENDING approval.`
      );
      setTeamName('');
      setCaptainTag('');
      setPlayersInput('');
      setTeamNotes('');
    } catch (err) {
      setErrorMsg(formatPermissionError(err, 'Team registration failed.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegisterSolo = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage('');
    setErrorMsg('');
    if (!firebaseUser || !profile) {
      try {
        await signInWithGooglePopup();
      } catch {
        setErrorMsg('Sign-in popup was closed or blocked.');
      }
      return;
    }
    if (!isPlayerFormValid) return;
    setSubmitting(true);
    try {
      await registerPlayerForTournament({
        eventId: hubEventId,
        gamerOrPlayerTag: gamerTag.trim(),
        teamName: soloTeamName.trim(),
        division,
        country: profile.country || 'PK',
        entryFeePaid: false,
      });
      setMessage(`Submitted player registration "${gamerTag.trim()}" (pending organizer confirmation).`);
      setGamerTag('');
      setSoloTeamName('');
      await loadPlayers();
    } catch (err) {
      setErrorMsg(formatPermissionError(err, 'Tournament registration failed.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleWithdrawTeam = async (team: TournamentTeamRegistration) => {
    setErrorMsg('');
    setMessage('');
    try {
      await deleteTournamentTeam(team.id);
      setMessage(`Withdrew pending registration for "${team.teamName}".`);
    } catch (err) {
      setErrorMsg(formatPermissionError(err, 'Unable to withdraw team registration.'));
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 pb-24 space-y-6">
      <div className="border-b border-slate-200 pb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#09142B]">Player & Team Tournament Hub</h1>
          <p className="text-sm text-slate-500">
            Register official squads, track approval status in real time, and follow live match schedules.
          </p>
        </div>
        {selectedTournament && (
          <button
            type="button"
            onClick={() => openEventDetail(selectedTournament.id)}
            className="px-4 py-2 border border-slate-200 bg-white hover:bg-slate-50 text-[#09142B] text-xs font-semibold rounded-lg cursor-pointer"
          >
            Back to Tournament Details
          </button>
        )}
      </div>

      {nonPublishedRequested && (
        <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 font-medium">
          Registration for "{nonPublishedRequested.title}" is closed because its current status is "{nonPublishedRequested.status}".
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={entryMode === 'team' ? handleRegisterTeam : handleRegisterSolo}
          className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-display text-base font-bold text-[#09142B]">
              <Trophy className="w-4 h-4 text-[#EAB308]" />
              {entryMode === 'team' ? 'Team Registration Form' : 'Solo Player Entry'}
            </div>
            <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => {
                  setEntryMode('team');
                  setErrorMsg('');
                  setMessage('');
                }}
                className={`px-2.5 py-1 rounded-md cursor-pointer ${
                  entryMode === 'team' ? 'bg-[#09142B] text-white' : 'text-slate-600'
                }`}
              >
                Team
              </button>
              <button
                type="button"
                onClick={() => {
                  setEntryMode('solo');
                  setErrorMsg('');
                  setMessage('');
                }}
                className={`px-2.5 py-1 rounded-md cursor-pointer ${
                  entryMode === 'solo' ? 'bg-[#09142B] text-white' : 'text-slate-600'
                }`}
              >
                Solo Player
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Select Published Tournament <RequiredMark />
            </label>
            <select
              value={hubEventId}
              onChange={(e) => setHubEventId(e.target.value)}
              className={`w-full px-3 py-2 text-sm border rounded-lg focus:outline-none ${
                competitionVal.valid ? 'border-emerald-500' : 'border-red-500'
              }`}
            >
              {tournamentEvents.length === 0 ? (
                <option value="">No published tournaments accepting registrations</option>
              ) : (
                tournamentEvents.map((evt) => (
                  <option key={evt.id} value={evt.id}>
                    {evt.title} ({evt.category} · {evt.city})
                  </option>
                ))
              )}
            </select>
            <FieldErrorText validation={competitionVal} />
            {selectedTournament && (
              <div className="mt-2 p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-[11px] text-slate-600 space-y-0.5">
                <div className="font-semibold text-[#09142B]">
                  {selectedTournament.venue} · {selectedTournament.city}, {selectedTournament.country} · {selectedTournament.eventDate}
                </div>
                {selectedTournament.tournamentMeta?.prizePool && (
                  <div>
                    Prize Pool:{' '}
                    <span className="font-mono font-semibold text-[#09142B]">
                      {selectedTournament.tournamentMeta.prizePool}
                    </span>
                  </div>
                )}
                {selectedTournament.tournamentMeta?.registrationDeadline && (
                  <div>
                    Registration Deadline:{' '}
                    <span className="font-mono font-semibold text-[#09142B]">
                      {selectedTournament.tournamentMeta.registrationDeadline}
                    </span>
                  </div>
                )}
                {selectedTournament.tournamentMeta?.entryFeeNote && (
                  <div>
                    Entry Fee:{' '}
                    <span className="font-semibold text-[#09142B]">
                      {selectedTournament.tournamentMeta.entryFeeNote}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          {entryMode === 'team' ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Team Name <RequiredMark />
                  </label>
                  <div className="relative">
                    <input
                      required
                      value={teamName}
                      onChange={(e) => setTeamName(e.target.value)}
                      placeholder="e.g. Faisalabad Falcons"
                      className={getValidatedInputClass(teamNameVal)}
                    />
                    <FieldStatusIcon validation={teamNameVal} />
                  </div>
                  <FieldErrorText validation={teamNameVal} />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Division</label>
                  <select
                    value={division}
                    onChange={(e) => setDivision(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-emerald-500 rounded-lg focus:outline-none bg-white"
                  >
                    <option value="Open Bracket">Open Bracket</option>
                    <option value="Pro Qualifier">Pro Qualifier</option>
                    <option value="Premier Squad">Premier Squad</option>
                    <option value="Club Championship">Club Championship</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Captain Full Name <RequiredMark />
                  </label>
                  <div className="relative">
                    <input
                      required
                      value={captainName}
                      onChange={(e) => {
                        captainNameEditedRef.current = true;
                        setCaptainName(e.target.value);
                      }}
                      placeholder="Full name"
                      className={getValidatedInputClass(captainNameVal)}
                    />
                    <FieldStatusIcon validation={captainNameVal} />
                  </div>
                  <FieldErrorText validation={captainNameVal} />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Captain Player Tag / ID <RequiredMark />
                  </label>
                  <div className="relative">
                    <input
                      required
                      value={captainTag}
                      onChange={(e) => setCaptainTag(e.target.value)}
                      placeholder="e.g. Capt_Ali99"
                      className={getValidatedInputClass(captainTagVal)}
                    />
                    <FieldStatusIcon validation={captainTagVal} />
                  </div>
                  <FieldErrorText validation={captainTagVal} />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Contact Email <RequiredMark />
                  </label>
                  <div className="relative">
                    <input
                      required
                      type="email"
                      value={contactEmail}
                      onChange={(e) => {
                        contactEmailEditedRef.current = true;
                        setContactEmail(e.target.value);
                      }}
                      placeholder="captain@example.com"
                      className={getValidatedInputClass(contactEmailVal)}
                    />
                    <FieldStatusIcon validation={contactEmailVal} />
                  </div>
                  <FieldErrorText validation={contactEmailVal} />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Contact Phone <RequiredMark />
                  </label>
                  <div className="relative">
                    <input
                      required
                      type="tel"
                      value={contactPhone}
                      onChange={(e) => {
                        contactPhoneEditedRef.current = true;
                        setContactPhone(e.target.value);
                      }}
                      placeholder="+92 300 1234567"
                      className={getValidatedInputClass(contactPhoneVal)}
                    />
                    <FieldStatusIcon validation={contactPhoneVal} />
                  </div>
                  <FieldErrorText validation={contactPhoneVal} />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-slate-600">
                    Player Roster List (comma or one per line) <RequiredMark />
                  </label>
                  <span className="text-[11px] font-mono text-slate-500">{parsedRoster.length}/25</span>
                </div>
                <textarea
                  required
                  rows={3}
                  value={playersInput}
                  onChange={(e) => setPlayersInput(e.target.value)}
                  placeholder="Ali Khan, Bilal Ahmed, Usman Tariq, Hamza Raza..."
                  className={getValidatedInputClass(rosterValidation)}
                />
                <FieldErrorText validation={rosterValidation} />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Squad Notes (Optional)</label>
                <input
                  value={teamNotes}
                  onChange={(e) => setTeamNotes(e.target.value)}
                  placeholder="Jersey colors or availability notes"
                  className={getValidatedInputClass(teamNotesVal)}
                />
                <FieldErrorText validation={teamNotesVal} />
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Player / Gamer Tag <RequiredMark />
                </label>
                <div className="relative">
                  <input
                    required
                    value={gamerTag}
                    onChange={(e) => setGamerTag(e.target.value)}
                    placeholder="e.g. Striker_99"
                    className={getValidatedInputClass(gamerTagVal)}
                  />
                  <FieldStatusIcon validation={gamerTagVal} />
                </div>
                <FieldErrorText validation={gamerTagVal} />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Team Name (Optional)</label>
                  <div className="relative">
                    <input
                      value={soloTeamName}
                      onChange={(e) => setSoloTeamName(e.target.value)}
                      placeholder="Team Alpha"
                      className={getValidatedInputClass(soloTeamVal)}
                    />
                    <FieldStatusIcon validation={soloTeamVal} />
                  </div>
                  <FieldErrorText validation={soloTeamVal} />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Division</label>
                  <select
                    value={division}
                    onChange={(e) => setDivision(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-emerald-500 rounded-lg focus:outline-none bg-white"
                  >
                    <option value="Open Bracket">Open Bracket</option>
                    <option value="Pro Qualifier">Pro Qualifier</option>
                    <option value="Premier Squad">Premier Squad</option>
                  </select>
                </div>
              </div>
            </>
          )}

          {errorMsg && <p className="text-xs text-red-700 font-medium">{errorMsg}</p>}
          {message && <p className="text-xs text-emerald-700 font-medium">{message}</p>}

          <div className="flex gap-2">
            <button
              type="submit"
              disabled={
                submitting ||
                (Boolean(firebaseUser) && (entryMode === 'team' ? !isTeamFormValid : !isPlayerFormValid))
              }
              className="flex-1 py-2.5 bg-[#2563EB] hover:bg-blue-700 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              {!firebaseUser
                ? 'Sign In to Register'
                : submitting
                  ? 'Submitting...'
                  : entryMode === 'team'
                    ? 'Submit Team Registration'
                    : 'Submit Player Registration'}
            </button>
            {hubEventId && (
              <button
                type="button"
                onClick={() => openEventDetail(hubEventId)}
                className="px-4 py-2.5 border border-slate-200 text-xs font-semibold rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Buy Ticket Pass
              </button>
            )}
          </div>
        </form>

        <div className="lg:col-span-7 space-y-6">
          {/* User's Registered Teams (Real-Time) */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-display text-base font-bold text-[#09142B]">
                <Users className="w-4 h-4 text-[#2563EB]" />
                Your Registered Teams
              </div>
              <span className="text-[11px] font-mono text-slate-500">Live Status</span>
            </div>

            {!firebaseUser ? (
              <p className="text-sm text-slate-500">Sign in to view your registered teams and approval updates.</p>
            ) : teamsLoading ? (
              <p className="text-sm text-slate-500">Loading your registered teams...</p>
            ) : myTeams.length === 0 ? (
              <p className="text-sm text-slate-500">
                You have not registered any teams yet. Submit the form to enter a squad.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {myTeams.map((team) => {
                  const evt = events.find((e) => e.id === team.eventId);
                  const slotInfo = resolveTeamBracketSlotStatus(
                    team,
                    team.eventId === hubEventId ? tournamentMatches : []
                  );
                  const bracketTone =
                    slotInfo.tone === 'indigo'
                      ? 'bg-indigo-50 border-indigo-200 text-indigo-800'
                      : slotInfo.tone === 'emerald'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : slotInfo.tone === 'blue'
                          ? 'bg-blue-50 border-blue-200 text-[#2563EB]'
                          : slotInfo.tone === 'red'
                            ? 'bg-red-50 border-red-200 text-red-700'
                            : slotInfo.tone === 'slate'
                              ? 'bg-slate-100 border-slate-300 text-slate-700'
                              : 'bg-amber-50 border-amber-200 text-amber-800';
                  return (
                    <div key={team.id} className="py-3.5 space-y-2 text-xs">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-sm text-[#09142B]">{team.teamName}</div>
                          <div className="text-slate-600">
                            {evt?.title || team.eventId} · {team.division}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-1 font-mono font-bold uppercase px-2 py-0.5 rounded border text-[11px] ${
                              team.status === 'approved' || team.status === 'checked_in'
                                ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                                : team.status === 'rejected'
                                  ? 'bg-red-50 border-red-200 text-red-700'
                                  : 'bg-amber-50 border-amber-300 text-amber-800'
                            }`}
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            {slotInfo.approvalStatusLabel}
                          </span>
                          {team.status === 'pending' && (
                            <button
                              type="button"
                              onClick={() => handleWithdrawTeam(team)}
                              className="px-2 py-0.5 border border-slate-200 hover:bg-red-50 hover:text-red-700 rounded text-[11px] font-semibold cursor-pointer"
                            >
                              Withdraw
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="text-slate-600">
                        Captain: <span className="font-semibold text-[#09142B]">{team.captainName}</span> ({team.captainTag}) ·{' '}
                        <span className="font-mono">{team.contactEmail}</span> · <span className="font-mono">{team.contactPhone}</span>
                      </div>
                      <div className="text-slate-500">
                        Roster ({team.players.length}): {team.players.join(', ')}
                      </div>
                      <div className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded px-2.5 py-1.5 flex flex-wrap items-center gap-2">
                        <span className={`font-mono text-[10px] font-bold px-1.5 py-0.5 rounded border ${bracketTone}`}>
                          {slotInfo.bracketStatus}
                        </span>
                        <span className="font-mono">{slotInfo.slotSummary}</span>
                        {team.reviewNote && <span>· Organizer Note: {team.reviewNote}</span>}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Live Match Schedule for Selected Tournament */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-display text-base font-bold text-[#09142B]">
                <Trophy className="w-4 h-4 text-[#EAB308]" />
                {selectedTournament ? `${selectedTournament.title} — Match Schedule` : 'Live Match Schedule'}
              </div>
              <span className="text-[11px] font-mono text-slate-500">Auto-Updating</span>
            </div>

            {matchesLoading ? (
              <p className="text-sm text-slate-500">Loading tournament match schedule...</p>
            ) : tournamentMatches.length === 0 ? (
              <p className="text-sm text-slate-500">
                No match fixtures scheduled for this tournament yet. Updates appear automatically when created by the organizer.
              </p>
            ) : (
              <div className="space-y-2.5">
                {tournamentMatches.map((m) => (
                  <div
                    key={m.id}
                    className="p-3 border border-slate-200 rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-mono text-[11px] font-semibold text-[#2563EB]">
                        {m.roundName} · Match #{m.matchNumber}
                      </div>
                      <div className="font-bold text-sm text-[#09142B] break-words">
                        {m.teamAName} vs {m.teamBName}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 break-words">
                        {m.matchDate} · {m.matchTime} · {m.venue}
                      </div>
                      {m.scoreSummary && (
                        <div className="text-[11px] font-semibold text-emerald-700 mt-0.5 break-words">
                          Score: {m.scoreSummary}
                        </div>
                      )}
                      <MatchOutcomeBadge parsed={tournamentStandings.parsedMatchesById[m.id]} />
                    </div>
                    <span
                      className={`font-mono font-bold uppercase px-2 py-0.5 rounded border text-[11px] ${
                        m.status === 'live'
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                          : m.status === 'completed'
                            ? 'bg-slate-100 border-slate-300 text-slate-700'
                            : m.status === 'postponed'
                              ? 'bg-amber-50 border-amber-300 text-amber-800'
                              : m.status === 'cancelled'
                                ? 'bg-red-50 border-red-200 text-red-700'
                                : 'bg-blue-50 border-blue-200 text-[#2563EB]'
                      }`}
                    >
                      {m.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Live Tournament Points Table (Auto-Synced with Organizer Studio) */}
          <TournamentStandingsCard
            standings={tournamentStandings}
            title={selectedTournament ? `${selectedTournament.title} — Points Table` : 'Tournament Points Table'}
            loading={matchesLoading}
          />

          {/* Read-Only Knockout Bracket Preview & Advancement Suggestions */}
          <TournamentBracketCard
            preview={bracketPreview}
            title={selectedTournament ? `${selectedTournament.title} — Bracket Preview` : 'Tournament Bracket Preview'}
            selectedSize={bracketSizeOverride}
            onSelectSize={setBracketSizeOverride}
          />

          {/* Solo Player Registrations (Legacy / Individual Entries) */}
          {registrations.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex items-center gap-2 font-display text-base font-bold text-[#09142B]">
                <Users className="w-4 h-4 text-[#2563EB]" />
                Your Individual Player Entries
              </div>
              <div className="divide-y divide-slate-100">
                {registrations.map((reg) => {
                  const evt = events.find((e) => e.id === reg.eventId);
                  return (
                    <div key={reg.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div>
                        <div className="font-bold text-sm text-[#09142B]">{evt?.title || reg.eventId}</div>
                        <div className="text-slate-600 mt-0.5">
                          Tag: <span className="font-mono font-semibold">{reg.gamerOrPlayerTag}</span>
                          {reg.teamName ? ` · Team: ${reg.teamName}` : ''} · {reg.division}
                        </div>
                        <div className="text-slate-500 mt-0.5">
                          Schedule: {evt?.eventDate} {evt?.eventTime} · {reg.matchSlot}
                        </div>
                      </div>
                      <div className="inline-flex items-center gap-1.5 font-semibold uppercase text-emerald-700">
                        <ShieldCheck className="w-4 h-4" />
                        {reg.status}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
