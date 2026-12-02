import { useEffect, useMemo, useState } from 'react';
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
  fetchUserDashboardData,
  registerPlayerForTournament,
  selfActivateSellerAccount,
} from '../services/firestoreService';
import type {
  BookingRecord,
  PlayerRegistration,
  SellerProfile,
  TicketRecord,
  WalletRecord,
} from '../types/models';
import { buildRulesSummaryText, downloadTicketPdf, generateQrDataUrl } from '../utils/pdfTicket';
import {
  validateOptionalText,
  validateQuantityValue,
  validateRequiredText,
} from '../utils/formValidation';
import { SalesReportPanel } from './SalesReportPanel';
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
  const { events, firebaseUser, profile, openEventDetail } = useApp();
  const [registrations, setRegistrations] = useState<PlayerRegistration[]>([]);
  const [selectedEventId, setSelectedEventId] = useState('');
  const [gamerTag, setGamerTag] = useState('');
  const [teamName, setTeamName] = useState('');
  const [division, setDivision] = useState('Open Bracket');
  const [message, setMessage] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const tournamentEvents = useMemo(
    () => events.filter((e) => e.categoryGroup === 'SPORTS' || e.categoryGroup === 'GAMING'),
    [events]
  );

  useEffect(() => {
    if (tournamentEvents.length > 0 && !selectedEventId) {
      setSelectedEventId(tournamentEvents[0].id);
    }
  }, [tournamentEvents, selectedEventId]);

  const loadPlayers = async () => {
    if (!firebaseUser) return;
    try {
      const data = await fetchUserDashboardData(firebaseUser.uid);
      setRegistrations(data.players);
    } catch (err) {
      setErrorMsg(formatPermissionError(err, 'Unable to load your tournament registrations.'));
    }
  };

  useEffect(() => {
    loadPlayers();
  }, [firebaseUser]);

  const gamerTagVal = validateRequiredText(gamerTag, 'Player / Gamer Tag', 2, 64);
  const teamNameVal = validateOptionalText(teamName, 'Team Name', 80, 2);
  const competitionVal = validateRequiredText(selectedEventId, 'Competition', 1, 120);
  const isPlayerFormValid = competitionVal.valid && gamerTagVal.valid && teamNameVal.valid;

  const handleRegister = async (e: React.FormEvent) => {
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
    try {
      await registerPlayerForTournament({
        eventId: selectedEventId,
        gamerOrPlayerTag: gamerTag.trim(),
        teamName: teamName.trim(),
        division,
        country: profile.country,
        entryFeePaid: true,
      });
      setMessage(`Registered "${gamerTag}" into tournament roster.`);
      setGamerTag('');
      setTeamName('');
      await loadPlayers();
    } catch (err) {
      setErrorMsg(formatPermissionError(err, 'Tournament registration failed.'));
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 pb-24 space-y-6">
      <div className="border-b border-slate-200 pb-4">
        <h1 className="font-display text-2xl font-bold text-[#09142B]">Player & Tournament Registration</h1>
        <p className="text-sm text-slate-500">
          Register solo or join squads for international sports and esports competitions.
        </p>
      </div>

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={handleRegister} className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2 font-display text-base font-bold text-[#09142B]">
            <Trophy className="w-4 h-4 text-[#EAB308]" />
            Tournament Entry Form
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Select Competition <RequiredMark />
            </label>
            <select
              value={selectedEventId}
              onChange={(e) => setSelectedEventId(e.target.value)}
              className={`w-full px-3 py-2 text-sm border rounded-lg focus:outline-none ${
                competitionVal.valid ? 'border-emerald-500' : 'border-red-500'
              }`}
            >
              {tournamentEvents.length === 0 ? (
                <option value="">No active tournaments available</option>
              ) : (
                tournamentEvents.map((evt) => (
                  <option key={evt.id} value={evt.id}>
                    {evt.title} ({evt.category})
                  </option>
                ))
              )}
            </select>
            <FieldErrorText validation={competitionVal} />
          </div>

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
                  value={teamName}
                  onChange={(e) => setTeamName(e.target.value)}
                  placeholder="Team Alpha"
                  className={getValidatedInputClass(teamNameVal)}
                />
                <FieldStatusIcon validation={teamNameVal} />
              </div>
              <FieldErrorText validation={teamNameVal} />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Division</label>
              <select value={division} onChange={(e) => setDivision(e.target.value)} className="w-full px-3 py-2 text-sm border border-emerald-500 rounded-lg focus:outline-none">
                <option value="Open Bracket">Open Bracket</option>
                <option value="Pro Qualifier">Pro Qualifier</option>
                <option value="Premier Squad">Premier Squad</option>
              </select>
            </div>
          </div>

          {errorMsg && <p className="text-xs text-red-700 font-medium">{errorMsg}</p>}
          {message && <p className="text-xs text-emerald-700 font-medium">{message}</p>}

          <div className="flex gap-2">
            <button
              type="submit"
              disabled={Boolean(firebaseUser) && !isPlayerFormValid}
              className="flex-1 py-2.5 bg-[#2563EB] hover:bg-blue-700 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              {firebaseUser ? 'Submit Player Registration' : 'Sign In to Register'}
            </button>
            {selectedEventId && (
              <button
                type="button"
                onClick={() => openEventDetail(selectedEventId)}
                className="px-4 py-2.5 border border-slate-200 text-xs font-semibold rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Buy Player Pass
              </button>
            )}
          </div>
        </form>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2 font-display text-base font-bold text-[#09142B]">
            <Users className="w-4 h-4 text-[#2563EB]" />
            Your Tournament Schedule & Status
          </div>

          {registrations.length === 0 ? (
            <p className="text-sm text-slate-500">You have not joined any tournaments yet.</p>
          ) : (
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
          )}
        </div>
      </div>
    </div>
  );
}
