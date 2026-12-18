import { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import {
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  FlaskConical,
  Globe,
  Images,
  Lock,
  Mail,
  MapPin,
  Maximize2,
  Phone,
  QrCode,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
  Ticket,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import {
  getCategoryGroupMeta,
  isFestivalEvent,
  isTournamentEvent,
  resolveEffectiveGroup,
} from '../utils/categoryMeta';
import { useApp } from '../context/AppContext';
import { buildDefaultRulesForEvent } from '../data/catalog';
import { DEMO_EVENTS, DEMO_TICKET_TYPES } from '../data/demoCatalog';
import { convertUsdToCurrency, formatCurrencyValue, t } from '../i18n/translations';
import {
  db,
  formatPermissionError,
  handleFirestoreError,
  OperationType,
  signInWithGooglePopup,
} from '../lib/firebase';
import {
  completeBookingTransaction,
  reportReview,
  submitVerifiedReview,
  subscribeTournamentMatches,
  validateCouponCode,
} from '../services/firestoreService';
import type {
  CouponRecord,
  PaymentProviderId,
  ReviewRecord,
  TicketRecord,
  TournamentMatch,
} from '../types/models';
import { buildRulesSummaryText, downloadTicketPdf, generateQrDataUrl } from '../utils/pdfTicket';
import {
  validateCouponCodeInput,
  validateOptionalText,
  validateQuantityValue,
  validateSellerCodeInput,
} from '../utils/formValidation';
import { EventRulesSection } from './EventRulesSection';
import { FormattedDescription, stripMarkdownSymbols } from './FormattedDescription';
import {
  FieldErrorText,
  FieldStatusIcon,
  getValidatedInputClass,
  RequiredMark,
} from './ValidationIndicator';

function IssuedQrThumbnail({ payload }: { payload: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    generateQrDataUrl(payload).then(setSrc).catch(() => {});
  }, [payload]);
  if (!src) return <div className="w-16 h-16 bg-slate-100 rounded animate-pulse shrink-0" />;
  return <img src={src} alt="Issued Ticket QR" className="w-16 h-16 rounded border border-slate-200 bg-white p-0.5 shrink-0" />;
}

interface ProviderStatus {
  id: PaymentProviderId;
  configured: boolean;
  supportedInCountry: boolean;
}

function extractCheckoutError(err: unknown): string {
  return formatPermissionError(err, 'Checkout failed.');
}

export function EventDetailView() {
  const {
    events,
    ticketTypes,
    eventRules,
    selectedEventId,
    setActiveView,
    openTournamentRegistration,
    catalogReady,
    catalogError,
    firebaseUser,
    profile,
    selectedCurrency,
    currencies,
    commissionConfig,
    countries,
    language,
    openScannerWithPayload,
  } = useApp();

  const event = useMemo(() => {
    if (selectedEventId) {
      return (
        events.find((e) => e.id === selectedEventId) ||
        DEMO_EVENTS.find((e) => e.id === selectedEventId) ||
        null
      );
    }
    return events[0] || DEMO_EVENTS[0] || null;
  }, [events, selectedEventId]);
  const eventTiers = useMemo(() => {
    if (!event) return [];
    const source = event.isDemo ? DEMO_TICKET_TYPES : ticketTypes;
    return source.filter((tItem) => tItem.eventId === event.id);
  }, [ticketTypes, event]);

  const rawEventRules = useMemo(
    () => (event ? eventRules.filter((r) => r.eventId === event.id) : []),
    [eventRules, event]
  );

  const effectiveRules = useMemo(() => {
    if (!event) return [];
    if (rawEventRules.length > 0) return rawEventRules;
    return buildDefaultRulesForEvent(event.id, event.organizerId, event.refundPolicy, {
      minimumAge: event.minimumAge ?? 0,
    });
  }, [rawEventRules, event]);

  const galleryImages = useMemo(() => {
    if (!event) return [];
    const merged = [event.posterUrl, ...(event.galleryUrls || [])].filter((u): u is string => Boolean(u && u.trim()));
    return Array.from(new Set(merged));
  }, [event]);

  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const [selectedTierId, setSelectedTierId] = useState<string>('');
  const [quantity, setQuantity] = useState<number>(1);
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<CouponRecord | null>(null);
  const [couponMessage, setCouponMessage] = useState<string>('');
  const [sellerCodeInput, setSellerCodeInput] = useState('');
  const [paymentProvider, setPaymentProvider] = useState<PaymentProviderId>('test_mode');
  const [countryProviders, setCountryProviders] = useState<ProviderStatus[]>([]);
  const [acceptedRules, setAcceptedRules] = useState(false);
  const [calcResult, setCalcResult] = useState({
    subtotal: 0,
    discountAmount: 0,
    taxAmount: 0,
    platformFee: 0,
    sellerCommission: 0,
    organizerNet: 0,
    totalAmount: 0,
  });

  const [reviews, setReviews] = useState<ReviewRecord[]>([]);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewError, setReviewError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const [issuedTickets, setIssuedTickets] = useState<TicketRecord[]>([]);
  const [imgFailed, setImgFailed] = useState(false);
  const [matches, setMatches] = useState<TournamentMatch[]>([]);
  const [matchesLoading, setMatchesLoading] = useState(false);
  const [matchesError, setMatchesError] = useState('');

  // Reset event-specific UI state when switching events
  useEffect(() => {
    setAcceptedRules(false);
    setCheckoutError('');
    setIssuedTickets([]);
    setAppliedCoupon(null);
    setCouponInput('');
    setCouponMessage('');
    setActiveImageIdx(0);
    setImgFailed(false);
  }, [event?.id]);

  useEffect(() => {
    if (eventTiers.length > 0 && !eventTiers.some((tItem) => tItem.id === selectedTierId)) {
      const firstAvailable = eventTiers.find((tItem) => tItem.quantity - tItem.sold > 0) || eventTiers[0];
      setSelectedTierId(firstAvailable.id);
    }
  }, [eventTiers, selectedTierId]);

  const selectedTier = useMemo(
    () => eventTiers.find((tItem) => tItem.id === selectedTierId) || eventTiers[0],
    [eventTiers, selectedTierId]
  );

  const selectedTierRemaining = selectedTier ? Math.max(0, selectedTier.quantity - selectedTier.sold) : 0;

  useEffect(() => {
    if (selectedTierRemaining > 0 && quantity > selectedTierRemaining) {
      setQuantity(selectedTierRemaining);
    } else if (quantity < 1) {
      setQuantity(1);
    }
  }, [selectedTierRemaining, quantity]);

  // Fetch legal payment providers for event/user country
  useEffect(() => {
    if (!event) return;
    fetch(`/api/payments/providers?country=${encodeURIComponent(event.country)}`)
      .then((r) => r.json())
      .then((data: { providers?: ProviderStatus[] }) => {
        if (data.providers) setCountryProviders(data.providers);
      })
      .catch(() => {});
  }, [event]);

  // Fetch verified reviews for live Firestore events only
  useEffect(() => {
    if (!event || event.isDemo) {
      setReviews([]);
      return;
    }
    const unsub = onSnapshot(
      query(collection(db, 'reviews'), where('eventId', '==', event.id), where('verifiedPurchase', '==', true)),
      (snap) => setReviews(snap.docs.map((d) => d.data() as ReviewRecord)),
      (err) => handleFirestoreError(err, OperationType.LIST, 'reviews')
    );
    return () => unsub();
  }, [event]);

  // Subscribe to live structured tournament match schedule without manual refresh
  useEffect(() => {
    if (!event || event.isDemo || !isTournamentEvent(event)) {
      setMatches([]);
      setMatchesLoading(false);
      setMatchesError('');
      return;
    }
    setMatchesLoading(true);
    setMatchesError('');
    const unsub = subscribeTournamentMatches(
      event.id,
      (list) => {
        setMatches(list);
        setMatchesLoading(false);
      },
      (err) => {
        setMatchesLoading(false);
        setMatchesError(formatPermissionError(err, 'Unable to load match schedule.'));
      }
    );
    return () => unsub();
  }, [event]);

  // Compute server-verified fee/tax/commission breakdown
  useEffect(() => {
    if (!event || !selectedTier) return;
    const countryTax = countries.find((c) => c.id === event.country)?.taxRatePct ?? event.taxRatePct ?? 0;
    const discountPct = appliedCoupon?.discountPct || 0;

    fetch('/api/commissions/calculate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        unitPrice: selectedTier.price,
        quantity,
        discountPct,
        taxRatePct: countryTax,
        platformPct: commissionConfig.percentagePct,
        fixedTicketFee: commissionConfig.fixedTicketFeeUsd,
        sellerCommissionPct: sellerCodeInput.trim() ? commissionConfig.defaultSellerCommissionPct : 0,
      }),
    })
      .then((r) => r.json())
      .then((res) => {
        setCalcResult(res);
        setPaymentProvider((prev) => {
          if (res.totalAmount === 0) return 'free';
          return prev === 'free' ? 'test_mode' : prev;
        });
      })
      .catch(() => {});
  }, [event, selectedTier, quantity, appliedCoupon, commissionConfig, countries, sellerCodeInput]);

  if (!event && !catalogReady) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-16 text-center space-y-3">
        <div className="w-8 h-8 border-2 border-[#2563EB] border-t-transparent rounded-full animate-spin mx-auto" />
        <p className="text-sm font-medium text-slate-600">Loading tournament and event details...</p>
      </div>
    );
  }

  if (!event) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 space-y-4">
          <Trophy className="w-10 h-10 text-slate-400 mx-auto" />
          <h1 className="font-display text-xl font-bold text-[#09142B]">Event or Tournament Not Found</h1>
          <p className="text-sm text-slate-600">
            {selectedEventId
              ? `The requested listing (${selectedEventId}) is unavailable, unpublished, or removed.`
              : 'Select an event or tournament from the marketplace to view full details.'}
          </p>
          {catalogError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 font-medium">
              {catalogError}
            </div>
          )}
          <button
            type="button"
            onClick={() => setActiveView('explore')}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            {t(language, 'backToMarketplace')}
          </button>
        </div>
      </div>
    );
  }

  const shareUrl = `${window.location.origin}/?event=${encodeURIComponent(event.id)}`;
  const shareTitle = `${event.title} — ${event.city}, ${event.country} (${event.eventDate})`;
  const shareSummary = stripMarkdownSymbols(event.shortDescription || event.description).slice(0, 140);
  const shareBody = `${shareTitle}\n${shareSummary}\n${shareUrl}`;

  const socialShareLinks = [
    {
      name: 'WhatsApp',
      href: `https://wa.me/?text=${encodeURIComponent(shareBody)}`,
      className: 'border-emerald-200 text-emerald-800 bg-emerald-50 hover:bg-emerald-100',
    },
    {
      name: 'Facebook',
      href: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`,
      className: 'border-blue-200 text-blue-800 bg-blue-50 hover:bg-blue-100',
    },
    {
      name: 'X / Twitter',
      href: `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareTitle)}&url=${encodeURIComponent(shareUrl)}`,
      className: 'border-slate-200 text-[#09142B] bg-slate-50 hover:bg-slate-100',
    },
    {
      name: 'Telegram',
      href: `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareTitle)}`,
      className: 'border-sky-200 text-sky-800 bg-sky-50 hover:bg-sky-100',
    },
    {
      name: 'LinkedIn',
      href: `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`,
      className: 'border-indigo-200 text-indigo-800 bg-indigo-50 hover:bg-indigo-100',
    },
    {
      name: 'Email',
      href: `mailto:?subject=${encodeURIComponent(shareTitle)}&body=${encodeURIComponent(shareBody)}`,
      className: 'border-slate-200 text-slate-700 bg-white hover:bg-slate-50',
    },
  ];

  const handleCopyShareLink = () => {
    navigator.clipboard?.writeText(shareUrl).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const handleApplyCoupon = async () => {
    setCouponMessage('');
    if (event.isDemo) {
      setCouponMessage('DEMO preview listing — coupons apply to live published events.');
      return;
    }
    if (!couponInput.trim()) return;
    if (!firebaseUser) {
      setCouponMessage('Please sign in first to validate a coupon.');
      return;
    }
    try {
      const found = await validateCouponCode(event.id, couponInput);
      if (!found) {
        setAppliedCoupon(null);
        setCouponMessage('Coupon code is invalid, expired, or reached max redemptions.');
      } else {
        setAppliedCoupon(found);
        setCouponMessage(`Applied ${found.discountPct}% discount (${found.code}).`);
      }
    } catch (err) {
      setAppliedCoupon(null);
      setCouponMessage(formatPermissionError(err, 'Could not validate coupon code.'));
    }
  };

  const handleCheckout = async () => {
    setCheckoutError('');
    if (event.isDemo) {
      setCheckoutError('This is a DEMO sample listing. Checkout is enabled on live organizer-published events.');
      return;
    }
    if (!firebaseUser || !profile) {
      await signInWithGooglePopup();
      return;
    }
    if (!selectedTier) return;
    if (event.status !== 'published') {
      setCheckoutError(`Ticket sales are currently ${event.status}.`);
      return;
    }
    if (selectedTier.sold + quantity > selectedTier.quantity) {
      setCheckoutError('Requested quantity exceeds remaining tier inventory.');
      return;
    }
    if (!acceptedRules) {
      setCheckoutError(t(language, 'mustAcceptRulesError'));
      return;
    }

    const rulesSummary = buildRulesSummaryText(effectiveRules, language);
    setSubmitting(true);
    try {
      // Zero-cost tickets (Free Entry or 100% Discount Coupon) issue directly via atomic Firestore transaction
      if (calcResult.totalAmount === 0 || paymentProvider === 'free') {
        if (calcResult.totalAmount > 0) {
          setCheckoutError('Free Entry checkout only applies when total payable amount is $0.00.');
          setSubmitting(false);
          return;
        }
        const result = await completeBookingTransaction({
          event,
          ticketType: selectedTier,
          quantity,
          customer: profile,
          paymentProvider: 'free',
          coupon: appliedCoupon,
          sellerId: sellerCodeInput.trim() || undefined,
          acceptedEventRules: true,
          rulesSummary,
          financials: calcResult,
        });
        setIssuedTickets(result.tickets);
        return;
      }

      // Development TEST MODE payment checkout (clearly marked, no external API keys required)
      if (paymentProvider === 'test_mode') {
        const authRes = await fetch('/api/payments/test-mode/authorize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            eventId: event.id,
            totalAmount: calcResult.totalAmount,
            currency: event.baseCurrency,
          }),
        });
        const authData = (await authRes.json()) as { verified?: boolean; transactionRef?: string; error?: string };
        if (!authRes.ok || !authData.verified || !authData.transactionRef) {
          setCheckoutError(authData.error || 'TEST MODE authorization failed.');
          return;
        }
        const result = await completeBookingTransaction({
          event,
          ticketType: selectedTier,
          quantity,
          customer: profile,
          paymentProvider: 'test_mode',
          paymentSessionId: authData.transactionRef,
          coupon: appliedCoupon,
          sellerId: sellerCodeInput.trim() || undefined,
          acceptedEventRules: true,
          rulesSummary,
          financials: calcResult,
        });
        setIssuedTickets(result.tickets);
        return;
      }

      // Paid checkout via real server payment gateway APIs
      if (paymentProvider === 'stripe' || paymentProvider === 'apple_pay' || paymentProvider === 'google_pay') {
        const convertedTotal = convertUsdToCurrency(calcResult.totalAmount, selectedCurrency, currencies);
        const draftId = `draft_${Date.now()}`;
        sessionStorage.setItem(
          'gtp_pending_checkout',
          JSON.stringify({
            draftId,
            eventId: event.id,
            ticketTypeId: selectedTier.id,
            quantity,
            coupon: appliedCoupon,
            sellerId: sellerCodeInput.trim(),
            acceptedEventRules: true,
            rulesSummary,
            financials: calcResult,
          })
        );
        const res = await fetch('/api/payments/stripe/create-session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            eventTitle: `${event.title} (${selectedTier.name} x${quantity})`,
            currency: selectedCurrency,
            totalAmount: convertedTotal,
            bookingDraftId: draftId,
          }),
        });
        const data = (await res.json()) as { checkoutUrl?: string; message?: string; error?: string };
        if (!res.ok || !data.checkoutUrl) {
          setCheckoutError(
            data.message ||
              'Stripe secret key is not configured in server secrets. Configure STRIPE_SECRET_KEY in AI Studio Secrets, or select TEST MODE / Free Entry.'
          );
          return;
        }
        window.location.assign(data.checkoutUrl);
        return;
      }

      if (paymentProvider === 'paypal') {
        const convertedTotal = convertUsdToCurrency(calcResult.totalAmount, selectedCurrency, currencies);
        const res = await fetch('/api/payments/paypal/create-order', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            totalAmount: convertedTotal,
            currency: selectedCurrency,
          }),
        });
        const data = (await res.json()) as { id?: string; message?: string; links?: { rel: string; href: string }[] };
        if (!res.ok || !data.id) {
          setCheckoutError(
            data.message ||
              'PayPal credentials are not configured in server secrets. Configure PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET in AI Studio Secrets.'
          );
          return;
        }
        const approveLink = data.links?.find((l) => l.rel === 'approve')?.href;
        if (approveLink) {
          window.location.assign(approveLink);
        }
        return;
      }

      setCheckoutError('Local payment gateway requires merchant credentials in server configuration.');
    } catch (err) {
      setCheckoutError(extractCheckoutError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const qtyMax = Math.max(1, Math.min(10, selectedTierRemaining || 1));
  const quantityVal =
    selectedTierRemaining === 0
      ? { valid: false, error: 'Selected ticket tier is sold out.', showSuccess: false, showError: true }
      : validateQuantityValue(quantity, 1, qtyMax, 'Quantity');
  const sellerCodeVal = validateSellerCodeInput(sellerCodeInput);
  const couponCodeVal = validateCouponCodeInput(couponInput, false);
  const reviewCommentVal = validateOptionalText(reviewComment, 'Review comment', 1000, 3);

  const selectedProviderMeta = countryProviders.find((p) => p.id === paymentProvider);
  const isPaymentMethodReady =
    calcResult.totalAmount === 0 ||
    paymentProvider === 'free' ||
    paymentProvider === 'test_mode' ||
    Boolean(selectedProviderMeta?.configured);

  const paymentMethodVal = isPaymentMethodReady
    ? { valid: true, error: null, showSuccess: true, showError: false }
    : {
        valid: false,
        error: `${paymentProvider.replace('_', ' ').toUpperCase()} requires server API keys. Select TEST MODE or a configured provider.`,
        showSuccess: false,
        showError: true,
      };

  const rulesAcceptanceVal = acceptedRules
    ? { valid: true, error: null, showSuccess: true, showError: false }
    : {
        valid: false,
        error: 'You must accept the event rules and policies before purchasing tickets.',
        showSuccess: false,
        showError: true,
      };

  const isBookingFormValid = Boolean(
    event &&
      !event.isDemo &&
      event.status === 'published' &&
      selectedTier &&
      selectedTierRemaining > 0 &&
      quantityVal.valid &&
      sellerCodeVal.valid &&
      isPaymentMethodReady &&
      acceptedRules
  );

  const handleSubmitReview = async () => {
    if (event.isDemo || !firebaseUser || !profile || !reviewComment.trim() || !reviewCommentVal.valid) return;
    setReviewError('');
    try {
      await submitVerifiedReview({
        eventId: event.id,
        organizerId: event.organizerId,
        authorName: profile.fullName,
        rating: reviewRating,
        comment: reviewComment.trim(),
        verifiedPurchase: true,
      });
      setReviewComment('');
    } catch (err) {
      setReviewError(formatPermissionError(err, 'Unable to submit review.'));
    }
  };

  const activePhotoUrl = galleryImages[activeImageIdx] || event.posterUrl || '';
  const ageHeadline =
    event.minimumAge && event.minimumAge > 0 ? `${event.minimumAge}+` : t(language, 'allAgesWelcome');
  const countryName = countries.find((c) => c.id === event.country)?.name || event.country;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 pb-24 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setActiveView('explore')}
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-[#09142B] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          {t(language, 'backToMarketplace')}
        </button>
      </div>

      {catalogError && (
        <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 font-medium">
          {catalogError}
        </div>
      )}

      {event.isDemo && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1 text-xs text-amber-950">
            <div className="font-bold uppercase tracking-wide font-mono text-amber-800">
              DEMO Sample Preview Listing
            </div>
            <p className="text-amber-900">
              This is a clearly labeled DEMO preview showing the Global Ticket Pro format for {event.category}. Ticket sales and player registrations run exclusively on live organizer-published events.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setActiveView('explore')}
              className="px-3.5 py-2 text-xs font-semibold bg-white border border-amber-300 text-amber-950 rounded-lg hover:bg-amber-100 cursor-pointer whitespace-nowrap"
            >
              Browse Live Events
            </button>
            <button
              type="button"
              onClick={() => setActiveView('organizer')}
              className="px-3.5 py-2 text-xs font-semibold bg-[#09142B] text-white rounded-lg hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              Host Real Event
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Column: Poster & Gallery, Description, Lineup, Highlights, Tiers, Rules, Contact, Reviews */}
        <div className="lg:col-span-7 space-y-6">
          {/* Hero Poster + Gallery Strip */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="aspect-[16/9] bg-[#09142B] relative group">
              {!imgFailed && activePhotoUrl ? (
                <img
                  src={activePhotoUrl}
                  alt={event.title}
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center">
                  <Ticket className="w-12 h-12 text-[#EAB308]" />
                </div>
              )}
              {galleryImages.length > 0 && (
                <button
                  type="button"
                  onClick={() => setLightboxOpen(true)}
                  aria-label="Expand gallery image"
                  className="absolute bottom-3 end-3 inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#09142B]/85 text-white text-xs font-semibold rounded-lg border border-white/15 hover:bg-[#09142B] cursor-pointer"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  {galleryImages.length > 1 ? `${activeImageIdx + 1} / ${galleryImages.length}` : t(language, 'eventGallery')}
                </button>
              )}
            </div>

            {galleryImages.length > 1 && (
              <div className="px-6 pt-4 pb-2 flex items-center gap-2.5 overflow-x-auto border-b border-slate-100 bg-slate-50/70">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 shrink-0 me-1">
                  <Images className="w-3.5 h-3.5 text-[#2563EB]" />
                  {t(language, 'eventGallery')}
                </span>
                {galleryImages.map((imgUrl, idx) => (
                  <button
                    key={`${imgUrl}_${idx}`}
                    type="button"
                    onClick={() => {
                      setActiveImageIdx(idx);
                      setImgFailed(false);
                    }}
                    className={`w-16 h-11 rounded-md overflow-hidden border-2 shrink-0 cursor-pointer transition-all ${
                      activeImageIdx === idx ? 'border-[#2563EB] shadow-sm' : 'border-transparent opacity-75 hover:opacity-100'
                    }`}
                  >
                    <img src={imgUrl} alt={`${event.title} ${idx + 1}`} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}

            <div className="p-6 sm:p-8 space-y-6">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                {event.isDemo && (
                  <>
                    <span className="font-mono font-bold text-amber-700">DEMO</span>
                    <span aria-hidden="true">·</span>
                  </>
                )}
                {(() => {
                  const grpMeta = getCategoryGroupMeta(resolveEffectiveGroup(event));
                  const GrpIcon = grpMeta.icon;
                  return (
                    <span className="inline-flex items-center gap-1 font-semibold text-[#2563EB]">
                      <GrpIcon className="w-3.5 h-3.5" />
                      {grpMeta.label}
                    </span>
                  );
                })()}
                <span aria-hidden="true">·</span>
                <span className="font-medium text-[#09142B]">{event.category}</span>
                <span aria-hidden="true">·</span>
                <span>{event.organizerName}</span>
                {event.licenseCode && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">License {event.licenseCode}</span>
                  </>
                )}
              </div>

              <div className="space-y-2">
                <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#09142B] text-balance">
                  {event.title}
                </h1>
                {event.shortDescription && (
                  <p className="text-sm sm:text-base text-slate-600 font-medium leading-relaxed">
                    {stripMarkdownSymbols(event.shortDescription)}
                  </p>
                )}
              </div>

              {/* Social Share Bar */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#09142B]">
                    <Share2 className="w-3.5 h-3.5 text-[#2563EB]" />
                    {t(language, 'shareEvent')}
                  </span>
                  <span className="text-[11px] font-mono text-slate-500 hidden sm:inline truncate max-w-[260px]">
                    {shareUrl}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {socialShareLinks.map((item) => (
                    <a
                      key={item.name}
                      href={item.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`inline-flex items-center px-3 py-1.5 text-xs font-semibold border rounded-lg transition-colors ${item.className}`}
                    >
                      {item.name}
                    </a>
                  ))}
                  <button
                    type="button"
                    onClick={handleCopyShareLink}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-300 bg-white text-[#09142B] rounded-lg hover:bg-slate-100 cursor-pointer"
                  >
                    {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedLink ? t(language, 'linkCopied') : t(language, 'copyLink')}
                  </button>
                </div>
              </div>

              {/* Structured Event Metadata Grid */}
              <div className="grid sm:grid-cols-2 gap-4 py-4 border-y border-slate-100 text-sm text-slate-700">
                <div className="flex items-start gap-2.5">
                  <Calendar className="w-4 h-4 text-[#2563EB] mt-0.5 shrink-0" />
                  <div>
                    <div className="font-semibold text-[#09142B]">
                      {event.eventDate} · {event.eventTime}
                    </div>
                    {event.doorsOpenTime && (
                      <div className="text-xs text-slate-600 flex items-center gap-1 mt-0.5">
                        <Clock className="w-3 h-3 text-slate-400" />
                        {t(language, 'doorsOpen')}: {event.doorsOpenTime}
                      </div>
                    )}
                    <div className="text-xs text-slate-500 mt-0.5">
                      Sales: {event.saleStartDate} — {event.saleEndDate}
                    </div>
                  </div>
                </div>

                <div className="flex items-start gap-2.5">
                  <MapPin className="w-4 h-4 text-[#2563EB] mt-0.5 shrink-0" />
                  <div>
                    <div className="font-semibold text-[#09142B]">{event.venue}</div>
                    <div className="text-xs text-slate-600">
                      {event.city}, {countryName}
                    </div>
                    <div className="text-xs text-slate-500 font-mono mt-0.5 tabular-nums">
                      {Math.max(0, (event.totalQuantity ?? 0) - (event.soldQuantity ?? 0)).toLocaleString()} {t(language, 'ticketsLeft')}
                    </div>
                  </div>
                </div>

                <div className="flex items-start gap-2.5">
                  <ShieldCheck className="w-4 h-4 text-[#2563EB] mt-0.5 shrink-0" />
                  <div>
                    <div className="font-semibold text-[#09142B]">
                      {t(language, 'ageRestriction')}: {ageHeadline}
                    </div>
                    {event.ageRestrictionNote && (
                      <div className="text-xs text-slate-500 mt-0.5">{event.ageRestrictionNote}</div>
                    )}
                  </div>
                </div>

                <div className="flex items-start gap-2.5">
                  <Ticket className="w-4 h-4 text-[#2563EB] mt-0.5 shrink-0" />
                  <div>
                    <div className="font-semibold text-[#09142B] capitalize">
                      {t(language, 'ruleCatRefund')}: {event.refundPolicy.replace('_', ' ')}
                    </div>
                    <div className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                      Regional Tax: {event.taxRatePct ?? 0}%
                    </div>
                  </div>
                </div>
              </div>

              {/* Full Event Information */}
              <div className="space-y-2.5">
                <h2 className="font-display text-base font-bold text-[#09142B]">{t(language, 'fullEventInfo')}</h2>
                <FormattedDescription text={event.description} />
              </div>

              {/* Tournament Specifications (shown for tournaments) */}
              {isTournamentEvent(event) && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-display text-base font-bold text-[#09142B] inline-flex items-center gap-2">
                      <Trophy className="w-4 h-4 text-[#EAB308]" />
                      {event.tournamentMeta?.tournamentName || 'Tournament Overview & Schedule'}
                    </h2>
                    {event.isDemo ? (
                      <span className="text-xs font-mono font-semibold text-amber-800">
                        DEMO Preview Only
                      </span>
                    ) : event.status === 'published' ? (
                      <button
                        type="button"
                        onClick={() => openTournamentRegistration(event.id)}
                        className="px-3.5 py-1.5 text-xs font-semibold bg-[#2563EB] hover:bg-blue-700 text-white rounded-lg cursor-pointer"
                      >
                        Register Player / Team
                      </button>
                    ) : (
                      <span className="text-xs font-mono font-semibold text-slate-500 uppercase">
                        Registration {event.status}
                      </span>
                    )}
                  </div>
                  <div className="grid sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <span className="text-slate-500 block">Game / Sport</span>
                      <span className="font-semibold text-[#09142B]">
                        {event.tournamentMeta?.gameOrSport || event.category}
                      </span>
                    </div>
                    {event.tournamentMeta?.prizePool && (
                      <div>
                        <span className="text-slate-500 block">Prize Pool</span>
                        <span className="font-mono font-bold text-[#09142B]">{event.tournamentMeta.prizePool}</span>
                      </div>
                    )}
                    {event.tournamentMeta?.registrationDeadline && (
                      <div>
                        <span className="text-slate-500 block">Registration Deadline</span>
                        <span className="font-mono font-semibold text-[#09142B]">
                          {event.tournamentMeta.registrationDeadline}
                        </span>
                      </div>
                    )}
                    {event.tournamentMeta?.entryFeeNote && (
                      <div>
                        <span className="text-slate-500 block">Registration & Entry Fees</span>
                        <span className="font-semibold text-[#09142B]">{event.tournamentMeta.entryFeeNote}</span>
                      </div>
                    )}
                  </div>

                  {/* Live Match Schedule */}
                  <div className="text-xs border-t border-slate-200 pt-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#09142B]">Live Match Schedule</span>
                      {matches.length > 0 && (
                        <span className="font-mono text-[11px] text-slate-500">
                          {matches.length} {matches.length === 1 ? 'fixture' : 'fixtures'}
                        </span>
                      )}
                    </div>
                    {matchesLoading ? (
                      <p className="text-slate-500">Loading match fixtures...</p>
                    ) : matchesError ? (
                      <p className="text-red-700 font-medium">{matchesError}</p>
                    ) : matches.length > 0 ? (
                      <div className="space-y-2">
                        {matches.map((m) => (
                          <div
                            key={m.id}
                            className="bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2"
                          >
                            <div className="space-y-0.5 min-w-0 flex-1">
                              <div className="text-[11px] font-mono text-[#2563EB] font-semibold">
                                {m.roundName} · Match #{m.matchNumber}
                              </div>
                              <div className="font-bold text-[#09142B] text-xs sm:text-sm break-words">
                                {m.teamAName} <span className="text-slate-400 font-normal">vs</span> {m.teamBName}
                              </div>
                              <div className="text-[11px] text-slate-500 font-mono break-words">
                                {m.matchDate} · {m.matchTime} · {m.venue}
                              </div>
                              {m.scoreSummary && (
                                <div className="text-[11px] font-semibold text-emerald-700 break-words">
                                  Result: {m.scoreSummary}
                                </div>
                              )}
                              {m.notes && <div className="text-[11px] text-slate-500 break-words">{m.notes}</div>}
                            </div>
                            <span
                              className={`text-[11px] font-mono font-bold uppercase px-2 py-0.5 rounded border ${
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
                    ) : event.tournamentMeta?.matchSchedule ? (
                      <FormattedDescription text={event.tournamentMeta.matchSchedule} compact />
                    ) : (
                      <p className="text-slate-500">
                        No matches scheduled yet. Live match fixtures will appear here automatically once published by the organizer.
                      </p>
                    )}
                  </div>

                  {event.tournamentMeta?.matchSchedule && matches.length > 0 && (
                    <div className="text-xs border-t border-slate-200 pt-3">
                      <span className="font-semibold text-[#09142B] block mb-1.5">Schedule Notes</span>
                      <FormattedDescription text={event.tournamentMeta.matchSchedule} compact />
                    </div>
                  )}

                  {event.tournamentMeta?.tournamentRulesSummary && (
                    <div className="text-xs border-t border-slate-200 pt-3">
                      <span className="font-semibold text-[#09142B] block mb-1.5">Tournament Format & Rules</span>
                      <FormattedDescription text={event.tournamentMeta.tournamentRulesSummary} compact />
                    </div>
                  )}
                </div>
              )}

              {/* Festival Program (shown for festivals) */}
              {isFestivalEvent(event) && (event.festivalMeta || (event.participatingTeams && event.participatingTeams.length > 0)) && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-display text-base font-bold text-[#09142B] inline-flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-[#2563EB]" />
                      {event.festivalMeta?.festivalName || 'Festival Program & Performers'}
                    </h2>
                    {event.festivalMeta?.festivalType && (
                      <span className="text-xs font-semibold text-[#2563EB]">{event.festivalMeta.festivalType}</span>
                    )}
                  </div>
                  {event.festivalMeta?.performers && event.festivalMeta.performers.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-xs font-semibold text-[#09142B]">Featured Performers & Headliners</div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {event.festivalMeta.performers.map((perf, idx) => (
                          <div
                            key={`${perf}_${idx}`}
                            className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-[#09142B]"
                          >
                            {perf}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {event.festivalMeta?.scheduleSummary && (
                    <div className="text-xs border-t border-slate-200 pt-3">
                      <span className="font-semibold text-[#09142B] block mb-1.5">Festival Set Times & Stage Schedule</span>
                      <FormattedDescription text={event.festivalMeta.scheduleSummary} compact />
                    </div>
                  )}
                </div>
              )}

              {/* Participating Teams, Players & Lineup */}
              {event.participatingTeams && event.participatingTeams.length > 0 && (
                <div className="space-y-3 pt-2 border-t border-slate-100">
                  <h2 className="font-display text-base font-bold text-[#09142B] flex items-center gap-2">
                    <Users className="w-4 h-4 text-[#2563EB]" />
                    {t(language, 'participatingTeams')}
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {event.participatingTeams.map((team, idx) => (
                      <div
                        key={`${team}_${idx}`}
                        className="px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-[#09142B] flex items-center gap-2"
                      >
                        <span className="font-mono text-[#2563EB] text-[11px]">{String(idx + 1).padStart(2, '0')}</span>
                        <span className="truncate">{team}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Event Highlights & Special Attractions */}
              {event.highlights && event.highlights.length > 0 && (
                <div className="space-y-3 pt-2 border-t border-slate-100">
                  <h2 className="font-display text-base font-bold text-[#09142B] flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#EAB308]" />
                    {t(language, 'highlightsAttractions')}
                  </h2>
                  <ul className="space-y-2">
                    {event.highlights.map((hl, idx) => (
                      <li key={`${hl}_${idx}`} className="flex items-start gap-2.5 text-sm text-slate-700">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        <span>{hl}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Ticket Tiers & Pricing Overview */}
              {eventTiers.length > 0 && (
                <div className="space-y-3 pt-2 border-t border-slate-100">
                  <h2 className="font-display text-base font-bold text-[#09142B]">{t(language, 'ticketPricingInfo')}</h2>
                  <div className="overflow-x-auto border border-slate-200 rounded-lg">
                    <table className="w-full text-xs text-start">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-2.5 px-3 font-semibold text-start">Tier</th>
                          <th className="py-2.5 px-3 font-semibold text-start">Included Access</th>
                          <th className="py-2.5 px-3 font-semibold text-end">Available</th>
                          <th className="py-2.5 px-3 font-semibold text-end">Price</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {eventTiers.map((tier) => {
                          const left = Math.max(0, tier.quantity - tier.sold);
                          return (
                            <tr
                              key={tier.id}
                              onClick={() => left > 0 && setSelectedTierId(tier.id)}
                              className={`cursor-pointer hover:bg-slate-50 ${
                                selectedTier?.id === tier.id ? 'bg-blue-50/50' : ''
                              }`}
                            >
                              <td className="py-2.5 px-3 font-semibold text-[#09142B]">{tier.name}</td>
                              <td className="py-2.5 px-3 text-slate-600">{tier.perks || 'Standard event admission'}</td>
                              <td className="py-2.5 px-3 text-end font-mono tabular-nums">{left.toLocaleString()}</td>
                              <td className="py-2.5 px-3 text-end font-mono tabular-nums font-bold text-[#09142B]">
                                {tier.price === 0
                                  ? t(language, 'freeEntry')
                                  : formatCurrencyValue(tier.price, selectedCurrency, currencies)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Organizer Contact Information */}
              {(event.contactEmail || event.contactPhone || event.contactWebsite) && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2.5">
                  <div className="text-xs font-bold text-[#09142B]">{t(language, 'organizerContact')}</div>
                  <div className="text-xs text-slate-600 font-medium">{event.organizerName}</div>
                  <div className="flex flex-wrap gap-4 text-xs">
                    {event.contactEmail && (
                      <a
                        href={`mailto:${event.contactEmail}`}
                        className="inline-flex items-center gap-1.5 text-[#2563EB] hover:underline"
                      >
                        <Mail className="w-3.5 h-3.5" />
                        {event.contactEmail}
                      </a>
                    )}
                    {event.contactPhone && (
                      <a
                        href={`tel:${event.contactPhone}`}
                        className="inline-flex items-center gap-1.5 text-[#09142B] hover:text-[#2563EB]"
                      >
                        <Phone className="w-3.5 h-3.5 text-[#2563EB]" />
                        <span className="font-mono">{event.contactPhone}</span>
                      </a>
                    )}
                    {event.contactWebsite && (
                      <a
                        href={event.contactWebsite}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-[#2563EB] hover:underline"
                      >
                        <Globe className="w-3.5 h-3.5" />
                        {event.contactWebsite.replace(/^https?:\/\//, '')}
                      </a>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Complete Event Rules & Policies Section */}
          <EventRulesSection
            rules={effectiveRules}
            minimumAge={event.minimumAge}
            ageRestrictionNote={event.ageRestrictionNote}
          />

          {/* Verified Reviews Section */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-lg font-bold text-[#09142B]">Verified Reviews & Ratings</h2>
                <p className="text-xs text-slate-500">Feedback from verified ticket holders</p>
              </div>
              <div className="flex items-center gap-1.5 text-sm font-bold text-[#09142B] font-mono tabular-nums">
                <Star className="w-4 h-4 text-[#EAB308] fill-[#EAB308]" />
                {(event.ratingAvg ?? 4.8).toFixed(1)} ({reviews.length + (event.reviewCount ?? 0)})
              </div>
            </div>

            {firebaseUser && !event.isDemo && (
              <div className="space-y-3 pb-4 border-b border-slate-100">
                <div className="flex items-center gap-3">
                  <label className="text-xs font-medium text-slate-600">Rating:</label>
                  <select
                    value={reviewRating}
                    onChange={(e) => setReviewRating(Number(e.target.value))}
                    className="px-2.5 py-1 text-xs border border-slate-200 rounded-md"
                  >
                    {[5, 4, 3, 2, 1].map((r) => (
                      <option key={r} value={r}>{r} Stars</option>
                    ))}
                  </select>
                </div>
                <div className="flex gap-2 items-start">
                  <div className="flex-1">
                    <div className="relative">
                      <input
                        type="text"
                        value={reviewComment}
                        onChange={(e) => setReviewComment(e.target.value)}
                        placeholder="Share your venue and match experience..."
                        className={getValidatedInputClass(reviewCommentVal)}
                      />
                      <FieldStatusIcon validation={reviewCommentVal} />
                    </div>
                    <FieldErrorText validation={reviewCommentVal} />
                  </div>
                  <button
                    type="button"
                    disabled={!reviewComment.trim() || !reviewCommentVal.valid}
                    onClick={handleSubmitReview}
                    className="px-4 py-2 text-xs font-semibold bg-[#09142B] text-white rounded-lg hover:bg-slate-800 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
                  >
                    Post Review
                  </button>
                </div>
                {reviewError && <p className="text-xs text-red-700 font-medium">{reviewError}</p>}
              </div>
            )}

            <div className="space-y-4">
              {reviews.length === 0 ? (
                <p className="text-sm text-slate-500">No written reviews submitted for this event yet.</p>
              ) : (
                reviews.map((rev) => (
                  <div key={rev.id} className="pb-4 border-b border-slate-100 last:border-0 last:pb-0 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[#09142B]">{rev.authorName}</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-emerald-700 font-medium">Verified Purchase</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{rev.rating}/5</span>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          setReviewError('');
                          try {
                            await reportReview(rev.id);
                          } catch (err) {
                            setReviewError(formatPermissionError(err, 'Unable to report review.'));
                          }
                        }}
                        className="text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        {rev.reported ? 'Reported' : 'Report'}
                      </button>
                    </div>
                    <p className="text-sm text-slate-600">{rev.comment}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Contiguous Purchase & Checkout Module */}
        <aside className="lg:col-span-5 lg:sticky lg:top-24 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <h2 className="font-display text-lg font-bold text-[#09142B]">
              {event.isDemo ? 'Sample Ticket Tiers (DEMO)' : 'Select Tickets'}
            </h2>
            <span className="text-xs font-mono text-slate-500">Currency: {selectedCurrency}</span>
          </div>

          {event.isDemo ? (
            <div className="space-y-4">
              <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 space-y-1">
                <div className="font-bold">DEMO Preview Only</div>
                <p>
                  These sample ticket tiers demonstrate converted pricing in {selectedCurrency}. Checkout, QR generation, and gate passes are enabled for live organizer-published events.
                </p>
              </div>
              <div className="space-y-2.5">
                {eventTiers.map((tier) => (
                  <div
                    key={tier.id}
                    className="w-full text-start p-3.5 rounded-lg border border-slate-200 bg-slate-50/70"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-sm text-[#09142B]">{tier.name}</span>
                      <span className="font-mono tabular-nums text-sm font-bold text-[#09142B]">
                        {tier.price === 0
                          ? t(language, 'freeEntry')
                          : formatCurrencyValue(tier.price, selectedCurrency, currencies)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs text-slate-500 mt-1">
                      <span className="truncate max-w-[210px]">{tier.perks || 'Standard event entry'}</span>
                      <span className="font-mono tabular-nums">{tier.quantity.toLocaleString()} sample cap</span>
                    </div>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setActiveView('explore')}
                  className="py-2.5 px-3 text-xs font-semibold border border-slate-200 text-[#09142B] rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Browse Live Events
                </button>
                <button
                  type="button"
                  onClick={() => setActiveView('organizer')}
                  className="py-2.5 px-3 text-xs font-semibold bg-[#2563EB] text-white rounded-lg hover:bg-blue-700 cursor-pointer"
                >
                  Host Real Event
                </button>
              </div>
            </div>
          ) : issuedTickets.length > 0 ? (
            <div className="space-y-4 bg-emerald-50 border border-emerald-200 rounded-xl p-5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-emerald-800 font-bold text-sm">
                  <CheckCircle2 className="w-5 h-5" />
                  {issuedTickets.length} Verified Ticket(s) Issued
                </div>
                {paymentProvider === 'test_mode' && (
                  <span className="text-[11px] font-mono font-bold uppercase px-2 py-0.5 bg-amber-100 text-amber-900 rounded">
                    TEST MODE
                  </span>
                )}
              </div>
              <p className="text-xs text-emerald-700">
                Your HMAC-signed QR passes are stored in My Tickets and ready for gate entry.
              </p>
              <div className="space-y-2.5">
                {issuedTickets.map((tkt) => (
                  <div key={tkt.id} className="flex items-center justify-between gap-3 bg-white p-3 rounded-lg border border-emerald-200 text-xs">
                    <div className="flex items-center gap-3 min-w-0">
                      <IssuedQrThumbnail payload={tkt.qrPayload} />
                      <div className="min-w-0">
                        <div className="font-mono font-semibold text-[#09142B] truncate">{tkt.ticketNumber}</div>
                        <div className="text-[11px] text-slate-500">{tkt.ticketTypeName} · {tkt.entryStatus.toUpperCase()}</div>
                      </div>
                    </div>
                    <div className="flex flex-col gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => downloadTicketPdf(tkt, effectiveRules, language)}
                        className="px-3 py-1.5 bg-[#09142B] text-white rounded-md font-medium hover:bg-slate-800 cursor-pointer"
                      >
                        Download PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => openScannerWithPayload(tkt.qrPayload)}
                        className="inline-flex items-center justify-center gap-1 px-3 py-1 border border-slate-200 text-[#09142B] rounded-md font-medium hover:bg-slate-50 cursor-pointer"
                      >
                        <QrCode className="w-3 h-3" />
                        Test Scan
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setActiveView('my_tickets')}
                className="w-full py-2.5 text-xs font-semibold bg-[#2563EB] text-white rounded-lg hover:bg-blue-700 cursor-pointer"
              >
                View QR Passes in My Tickets
              </button>
            </div>
          ) : (
            <>
              {/* Ticket Tier List */}
              <div className="space-y-2.5">
                {eventTiers.map((tier) => {
                  const left = Math.max(0, tier.quantity - tier.sold);
                  const active = selectedTier?.id === tier.id;
                  return (
                    <button
                      key={tier.id}
                      type="button"
                      disabled={left === 0}
                      onClick={() => setSelectedTierId(tier.id)}
                      className={`w-full text-start p-3.5 rounded-lg border transition-colors cursor-pointer ${
                        active
                          ? 'border-[#2563EB] bg-blue-50/50'
                          : 'border-slate-200 hover:border-slate-300 bg-white'
                      } ${left === 0 ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-sm text-[#09142B]">{tier.name}</span>
                        <span className="font-mono tabular-nums text-sm font-bold text-[#09142B]">
                          {tier.price === 0
                            ? t(language, 'freeEntry')
                            : formatCurrencyValue(tier.price, selectedCurrency, currencies)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-xs text-slate-500 mt-1">
                        <span className="truncate max-w-[210px]">{tier.perks || 'Standard event entry'}</span>
                        <span className="font-mono tabular-nums">{left} left</span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Quantity & Seller Code */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Quantity <RequiredMark />
                  </label>
                  <select
                    value={quantity}
                    disabled={selectedTierRemaining === 0}
                    onChange={(e) => setQuantity(Math.max(1, Math.min(selectedTierRemaining || 1, Number(e.target.value))))}
                    className={`w-full px-3 py-2 text-sm font-mono bg-slate-50 border rounded-lg focus:outline-none disabled:opacity-50 ${
                      quantityVal.showError ? 'border-red-500' : 'border-emerald-500'
                    }`}
                  >
                    {[1, 2, 3, 4, 5, 6, 8, 10].map((q) => (
                      <option key={q} value={q} disabled={selectedTierRemaining > 0 && q > selectedTierRemaining}>
                        {q}
                      </option>
                    ))}
                  </select>
                  <FieldErrorText validation={quantityVal} />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Seller Code (Optional)</label>
                  <div className="relative">
                    <input
                      type="text"
                      value={sellerCodeInput}
                      onChange={(e) => setSellerCodeInput(e.target.value.toUpperCase())}
                      placeholder="SLR-XXXXX"
                      className={getValidatedInputClass(
                        sellerCodeVal,
                        'w-full px-3 py-2 text-sm font-mono bg-slate-50 border rounded-lg focus:outline-none transition-colors'
                      )}
                    />
                    <FieldStatusIcon validation={sellerCodeVal} />
                  </div>
                  <FieldErrorText validation={sellerCodeVal} />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Discount Coupon (Try GLOBAL100 on Dubai Cricket)</label>
                <div className="flex gap-2 items-start">
                  <div className="flex-1">
                    <div className="relative">
                      <input
                        type="text"
                        value={couponInput}
                        onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                        placeholder="Enter promo code"
                        className={getValidatedInputClass(
                          couponCodeVal,
                          'w-full px-3 py-2 text-sm font-mono bg-slate-50 border rounded-lg focus:outline-none transition-colors'
                        )}
                      />
                      <FieldStatusIcon validation={couponCodeVal} />
                    </div>
                    <FieldErrorText validation={couponCodeVal} />
                  </div>
                  <button
                    type="button"
                    disabled={!couponInput.trim() || !couponCodeVal.valid}
                    onClick={handleApplyCoupon}
                    className="px-4 py-2 text-xs font-semibold bg-slate-100 hover:bg-slate-200 disabled:opacity-50 disabled:cursor-not-allowed text-[#09142B] rounded-lg cursor-pointer"
                  >
                    Apply
                  </button>
                </div>
                {couponMessage && <p className="text-xs text-[#2563EB] mt-1">{couponMessage}</p>}
              </div>

              {/* Breakdown */}
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-2 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal ({quantity}x)</span>
                  <span className="font-mono tabular-nums">{formatCurrencyValue(calcResult.subtotal, selectedCurrency, currencies)}</span>
                </div>
                {calcResult.discountAmount > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Coupon Discount</span>
                    <span className="font-mono tabular-nums">-{formatCurrencyValue(calcResult.discountAmount, selectedCurrency, currencies)}</span>
                  </div>
                )}
                <div className="flex justify-between text-slate-600">
                  <span>Regional Tax</span>
                  <span className="font-mono tabular-nums">{formatCurrencyValue(calcResult.taxAmount, selectedCurrency, currencies)}</span>
                </div>
                <div className="flex justify-between font-bold text-sm text-[#09142B] pt-2 border-t border-slate-200">
                  <span>Total Payable</span>
                  <span className="font-mono tabular-nums">
                    {calcResult.totalAmount === 0
                      ? 'Free ($0.00)'
                      : formatCurrencyValue(calcResult.totalAmount, selectedCurrency, currencies)}
                  </span>
                </div>
              </div>

              {/* Country-Allowed Payment Providers + Development TEST MODE */}
              {calcResult.totalAmount > 0 && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs text-slate-600">
                    <span className="font-medium">
                      Payment Method ({event.country}) <RequiredMark />
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      {paymentMethodVal.showSuccess ? (
                        <span className="text-emerald-600 font-bold text-xs">✓ Ready</span>
                      ) : (
                        <span className="text-red-600 font-bold text-xs">❌ Key Required</span>
                      )}
                      <span className="inline-flex items-center gap-1 text-slate-400">
                        <Lock className="w-3 h-3" /> Encrypted Checkout
                      </span>
                    </span>
                  </div>

                  {/* Clearly Marked TEST MODE Option */}
                  <button
                    type="button"
                    onClick={() => setPaymentProvider('test_mode')}
                    className={`w-full p-3 rounded-lg border text-start transition-colors cursor-pointer ${
                      paymentProvider === 'test_mode'
                        ? 'border-emerald-500 bg-amber-50 text-[#09142B]'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-amber-300'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span className="inline-flex items-center gap-1.5 text-amber-900">
                        <FlaskConical className="w-3.5 h-3.5 text-amber-600" />
                        TEST MODE — Simulated Payment
                      </span>
                      <span className="font-mono text-[11px] text-amber-800">No API Keys Needed</span>
                    </div>
                    <div className="text-[11px] text-amber-800 mt-0.5">
                      Issues real signed QR tickets and updates sales reports without charging a card.
                    </div>
                  </button>

                  <div className="grid grid-cols-2 gap-2">
                    {countryProviders.map((prov) => (
                      <button
                        key={prov.id}
                        type="button"
                        onClick={() => setPaymentProvider(prov.id)}
                        className={`p-2.5 text-xs font-semibold rounded-lg border text-start transition-colors cursor-pointer ${
                          paymentProvider === prov.id
                            ? prov.configured
                              ? 'border-emerald-500 bg-blue-50 text-[#09142B]'
                              : 'border-red-500 bg-red-50/40 text-[#09142B]'
                            : 'border-slate-200 text-slate-700 hover:border-slate-300'
                        }`}
                      >
                        <div className="capitalize">{prov.id.replace('_', ' ')}</div>
                        <div className="text-[11px] font-normal text-slate-500">
                          {prov.configured ? 'Live Gateway Ready' : 'Requires Server Key'}
                        </div>
                      </button>
                    ))}
                  </div>
                  <FieldErrorText validation={paymentMethodVal} />
                </div>
              )}

              {/* Mandatory Event Rules Acceptance */}
              <div
                className={`p-3.5 border rounded-lg space-y-2 text-xs transition-colors ${
                  rulesAcceptanceVal.showError
                    ? 'bg-red-50/25 border-red-500'
                    : 'bg-emerald-50/30 border-emerald-500'
                }`}
              >
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span className="font-semibold text-[#09142B]">
                    {t(language, 'eventRulesPolicies')} <RequiredMark />
                  </span>
                  <span className="inline-flex items-center gap-2">
                    <span>
                      {ageHeadline} · {event.refundPolicy.replace('_', ' ')}
                    </span>
                    {acceptedRules ? (
                      <span className="text-emerald-600 font-extrabold text-sm">✓</span>
                    ) : (
                      <span className="text-red-600 font-bold">❌</span>
                    )}
                  </span>
                </div>
                <label className="flex items-start gap-2.5 cursor-pointer select-none text-slate-700 leading-relaxed">
                  <input
                    type="checkbox"
                    checked={acceptedRules}
                    onChange={(e) => {
                      setAcceptedRules(e.target.checked);
                      if (e.target.checked) setCheckoutError('');
                    }}
                    className="mt-0.5 w-4 h-4 accent-[#2563EB] shrink-0"
                  />
                  <span>{t(language, 'acceptRulesCheckbox')}</span>
                </label>
                <FieldErrorText validation={rulesAcceptanceVal} />
              </div>

              {checkoutError && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg flex items-start gap-2 text-xs text-amber-900">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                  <span>{checkoutError}</span>
                </div>
              )}

              <button
                type="button"
                disabled={submitting || (Boolean(firebaseUser) && !isBookingFormValid)}
                onClick={handleCheckout}
                className="w-full py-3 px-4 bg-[#2563EB] hover:bg-blue-700 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
              >
                {!firebaseUser
                  ? 'Sign In to Book Ticket'
                  : selectedTierRemaining === 0
                    ? 'Sold Out'
                    : submitting
                      ? 'Processing...'
                      : calcResult.totalAmount === 0
                        ? 'Confirm Free Ticket & Generate QR'
                        : paymentProvider === 'test_mode'
                          ? 'Complete Booking (TEST MODE)'
                          : `Continue with ${paymentProvider.replace('_', ' ')}`}
              </button>
            </>
          )}
        </aside>
      </div>

      {/* Interactive Gallery Lightbox */}
      {lightboxOpen && galleryImages.length > 0 && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4">
          <div className="relative max-w-4xl w-full bg-[#09142B] border border-white/15 rounded-xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-white/10 text-white text-xs">
              <span className="font-semibold truncate">{event.title}</span>
              <button
                type="button"
                onClick={() => setLightboxOpen(false)}
                className="p-1 rounded hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="aspect-[16/9] bg-black relative flex items-center justify-center">
              <img
                src={galleryImages[activeImageIdx]}
                alt={`${event.title} gallery ${activeImageIdx + 1}`}
                className="w-full h-full object-contain"
              />
              {galleryImages.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => setActiveImageIdx((i) => (i - 1 + galleryImages.length) % galleryImages.length)}
                    className="absolute start-3 p-2 bg-[#09142B]/80 text-white rounded-full hover:bg-[#09142B] cursor-pointer"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveImageIdx((i) => (i + 1) % galleryImages.length)}
                    className="absolute end-3 p-2 bg-[#09142B]/80 text-white rounded-full hover:bg-[#09142B] cursor-pointer"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
