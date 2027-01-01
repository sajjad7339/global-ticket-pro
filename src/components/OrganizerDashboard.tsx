import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Edit3,
  ExternalLink,
  Layers,
  PlusCircle,
  QrCode,
  ShieldCheck,
  Tag,
  Ticket,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { EVENT_CATEGORIES, EVENT_GALLERY_PRESETS } from '../data/catalog';
import { formatCurrencyValue, getRuleCategoryLabel, t } from '../i18n/translations';
import { formatPermissionError, signInWithGooglePopup } from '../lib/firebase';
import {
  applyDefaultRulesTemplate,
  approveOrRejectRefundWithBookingSync,
  createEventCoupon,
  createEventRule,
  createEventWithTiers,
  createTicketTypeInventory,
  deleteEventRule,
  deleteTicketTypeInventory,
  fetchOrganizerDashboardData,
  fetchOrganizerPlayers,
  fetchRulesForEvent,
  fetchTicketTypesForEvent,
  fetchUserDashboardData,
  inspectCurrentAccountDiagnostics,
  inviteSellerAccount,
  LEGACY_FSD_EVENT_ID,
  reconcileOrganizerWallet,
  submitPayoutRequest,
  subscribeAllTournamentMatches,
  subscribeAllTournamentTeams,
  subscribeOrganizerTournamentMatches,
  subscribeOrganizerTournamentTeams,
  toggleCouponActive,
  updateEventDetails,
  updateEventRule,
  updateEventStatus,
  updatePlayerRegistrationStatus,
  updateTicketTypeInventory,
  upgradeLegacyFsdEventIfNeeded,
  type AccountDiagnostics,
} from '../services/firestoreService';
import type {
  BookingRecord,
  CategoryGroup,
  CouponRecord,
  EventFormat,
  EventItem,
  EventRule,
  EventRuleCategory,
  PayoutRecord,
  PlayerRegistration,
  RefundRecord,
  SellerProfile,
  TicketTierName,
  TicketType,
  TournamentMatch,
  TournamentTeamRegistration,
  WalletRecord,
} from '../types/models';
import {
  CATEGORY_GROUP_META,
  getDefaultPosterForCategory,
  getSuggestedFormatForCategory,
} from '../utils/categoryMeta';
import { EventRulesSection } from './EventRulesSection';
import { SalesReportPanel } from './SalesReportPanel';
import { TournamentOpsPanel } from './TournamentOpsPanel';
import {
  validateCouponCodeInput,
  validateEmail,
  validateNumberRange,
  validateOptionalText,
  validateOptionalUid,
  validatePhone,
  validatePriceValue,
  validateQuantityValue,
  validateRequiredDate,
  validateRequiredText,
  validateSaleEndDate,
  validateWebsiteUrl,
} from '../utils/formValidation';
import { stripMarkdownSymbols } from './FormattedDescription';
import {
  FieldErrorText,
  FieldStatusIcon,
  getValidatedInputClass,
  RequiredMark,
} from './ValidationIndicator';

const TIER_NAMES: TicketTierName[] = [
  'General Admission',
  'VIP',
  'Premium',
  'Backstage',
  'Player Entry',
  'Team Registration',
  'Free Entry',
];

const RULE_CATEGORIES: EventRuleCategory[] = [
  'refund_cancellation',
  'ticket_transfer',
  'age_restriction',
  'entry_qr',
  'prohibited_safety',
];

function parseCommaList(raw: string, maxItems: number): string[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, maxItems);
}

function extractReadableError(err: unknown): string {
  return formatPermissionError(err, 'An unexpected error occurred.');
}

export function OrganizerDashboard() {
  const {
    firebaseUser,
    profile,
    isAdmin,
    events: catalogEvents,
    ticketTypes: globalTicketTypes,
    eventRules: globalEventRules,
    countries,
    selectedCurrency,
    currencies,
    commissionConfig,
    language,
    setActiveView,
    openEventDetail,
    triggerRefresh,
  } = useApp();

  const [tab, setTab] = useState<
    'events' | 'create' | 'inventory' | 'rules' | 'reports' | 'players' | 'sellers' | 'coupons' | 'refunds' | 'wallet'
  >('events');
  const [events, setEvents] = useState<EventItem[]>([]);
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [sellers, setSellers] = useState<SellerProfile[]>([]);
  const [refunds, setRefunds] = useState<RefundRecord[]>([]);
  const [coupons, setCoupons] = useState<CouponRecord[]>([]);
  const [players, setPlayers] = useState<PlayerRegistration[]>([]);
  const [tournamentTeams, setTournamentTeams] = useState<TournamentTeamRegistration[]>([]);
  const [tournamentMatches, setTournamentMatches] = useState<TournamentMatch[]>([]);
  const [wallets, setWallets] = useState<WalletRecord[]>([]);
  const [payouts, setPayouts] = useState<PayoutRecord[]>([]);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [lastPublishedEventId, setLastPublishedEventId] = useState<string | null>(null);
  const [publishingEvent, setPublishingEvent] = useState(false);
  const [updatingEventId, setUpdatingEventId] = useState<string | null>(null);
  const [accountDiag, setAccountDiag] = useState<AccountDiagnostics | null>(null);

  // Manageable events: organizer's own events, or all platform events when Super Admin
  const manageableEvents = useMemo(() => {
    const byId = new Map<string, EventItem>();
    for (const e of events) byId.set(e.id, e);
    if (isAdmin) {
      for (const e of catalogEvents) {
        if (!byId.has(e.id)) byId.set(e.id, e);
      }
    }
    return Array.from(byId.values()).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }, [events, catalogEvents, isAdmin]);

  // Edit Event Modal state (all Event Description fields)
  const [editingEvent, setEditingEvent] = useState<EventItem | null>(null);
  const [upgradingFsd, setUpgradingFsd] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editOrganizerName, setEditOrganizerName] = useState('');
  const [editShortDesc, setEditShortDesc] = useState('');
  const [editCategoryGroup, setEditCategoryGroup] = useState<CategoryGroup>('SPORTS');
  const [editCategory, setEditCategory] = useState('Cricket');
  const [editEventFormat, setEditEventFormat] = useState<EventFormat>('standard');
  const [editTournamentName, setEditTournamentName] = useState('');
  const [editTournamentGame, setEditTournamentGame] = useState('');
  const [editTournamentRegDeadline, setEditTournamentRegDeadline] = useState('');
  const [editTournamentMatchSchedule, setEditTournamentMatchSchedule] = useState('');
  const [editTournamentRulesSummary, setEditTournamentRulesSummary] = useState('');
  const [editTournamentPrizePool, setEditTournamentPrizePool] = useState('');
  const [editTournamentEntryFeeNote, setEditTournamentEntryFeeNote] = useState('');
  const [editFestivalName, setEditFestivalName] = useState('');
  const [editFestivalType, setEditFestivalType] = useState('');
  const [editFestivalPerformers, setEditFestivalPerformers] = useState('');
  const [editFestivalSchedule, setEditFestivalSchedule] = useState('');
  const [editPosterUrl, setEditPosterUrl] = useState('');
  const [editGalleryUrls, setEditGalleryUrls] = useState<string[]>([]);
  const [editCountry, setEditCountry] = useState('');
  const [editCity, setEditCity] = useState('');
  const [editVenue, setEditVenue] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editTime, setEditTime] = useState('');
  const [editDoorsOpen, setEditDoorsOpen] = useState('');
  const [editTeamsInput, setEditTeamsInput] = useState('');
  const [editHighlightsInput, setEditHighlightsInput] = useState('');
  const [editMinAge, setEditMinAge] = useState<number>(0);
  const [editAgeNote, setEditAgeNote] = useState('');
  const [editContactEmail, setEditContactEmail] = useState('');
  const [editContactPhone, setEditContactPhone] = useState('');
  const [editContactWebsite, setEditContactWebsite] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editPolicy, setEditPolicy] = useState<EventItem['refundPolicy']>('flexible');

  // Create Event state (rich Event Description + Format + Initial Rules)
  const [title, setTitle] = useState('');
  const [shortDescription, setShortDescription] = useState('');
  const [categoryGroup, setCategoryGroup] = useState<CategoryGroup>('SPORTS');
  const [category, setCategory] = useState('Cricket');
  const [eventFormat, setEventFormat] = useState<EventFormat>('tournament');
  const [tournamentName, setTournamentName] = useState('');
  const [tournamentGameOrSport, setTournamentGameOrSport] = useState('Cricket');
  const [tournamentRegDeadline, setTournamentRegDeadline] = useState('');
  const [tournamentMatchSchedule, setTournamentMatchSchedule] = useState('');
  const [tournamentRulesSummary, setTournamentRulesSummary] = useState('');
  const [tournamentPrizePool, setTournamentPrizePool] = useState('');
  const [tournamentEntryFeeNote, setTournamentEntryFeeNote] = useState('');
  const [festivalName, setFestivalName] = useState('');
  const [festivalType, setFestivalType] = useState('');
  const [festivalPerformersInput, setFestivalPerformersInput] = useState('');
  const [festivalScheduleSummary, setFestivalScheduleSummary] = useState('');
  const [description, setDescription] = useState('');
  const [country, setCountry] = useState('');
  const [city, setCity] = useState('');
  const countryTouchedRef = useRef(false);
  const cityTouchedRef = useRef(false);
  const [venue, setVenue] = useState('');
  const [eventDate, setEventDate] = useState('2027-02-15');
  const [eventTime, setEventTime] = useState('19:00');
  const [doorsOpenTime, setDoorsOpenTime] = useState('17:30');
  const [saleStartDate, setSaleStartDate] = useState('2026-11-29');
  const [saleEndDate, setSaleEndDate] = useState('2027-02-15');
  const [refundPolicy, setRefundPolicy] = useState<EventItem['refundPolicy']>('flexible');
  const [posterUrl, setPosterUrl] = useState('/src/assets/images/poster_cricket_clash_1795959371627.jpg');
  const [selectedGalleryUrls, setSelectedGalleryUrls] = useState<string[]>([
    '/src/assets/images/poster_cricket_clash_1795959371627.jpg',
    '/src/assets/images/hero_stadium_night_1795959371862.jpg',
  ]);
  const [teamsInput, setTeamsInput] = useState('');
  const [highlightsInput, setHighlightsInput] = useState('');
  const [minimumAge, setMinimumAge] = useState<number>(0);
  const [ageRestrictionNote, setAgeRestrictionNote] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactWebsite, setContactWebsite] = useState('');
  const [transferAllowedInit, setTransferAllowedInit] = useState(true);
  const [prohibitedItemsInit, setProhibitedItemsInit] = useState(
    'Glass bottles, Pyrotechnics & flares, Weapons, Drones, Laser pointers'
  );
  const [tiers, setTiers] = useState<{ name: TicketTierName; price: number; quantity: number; perks: string }[]>([
    { name: 'General Admission', price: 25, quantity: 500, perks: 'Standard Seated Entry' },
    { name: 'Free Entry', price: 0, quantity: 100, perks: 'Community Guest Pass' },
  ]);

  // Event Rules Manager state
  const [selectedRuleEventId, setSelectedRuleEventId] = useState('');
  const [eventRulesList, setEventRulesList] = useState<EventRule[]>([]);
  const [newRuleCat, setNewRuleCat] = useState<EventRuleCategory>('entry_qr');
  const [newRuleTitle, setNewRuleTitle] = useState('');
  const [newRuleDesc, setNewRuleDesc] = useState('');
  const [newRuleMinAge, setNewRuleMinAge] = useState<number>(16);
  const [newRuleTransferAllowed, setNewRuleTransferAllowed] = useState<boolean>(true);
  const [newRuleProhibited, setNewRuleProhibited] = useState('');
  const [newRuleMandatory, setNewRuleMandatory] = useState<boolean>(true);
  const [newRuleSort, setNewRuleSort] = useState<number>(6);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [editRuleCat, setEditRuleCat] = useState<EventRuleCategory>('entry_qr');
  const [editRuleTitle, setEditRuleTitle] = useState('');
  const [editRuleDesc, setEditRuleDesc] = useState('');
  const [editRuleMinAge, setEditRuleMinAge] = useState<number>(0);
  const [editRuleTransfer, setEditRuleTransfer] = useState<boolean>(true);
  const [editRuleProhibited, setEditRuleProhibited] = useState('');
  const [editRuleMandatory, setEditRuleMandatory] = useState<boolean>(true);

  // Inventory Manager state
  const [selectedInventoryEventId, setSelectedInventoryEventId] = useState('');
  const [inventoryTiers, setInventoryTiers] = useState<TicketType[]>([]);
  const [inventoryLoading, setInventoryLoading] = useState(false);
  const [inventorySaving, setInventorySaving] = useState(false);
  const [newTierName, setNewTierName] = useState<TicketTierName>('General Admission');
  const [newTierPrice, setNewTierPrice] = useState<number>(35);
  const [newTierQty, setNewTierQty] = useState<number>(100);
  const [newTierPerks, setNewTierPerks] = useState<string>('Standard Gate Entry');
  const [editingTierId, setEditingTierId] = useState<string | null>(null);
  const [editTierName, setEditTierName] = useState<TicketTierName>('General Admission');
  const [editTierPrice, setEditTierPrice] = useState<number>(0);
  const [editTierQty, setEditTierQty] = useState<number>(1);
  const [editTierPerks, setEditTierPerks] = useState<string>('');

  // Seller & Coupon state
  const [sellerName, setSellerName] = useState('');
  const [sellerUserId, setSellerUserId] = useState('');
  const [sellerCommission, setSellerCommission] = useState(5);
  const [couponEventId, setCouponEventId] = useState('');
  const [couponCode, setCouponCode] = useState('');
  const [couponDiscount, setCouponDiscount] = useState(20);
  const [couponMaxUses, setCouponMaxUses] = useState(100);

  // Payout state
  const [payoutAmount, setPayoutAmount] = useState(50);
  const [payoutDest, setPayoutDest] = useState('IBAN-****4821');
  const [payoutMethod, setPayoutMethod] = useState<PayoutRecord['method']>('bank_transfer');

  const loadRulesForSelected = async (evtId: string) => {
    if (!evtId) {
      setEventRulesList([]);
      return;
    }
    const fetched = await fetchRulesForEvent(evtId).catch(() =>
      globalEventRules.filter((r) => r.eventId === evtId)
    );
    setEventRulesList(fetched);
  };

  const loadInventoryForSelected = async (evtId: string) => {
    if (!evtId) {
      setInventoryTiers([]);
      return;
    }
    setInventoryLoading(true);
    try {
      const fetched = await fetchTicketTypesForEvent(evtId);
      setInventoryTiers(fetched);
    } catch {
      setInventoryTiers(globalTicketTypes.filter((tItem) => tItem.eventId === evtId));
    } finally {
      setInventoryLoading(false);
    }
  };

  const loadAll = async () => {
    if (!firebaseUser) return;
    try {
      const [orgData, userData] = await Promise.all([
        fetchOrganizerDashboardData(firebaseUser.uid),
        fetchUserDashboardData(firebaseUser.uid),
      ]);
      setEvents(orgData.events);
      setBookings(orgData.bookings);
      setSellers(orgData.sellers);
      setRefunds(orgData.refunds);
      setCoupons(orgData.coupons);

      const reconciled = await reconcileOrganizerWallet(firebaseUser.uid, orgData.bookings, userData.payouts).catch(
        () => null
      );
      if (reconciled) {
        const otherWallets = userData.wallets.filter((w) => w.id !== reconciled.id);
        setWallets([reconciled, ...otherWallets]);
      } else {
        setWallets(userData.wallets);
      }
      setPayouts(userData.payouts);

      const evtIds = orgData.events.map((e) => e.id);
      if (evtIds.length > 0) {
        const roster = await fetchOrganizerPlayers(evtIds).catch(() => []);
        setPlayers(roster);
      } else {
        setPlayers([]);
      }

      if (orgData.events.length > 0 && !couponEventId) {
        setCouponEventId(orgData.events[0].id);
      }
    } catch (err) {
      setErrorMsg(extractReadableError(err));
    }
  };

  useEffect(() => {
    loadAll();
    if (firebaseUser) {
      inspectCurrentAccountDiagnostics().then(setAccountDiag).catch(() => setAccountDiag(null));
    } else {
      setAccountDiag(null);
    }
  }, [firebaseUser, profile]);

  useEffect(() => {
    if (!firebaseUser) {
      setTournamentTeams([]);
      setTournamentMatches([]);
      return;
    }
    const unsubTeams = isAdmin
      ? subscribeAllTournamentTeams(setTournamentTeams, (err) => setErrorMsg(extractReadableError(err)))
      : subscribeOrganizerTournamentTeams(firebaseUser.uid, setTournamentTeams, (err) =>
          setErrorMsg(extractReadableError(err))
        );
    const unsubMatches = isAdmin
      ? subscribeAllTournamentMatches(setTournamentMatches, (err) => setErrorMsg(extractReadableError(err)))
      : subscribeOrganizerTournamentMatches(firebaseUser.uid, setTournamentMatches, (err) =>
          setErrorMsg(extractReadableError(err))
        );
    return () => {
      unsubTeams();
      unsubMatches();
    };
  }, [firebaseUser, isAdmin]);

  useEffect(() => {
    if (manageableEvents.length > 0 && !manageableEvents.some((e) => e.id === selectedRuleEventId)) {
      setSelectedRuleEventId(manageableEvents[0].id);
    }
  }, [manageableEvents, selectedRuleEventId]);

  useEffect(() => {
    if (manageableEvents.length > 0 && !manageableEvents.some((e) => e.id === selectedInventoryEventId)) {
      setSelectedInventoryEventId(manageableEvents[0].id);
    }
  }, [manageableEvents, selectedInventoryEventId]);

  useEffect(() => {
    if (selectedRuleEventId) {
      loadRulesForSelected(selectedRuleEventId);
    }
  }, [selectedRuleEventId]);

  useEffect(() => {
    if (selectedInventoryEventId) {
      loadInventoryForSelected(selectedInventoryEventId);
    }
  }, [selectedInventoryEventId]);

  useEffect(() => {
    if (profile?.email && !contactEmail) {
      setContactEmail(profile.email);
    }
  }, [profile?.email]);

  if (!firebaseUser || !profile) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <h2 className="font-display text-2xl font-bold text-[#09142B]">Organizer Studio</h2>
        <p className="text-sm text-slate-600">Sign in to publish events, configure rules, invite ticket sellers, and manage payouts.</p>
        <button
          type="button"
          onClick={() => signInWithGooglePopup()}
          className="px-6 py-2.5 bg-[#2563EB] text-white text-sm font-semibold rounded-lg cursor-pointer"
        >
          Sign In with Google
        </button>
      </div>
    );
  }

  const totalRevenueUsd = bookings
    .filter((b) => b.status !== 'refunded' && b.status !== 'cancelled')
    .reduce((s, b) => s + (b.organizerNet ?? b.totalAmount), 0);
  const totalTicketsSold = events.reduce((s, e) => s + e.soldQuantity, 0);
  const primaryWallet = wallets.find((w) => w.ownerType === 'organizer') || wallets[0];
  const selectedRuleEvent = manageableEvents.find((e) => e.id === selectedRuleEventId);
  const selectedInventoryEvent = manageableEvents.find((e) => e.id === selectedInventoryEventId);

  const toggleGalleryPreset = (url: string, current: string[], setter: (next: string[]) => void) => {
    if (current.includes(url)) {
      setter(current.filter((u) => u !== url));
    } else if (current.length < 8) {
      setter([...current, url]);
    }
  };

  // Live Field Validators across Organizer Studio forms
  const createTitleVal = validateRequiredText(title, 'Event name', 3, 160);
  const createShortDescVal = validateOptionalText(shortDescription, 'Short tagline', 320, 2);
  const createCountryVal = validateRequiredText(country, 'Country', 2, 10);
  const createCityVal = validateRequiredText(city, 'City', 2, 80);
  const createVenueVal = validateRequiredText(venue, 'Venue', 2, 160);
  const createEventDateVal = validateRequiredDate(eventDate, 'Event date');
  const createEventTimeVal = validateRequiredDate(eventTime, 'Start time');
  const createSaleStartVal = validateRequiredDate(saleStartDate, 'Sale start date');
  const createSaleEndVal = validateSaleEndDate(saleStartDate, saleEndDate);
  const createEmailVal = validateEmail(contactEmail, true, 'Contact email');
  const createPhoneVal = validatePhone(contactPhone, false, 'Contact phone');
  const createWebsiteVal = validateWebsiteUrl(contactWebsite, false);
  const createDescVal = validateRequiredText(description, 'Full event description', 10, 4000);
  const createTierValidators = tiers.map((tierItem) => ({
    price: validatePriceValue(tierItem.price, 'Price'),
    quantity: validateQuantityValue(tierItem.quantity, 1, 1000000, 'Quantity'),
    perks: validateOptionalText(tierItem.perks, 'Tier perks', 300, 1),
  }));
  const isCreateEventValid =
    createTitleVal.valid &&
    createShortDescVal.valid &&
    createCountryVal.valid &&
    createCityVal.valid &&
    createVenueVal.valid &&
    createEventDateVal.valid &&
    createEventTimeVal.valid &&
    createSaleStartVal.valid &&
    createSaleEndVal.valid &&
    createEmailVal.valid &&
    createPhoneVal.valid &&
    createWebsiteVal.valid &&
    createDescVal.valid &&
    tiers.length > 0 &&
    createTierValidators.every((tv) => tv.price.valid && tv.quantity.valid && tv.perks.valid);

  const addTierPriceVal = validatePriceValue(newTierPrice, 'Price');
  const addTierQtyVal = validateQuantityValue(newTierQty, 1, 1000000, 'Quantity');
  const addTierPerksVal = validateOptionalText(newTierPerks, 'Included perks', 300, 1);
  const isAddInventoryValid =
    Boolean(selectedInventoryEvent) && addTierPriceVal.valid && addTierQtyVal.valid && addTierPerksVal.valid;

  const newRuleTitleVal = validateRequiredText(newRuleTitle, 'Rule title', 2, 140);
  const newRuleDescVal = validateRequiredText(newRuleDesc, 'Rule description', 5, 1500);
  const newRuleMinAgeVal = validateNumberRange(newRuleMinAge, 0, 99, 'Minimum age');
  const newRuleSortVal = validateNumberRange(newRuleSort, 0, 1000, 'Order');
  const isCreateRuleValid =
    Boolean(selectedRuleEvent) &&
    newRuleTitleVal.valid &&
    newRuleDescVal.valid &&
    (newRuleCat !== 'age_restriction' || newRuleMinAgeVal.valid) &&
    newRuleSortVal.valid;

  const sellerNameVal = validateRequiredText(sellerName, 'Seller name / agency', 2, 120);
  const sellerUidVal = validateOptionalUid(sellerUserId);
  const sellerCommVal = validateNumberRange(sellerCommission, 0, 30, 'Commission %');
  const isSellerInviteValid = sellerNameVal.valid && sellerUidVal.valid && sellerCommVal.valid;

  const couponEventVal = validateRequiredText(couponEventId, 'Event', 1, 200);
  const couponCodeVal = validateCouponCodeInput(couponCode, true);
  const couponDiscVal = validateNumberRange(couponDiscount, 1, 100, 'Discount %');
  const couponMaxUsesVal = validateQuantityValue(couponMaxUses, 1, 1000000, 'Max uses');
  const isCouponValid =
    couponEventVal.valid && couponCodeVal.valid && couponDiscVal.valid && couponMaxUsesVal.valid;

  const availableWalletUsd = primaryWallet?.availableBalance ?? 0;
  const rawPayoutVal = validateNumberRange(payoutAmount, 1, 1000000, 'Payout amount');
  const payoutAmountVal =
    primaryWallet && rawPayoutVal.valid && payoutAmount > availableWalletUsd
      ? {
          valid: false,
          error: `Exceeds available wallet balance ($${availableWalletUsd.toFixed(2)}).`,
          showSuccess: false,
          showError: true,
        }
      : rawPayoutVal;
  const payoutDestVal = validateRequiredText(payoutDest, 'Payout destination', 4, 80);
  const isPayoutValid = Boolean(primaryWallet) && payoutAmountVal.valid && payoutDestVal.valid;

  const editTitleVal = validateRequiredText(editTitle, 'Event title', 3, 160);
  const editOrganizerNameVal = validateRequiredText(editOrganizerName, 'Organizer name', 2, 140);
  const editShortDescVal = validateOptionalText(editShortDesc, 'Short description', 320, 2);
  const editCountryVal = validateRequiredText(editCountry, 'Country', 2, 10);
  const editCityVal = validateRequiredText(editCity, 'City', 2, 80);
  const editVenueVal = validateRequiredText(editVenue, 'Venue', 2, 160);
  const editDateVal = validateRequiredDate(editDate, 'Event date');
  const editTimeVal = validateRequiredDate(editTime, 'Event time');
  const editMinAgeVal = validateNumberRange(editMinAge, 0, 99, 'Minimum age');
  const editEmailVal = validateEmail(editContactEmail, false, 'Contact email');
  const editPhoneVal = validatePhone(editContactPhone, false, 'Contact phone');
  const editWebsiteVal = validateWebsiteUrl(editContactWebsite, false);
  const editDescVal = validateRequiredText(editDesc, 'Full event description', 10, 4000);
  const isEditEventValid =
    editTitleVal.valid &&
    (!isAdmin || editOrganizerNameVal.valid) &&
    editShortDescVal.valid &&
    editCountryVal.valid &&
    editCityVal.valid &&
    editVenueVal.valid &&
    editDateVal.valid &&
    editTimeVal.valid &&
    editMinAgeVal.valid &&
    editEmailVal.valid &&
    editPhoneVal.valid &&
    editWebsiteVal.valid &&
    editDescVal.valid;

  const submitNewEvent = async (targetStatus: 'published' | 'draft') => {
    setStatusMsg('');
    setErrorMsg('');
    setLastPublishedEventId(null);

    if (!isCreateEventValid) {
      setErrorMsg('Please fix all highlighted required fields before saving or publishing.');
      return;
    }

    const cleanTitle = title.trim();
    const cleanCity = city.trim();
    const cleanVenue = venue.trim();
    const cleanDesc = description.trim();

    const taxRate = countries.find((c) => c.id === country)?.taxRatePct ?? 0;
    const gallery = Array.from(new Set([posterUrl, ...selectedGalleryUrls])).slice(0, 8);
    const participatingTeams = parseCommaList(teamsInput, 24);
    const highlights = parseCommaList(highlightsInput, 16);
    const prohibitedItems = parseCommaList(prohibitedItemsInit, 20);

    setPublishingEvent(true);
    try {
      const parsedPerformers = parseCommaList(festivalPerformersInput, 30);
      const mergedLineup =
        eventFormat === 'festival' && participatingTeams.length === 0 && parsedPerformers.length > 0
          ? parsedPerformers.slice(0, 24)
          : participatingTeams;

      const eventId = await createEventWithTiers(
        {
          organizerId: firebaseUser.uid,
          organizerName: profile.fullName,
          title: cleanTitle,
          shortDescription: shortDescription.trim().slice(0, 320),
          categoryGroup,
          category,
          eventFormat,
          ...(eventFormat === 'tournament'
            ? {
                tournamentMeta: {
                  tournamentName: (tournamentName.trim() || cleanTitle).slice(0, 160),
                  gameOrSport: (tournamentGameOrSport.trim() || category).slice(0, 80),
                  registrationDeadline: tournamentRegDeadline.trim().slice(0, 40),
                  matchSchedule: tournamentMatchSchedule.trim().slice(0, 1000),
                  tournamentRulesSummary: tournamentRulesSummary.trim().slice(0, 1500),
                  prizePool: tournamentPrizePool.trim().slice(0, 120),
                  entryFeeNote: tournamentEntryFeeNote.trim().slice(0, 200),
                },
              }
            : {}),
          ...(eventFormat === 'festival'
            ? {
                festivalMeta: {
                  festivalName: (festivalName.trim() || cleanTitle).slice(0, 160),
                  festivalType: (festivalType.trim() || category).slice(0, 80),
                  performers: parsedPerformers,
                  scheduleSummary: festivalScheduleSummary.trim().slice(0, 1000),
                },
              }
            : {}),
          description: cleanDesc,
          posterUrl,
          galleryUrls: gallery,
          participatingTeams: mergedLineup,
          highlights,
          country,
          city: cleanCity,
          venue: cleanVenue,
          eventDate,
          eventTime,
          doorsOpenTime: doorsOpenTime.trim(),
          saleStartDate,
          saleEndDate,
          baseCurrency: 'USD',
          basePrice: Math.min(...tiers.map((tierItem) => tierItem.price)),
          totalQuantity: tiers.reduce((sum, tierItem) => sum + tierItem.quantity, 0),
          status: targetStatus,
          featured: false,
          trending: true,
          refundPolicy,
          minimumAge,
          ageRestrictionNote: ageRestrictionNote.trim().slice(0, 200),
          contactEmail: (contactEmail.trim() || profile.email || '').slice(0, 200),
          contactPhone: contactPhone.trim().slice(0, 40),
          contactWebsite: contactWebsite.trim().slice(0, 300),
          taxRatePct: taxRate,
          licenseCode: `${country}-ORG-${Math.floor(100 + Math.random() * 900)}`,
          ratingAvg: 5,
          reviewCount: 0,
        },
        tiers,
        {
          transferAllowed: transferAllowedInit,
          prohibitedItems,
        }
      );

      if (targetStatus === 'published') {
        setLastPublishedEventId(eventId);
        setStatusMsg(
          `Event "${cleanTitle}" published with ${tiers.reduce((s, tItem) => s + tItem.quantity, 0).toLocaleString()} tickets and 5 policies. It is now live on Explore.`
        );
      } else {
        setStatusMsg(`Draft "${cleanTitle}" saved with initial inventory. Publish it anytime from Events or Inventory.`);
      }

      setTitle('');
      setShortDescription('');
      setDescription('');
      setCountry('');
      countryTouchedRef.current = false;
      setCity('');
      cityTouchedRef.current = false;
      setVenue('');
      setTeamsInput('');
      setHighlightsInput('');
      setTournamentName('');
      setTournamentMatchSchedule('');
      setTournamentRulesSummary('');
      setTournamentPrizePool('');
      setTournamentEntryFeeNote('');
      setFestivalName('');
      setFestivalType('');
      setFestivalPerformersInput('');
      setFestivalScheduleSummary('');
      setTiers([
        { name: 'General Admission', price: 25, quantity: 500, perks: 'Standard Seated Entry' },
        { name: 'Free Entry', price: 0, quantity: 100, perks: 'Community Guest Pass' },
      ]);
      setSelectedRuleEventId(eventId);
      setSelectedInventoryEventId(eventId);
      setTab('events');
      await loadAll();
      await loadInventoryForSelected(eventId);
    } catch (err) {
      setErrorMsg(extractReadableError(err));
    } finally {
      setPublishingEvent(false);
    }
  };

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitNewEvent('published');
  };

  const handleChangeEventStatus = async (evt: EventItem, nextStatus: EventItem['status']) => {
    setStatusMsg('');
    setErrorMsg('');
    setLastPublishedEventId(null);
    setUpdatingEventId(evt.id);
    try {
      await updateEventStatus(evt.id, nextStatus);
      if (nextStatus === 'published') {
        setLastPublishedEventId(evt.id);
        setStatusMsg(`Event "${evt.title}" published successfully and is now visible on Explore.`);
      } else {
        setStatusMsg(`Event "${evt.title}" updated to ${nextStatus}.`);
      }
      await loadAll();
    } catch (err) {
      setErrorMsg(extractReadableError(err));
    } finally {
      setUpdatingEventId(null);
    }
  };

  const handleUpgradeLegacyFsd = async () => {
    setStatusMsg('');
    setErrorMsg('');
    setUpgradingFsd(true);
    try {
      const upgraded = await upgradeLegacyFsdEventIfNeeded({ quiet: false });
      if (upgraded) {
        setStatusMsg(
          'Upgraded event to "Faisalabad International Cricket Tournament 2027" (Faisalabad, PK · Mubashar Sound & Electronics) while preserving inventory, bookings, and QR passes.'
        );
        triggerRefresh();
      } else {
        setStatusMsg('Event record is already upgraded.');
      }
      await loadAll();
    } catch (err) {
      setErrorMsg(extractReadableError(err));
    } finally {
      setUpgradingFsd(false);
    }
  };

  const openEditModal = (evt: EventItem) => {
    setEditingEvent(evt);
    setEditTitle(evt.title);
    setEditOrganizerName(evt.organizerName || '');
    setEditShortDesc(evt.shortDescription || '');
    setEditCategoryGroup(evt.categoryGroup);
    setEditCategory(evt.category);
    setEditEventFormat(
      evt.eventFormat ||
        (evt.tournamentMeta
          ? 'tournament'
          : evt.festivalMeta
            ? 'festival'
            : getSuggestedFormatForCategory(evt.categoryGroup, evt.category))
    );
    setEditTournamentName(evt.tournamentMeta?.tournamentName || '');
    setEditTournamentGame(evt.tournamentMeta?.gameOrSport || evt.category);
    setEditTournamentRegDeadline(evt.tournamentMeta?.registrationDeadline || '');
    setEditTournamentMatchSchedule(evt.tournamentMeta?.matchSchedule || '');
    setEditTournamentRulesSummary(evt.tournamentMeta?.tournamentRulesSummary || '');
    setEditTournamentPrizePool(evt.tournamentMeta?.prizePool || '');
    setEditTournamentEntryFeeNote(evt.tournamentMeta?.entryFeeNote || '');
    setEditFestivalName(evt.festivalMeta?.festivalName || '');
    setEditFestivalType(evt.festivalMeta?.festivalType || '');
    setEditFestivalPerformers((evt.festivalMeta?.performers || []).join(', '));
    setEditFestivalSchedule(evt.festivalMeta?.scheduleSummary || '');
    setEditPosterUrl(evt.posterUrl || EVENT_GALLERY_PRESETS[0].url);
    setEditGalleryUrls(evt.galleryUrls || (evt.posterUrl ? [evt.posterUrl] : []));
    setEditCountry(evt.country || 'US');
    setEditCity(evt.city);
    setEditVenue(evt.venue);
    setEditDate(evt.eventDate);
    setEditTime(evt.eventTime);
    setEditDoorsOpen(evt.doorsOpenTime || '');
    setEditTeamsInput((evt.participatingTeams || []).join(', '));
    setEditHighlightsInput((evt.highlights || []).join(', '));
    setEditMinAge(evt.minimumAge ?? 0);
    setEditAgeNote(evt.ageRestrictionNote || '');
    setEditContactEmail(evt.contactEmail || '');
    setEditContactPhone(evt.contactPhone || '');
    setEditContactWebsite(evt.contactWebsite || '');
    setEditDesc(evt.description);
    setEditPolicy(evt.refundPolicy);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEvent || !isEditEventValid) return;
    setErrorMsg('');
    try {
      const nextTaxRate =
        countries.find((c) => c.id === editCountry)?.taxRatePct ?? editingEvent.taxRatePct ?? 0;
      await updateEventDetails(editingEvent.id, {
        title: editTitle.trim(),
        ...(isAdmin && editOrganizerName.trim() && editOrganizerName.trim() !== editingEvent.organizerName
          ? { organizerName: editOrganizerName.trim() }
          : {}),
        shortDescription: editShortDesc.trim().slice(0, 320),
        categoryGroup: editCategoryGroup,
        category: editCategory,
        eventFormat: editEventFormat,
        ...(editEventFormat === 'tournament'
          ? {
              tournamentMeta: {
                tournamentName: (editTournamentName.trim() || editTitle.trim()).slice(0, 160),
                gameOrSport: (editTournamentGame.trim() || editCategory).slice(0, 80),
                registrationDeadline: editTournamentRegDeadline.trim().slice(0, 40),
                matchSchedule: editTournamentMatchSchedule.trim().slice(0, 1000),
                tournamentRulesSummary: editTournamentRulesSummary.trim().slice(0, 1500),
                prizePool: editTournamentPrizePool.trim().slice(0, 120),
                entryFeeNote: editTournamentEntryFeeNote.trim().slice(0, 200),
              },
            }
          : {}),
        ...(editEventFormat === 'festival'
          ? {
              festivalMeta: {
                festivalName: (editFestivalName.trim() || editTitle.trim()).slice(0, 160),
                festivalType: (editFestivalType.trim() || editCategory).slice(0, 80),
                performers: parseCommaList(editFestivalPerformers, 30),
                scheduleSummary: editFestivalSchedule.trim().slice(0, 1000),
              },
            }
          : {}),
        posterUrl: editPosterUrl.trim(),
        galleryUrls: Array.from(new Set([editPosterUrl.trim(), ...editGalleryUrls].filter(Boolean))).slice(0, 8),
        participatingTeams: parseCommaList(editTeamsInput, 24),
        highlights: parseCommaList(editHighlightsInput, 16),
        country: editCountry,
        taxRatePct: nextTaxRate,
        city: editCity.trim(),
        venue: editVenue.trim(),
        eventDate: editDate,
        eventTime: editTime,
        doorsOpenTime: editDoorsOpen.trim(),
        minimumAge: Number.isFinite(editMinAge) ? Math.max(0, Math.min(99, Math.floor(editMinAge))) : 0,
        ageRestrictionNote: editAgeNote.trim().slice(0, 200),
        contactEmail: editContactEmail.trim().slice(0, 200),
        contactPhone: editContactPhone.trim().slice(0, 40),
        contactWebsite: editContactWebsite.trim().slice(0, 300),
        description: editDesc.trim(),
        refundPolicy: editPolicy,
      });
      setStatusMsg(`Updated event location, description, and metadata for "${editTitle}".`);
      setEditingEvent(null);
      triggerRefresh();
      await loadAll();
    } catch (err) {
      setErrorMsg(extractReadableError(err));
    }
  };

  const openRulesForEvent = (evtId: string) => {
    setSelectedRuleEventId(evtId);
    setTab('rules');
  };

  const openInventoryForEvent = (evtId: string) => {
    setErrorMsg('');
    setEditingTierId(null);
    setSelectedInventoryEventId(evtId);
    setTab('inventory');
    loadInventoryForSelected(evtId);
  };

  const handleAddInventoryTier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInventoryEvent) return;
    setStatusMsg('');
    setErrorMsg('');

    if (!Number.isFinite(newTierPrice) || newTierPrice < 0) {
      setErrorMsg('Ticket price must be $0.00 or higher.');
      return;
    }
    if (!Number.isInteger(newTierQty) || newTierQty < 1) {
      setErrorMsg('Ticket quantity must be a whole number of at least 1.');
      return;
    }

    setInventorySaving(true);
    try {
      const created = await createTicketTypeInventory({
        eventId: selectedInventoryEvent.id,
        name: newTierName,
        price: newTierPrice,
        currency: selectedInventoryEvent.baseCurrency || 'USD',
        quantity: newTierQty,
        perks: newTierPerks,
      });
      setStatusMsg(`Added ${created.quantity.toLocaleString()}x "${created.name}" tickets to "${selectedInventoryEvent.title}".`);
      setNewTierPerks('Standard Gate Entry');
      await Promise.all([loadInventoryForSelected(selectedInventoryEvent.id), loadAll()]);
    } catch (err) {
      setErrorMsg(extractReadableError(err));
    } finally {
      setInventorySaving(false);
    }
  };

  const startEditInventoryTier = (tier: TicketType) => {
    setErrorMsg('');
    setEditingTierId(tier.id);
    setEditTierName(tier.name);
    setEditTierPrice(tier.price);
    setEditTierQty(tier.quantity);
    setEditTierPerks(tier.perks || '');
  };

  const handleSaveInventoryTier = async (tier: TicketType) => {
    setStatusMsg('');
    setErrorMsg('');
    if (!Number.isFinite(editTierPrice) || editTierPrice < 0) {
      setErrorMsg('Ticket price must be 0 or higher.');
      return;
    }
    if (!Number.isInteger(editTierQty) || editTierQty < 1) {
      setErrorMsg('Ticket quantity must be a whole number of at least 1.');
      return;
    }
    if (editTierQty < tier.sold) {
      setErrorMsg(`Quantity cannot be lower than already sold tickets (${tier.sold}).`);
      return;
    }

    setInventorySaving(true);
    try {
      await updateTicketTypeInventory(tier.id, {
        name: editTierName,
        price: editTierPrice,
        quantity: editTierQty,
        perks: editTierPerks,
      });
      setEditingTierId(null);
      setStatusMsg(`Updated "${editTierName}" inventory (${editTierQty.toLocaleString()} total, ${Math.max(0, editTierQty - tier.sold).toLocaleString()} remaining).`);
      await Promise.all([loadInventoryForSelected(tier.eventId), loadAll()]);
    } catch (err) {
      setErrorMsg(extractReadableError(err));
    } finally {
      setInventorySaving(false);
    }
  };

  const handleDeleteInventoryTier = async (tier: TicketType) => {
    setStatusMsg('');
    setErrorMsg('');
    if (tier.sold > 0) {
      setErrorMsg(`Cannot delete "${tier.name}" because ${tier.sold} ticket(s) have already been sold.`);
      return;
    }
    if (inventoryTiers.length <= 1) {
      setErrorMsg('An event must keep at least one ticket type. Add another tier before deleting this one.');
      return;
    }

    setInventorySaving(true);
    try {
      await deleteTicketTypeInventory(tier.id, tier.eventId);
      setStatusMsg(`Deleted ticket type "${tier.name}" and updated event inventory.`);
      await Promise.all([loadInventoryForSelected(tier.eventId), loadAll()]);
    } catch (err) {
      setErrorMsg(extractReadableError(err));
    } finally {
      setInventorySaving(false);
    }
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!selectedRuleEvent || !newRuleTitle.trim() || newRuleDesc.trim().length < 5) {
      setErrorMsg('Rule title (min 2 chars) and description (min 5 chars) are required.');
      return;
    }
    try {
      await createEventRule({
        eventId: selectedRuleEvent.id,
        organizerId: selectedRuleEvent.organizerId,
        category: newRuleCat,
        title: newRuleTitle.trim(),
        description: newRuleDesc.trim(),
        ...(newRuleCat === 'age_restriction' ? { minimumAge: newRuleMinAge } : {}),
        ...(newRuleCat === 'ticket_transfer' ? { transferAllowed: newRuleTransferAllowed } : {}),
        ...(newRuleCat === 'prohibited_safety'
          ? { prohibitedItems: parseCommaList(newRuleProhibited, 20) }
          : {}),
        mandatory: newRuleMandatory,
        sortOrder: newRuleSort,
      });
      setNewRuleTitle('');
      setNewRuleDesc('');
      setNewRuleProhibited('');
      setStatusMsg(`Added new rule under ${getRuleCategoryLabel(newRuleCat, language)}.`);
      await loadRulesForSelected(selectedRuleEvent.id);
    } catch (err) {
      setErrorMsg(extractReadableError(err));
    }
  };

  const startEditRule = (r: EventRule) => {
    setEditingRuleId(r.id);
    setEditRuleCat(r.category);
    setEditRuleTitle(r.title);
    setEditRuleDesc(r.description);
    setEditRuleMinAge(r.minimumAge ?? 0);
    setEditRuleTransfer(r.transferAllowed ?? true);
    setEditRuleProhibited((r.prohibitedItems || []).join(', '));
    setEditRuleMandatory(r.mandatory);
  };

  const handleSaveRuleEdit = async (ruleId: string) => {
    if (!editRuleTitle.trim() || editRuleDesc.trim().length < 5) return;
    setErrorMsg('');
    try {
      await updateEventRule(ruleId, {
        category: editRuleCat,
        title: editRuleTitle.trim(),
        description: editRuleDesc.trim(),
        ...(editRuleCat === 'age_restriction' ? { minimumAge: editRuleMinAge } : {}),
        ...(editRuleCat === 'ticket_transfer' ? { transferAllowed: editRuleTransfer } : {}),
        ...(editRuleCat === 'prohibited_safety'
          ? { prohibitedItems: parseCommaList(editRuleProhibited, 20) }
          : {}),
        mandatory: editRuleMandatory,
      });
      setEditingRuleId(null);
      setStatusMsg('Updated event rule.');
      if (selectedRuleEventId) await loadRulesForSelected(selectedRuleEventId);
    } catch (err) {
      setErrorMsg(extractReadableError(err));
    }
  };

  const handleDeleteRule = async (ruleId: string) => {
    setErrorMsg('');
    try {
      await deleteEventRule(ruleId);
      setStatusMsg('Deleted event rule.');
      if (selectedRuleEventId) await loadRulesForSelected(selectedRuleEventId);
    } catch (err) {
      setErrorMsg(extractReadableError(err));
    }
  };

  const handleLoadDefaultRules = async () => {
    if (!selectedRuleEvent) return;
    setErrorMsg('');
    try {
      await applyDefaultRulesTemplate(selectedRuleEvent);
      setStatusMsg(`Loaded 5-category default rules for "${selectedRuleEvent.title}".`);
      await loadRulesForSelected(selectedRuleEvent.id);
    } catch (err) {
      setErrorMsg(extractReadableError(err));
    }
  };

  const handleExportCsv = () => {
    const header = 'BookingID,EventID,Quantity,TotalUSD,PlatformFeeUSD,OrganizerNetUSD,Provider,Status,CreatedAt\n';
    const rows = bookings
      .map(
        (b) =>
          `${b.id},${b.eventId},${b.quantity},${b.totalAmount},${b.platformFee ?? 0},${b.organizerNet ?? 0},${b.paymentProvider},${b.status},${b.createdAt}`
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `organizer_sales_report_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRefundAction = async (ref: RefundRecord, nextStatus: 'approved' | 'rejected') => {
    setErrorMsg('');
    try {
      await approveOrRejectRefundWithBookingSync(ref, nextStatus);
      setStatusMsg(`Refund ${ref.id} marked ${nextStatus}.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(extractReadableError(err));
    }
  };

  const handlePayoutSubmit = async () => {
    setErrorMsg('');
    if (!primaryWallet) {
      setErrorMsg('Create an event or complete a booking first to initialize your organizer wallet.');
      return;
    }
    try {
      await submitPayoutRequest({
        wallet: primaryWallet,
        amount: payoutAmount,
        withdrawalFeePct: commissionConfig.withdrawalFeePct,
        method: payoutMethod,
        destinationMask: payoutDest,
        kycVerified: profile.kycStatus === 'verified',
      });
      setStatusMsg('Payout request submitted for Admin & Fraud clearance.');
      await loadAll();
    } catch (err) {
      setErrorMsg(extractReadableError(err));
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 pb-24 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#09142B]">Organizer Studio</h1>
          <p className="text-sm text-slate-500">
            Manage event descriptions, per-event rules & policies, sales reports, participants, sellers, and payouts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveView('scanner')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <QrCode className="w-3.5 h-3.5" />
            Gate Scanner
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => {
              setErrorMsg('');
              setTab('create');
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#2563EB] text-white rounded-lg hover:bg-blue-700 cursor-pointer"
          >
            <PlusCircle className="w-3.5 h-3.5" />
            Create Event
          </button>
        </div>
      </div>

      {accountDiag && !accountDiag.canCreateEvents && (
        <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
          <div className="space-y-1">
            <div className="font-bold flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
              Organizer Authorization Status: {accountDiag.organizerApprovalStatus !== 'none' ? accountDiag.organizerApprovalStatus.toUpperCase() : accountDiag.assignedRole.toUpperCase()}
            </div>
            <p className="text-amber-900">
              {accountDiag.blockers[0] ||
                'Your account requires Event Organizer role and Super Admin approval before creating or publishing events.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveView('profile')}
            className="px-3.5 py-2 bg-[#09142B] text-white font-semibold rounded-lg hover:bg-slate-800 cursor-pointer shrink-0"
          >
            Check Profile & Diagnostics
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Managed Events', value: String(manageableEvents.length) },
          { label: 'Tickets Sold', value: totalTicketsSold.toLocaleString() },
          { label: 'Net Revenue', value: formatCurrencyValue(totalRevenueUsd, selectedCurrency, currencies) },
          { label: 'Active Sellers', value: String(sellers.length) },
        ].map((kpi) => (
          <div key={kpi.label} className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">{kpi.label}</div>
            <div className="font-mono tabular-nums text-xl font-bold text-[#09142B] mt-1">{kpi.value}</div>
          </div>
        ))}
      </div>

      {/* Sub-Tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto w-fit max-w-full">
        {(
          [
            { id: 'events', label: 'Events' },
            { id: 'create', label: 'Create Event' },
            { id: 'inventory', label: 'Inventory' },
            { id: 'rules', label: t(language, 'manageEventRules') },
            { id: 'reports', label: 'Sales Reports' },
            { id: 'players', label: `Participants (${players.length})` },
            { id: 'sellers', label: 'Sellers' },
            { id: 'coupons', label: 'Coupons' },
            { id: 'refunds', label: `Refunds (${refunds.filter((r) => r.status === 'requested').length})` },
            { id: 'wallet', label: 'Wallet & Payouts' },
          ] as const
        ).map((tKey) => (
          <button
            key={tKey.id}
            type="button"
            onClick={() => {
              setErrorMsg('');
              setTab(tKey.id);
            }}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap cursor-pointer ${
              tab === tKey.id ? 'bg-[#09142B] text-white' : 'text-slate-600 hover:text-[#09142B]'
            }`}
          >
            {tKey.label}
          </button>
        ))}
      </div>

      {errorMsg && (
        <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-900 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setActiveView('profile')}
              className="px-2.5 py-1 bg-white border border-red-200 text-red-800 hover:bg-red-100 rounded font-semibold cursor-pointer"
            >
              Check Auth & Role Diagnostics
            </button>
            <button
              type="button"
              onClick={() => setErrorMsg('')}
              aria-label="Dismiss error"
              className="text-red-500 hover:text-red-800 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {statusMsg && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-950 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{statusMsg}</span>
          </div>
          <div className="flex items-center gap-2">
            {lastPublishedEventId && (
              <>
                <button
                  type="button"
                  onClick={() => openEventDetail(lastPublishedEventId)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#09142B] text-white rounded font-semibold hover:bg-slate-800 cursor-pointer"
                >
                  <ExternalLink className="w-3 h-3" />
                  View Event
                </button>
                <button
                  type="button"
                  onClick={() => setActiveView('explore')}
                  className="px-2.5 py-1 bg-[#2563EB] text-white rounded font-semibold hover:bg-blue-700 cursor-pointer"
                >
                  Open Explore
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setStatusMsg('')}
              aria-label="Dismiss notice"
              className="text-emerald-600 hover:text-emerald-900 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {tab === 'events' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-sm text-start">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th className="py-3 px-4 font-semibold text-start">Event</th>
                <th className="py-3 px-4 font-semibold text-start">Location</th>
                <th className="py-3 px-4 font-semibold text-start">Date</th>
                <th className="py-3 px-4 font-semibold text-end">Sold / Total</th>
                <th className="py-3 px-4 font-semibold text-start">Status</th>
                <th className="py-3 px-4 font-semibold text-end">Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {manageableEvents.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    No organizer events created yet. Click Create Event to launch your first listing.
                  </td>
                </tr>
              ) : (
                manageableEvents.map((evt) => {
                  const remaining = Math.max(0, (evt.totalQuantity ?? 0) - (evt.soldQuantity ?? 0));
                  const isBusy = updatingEventId === evt.id;
                  return (
                    <tr key={evt.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[#09142B]">{evt.title}</div>
                        {evt.shortDescription && (
                          <div className="text-xs text-slate-500 truncate max-w-xs">
                            {stripMarkdownSymbols(evt.shortDescription)}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        <div>{evt.city}, {evt.country}</div>
                        {evt.id === LEGACY_FSD_EVENT_ID &&
                        ((evt.title || '').trim().toLowerCase() === 'fsd' ||
                          (evt.country === 'US' && evt.city === 'New York')) ? (
                          <button
                            type="button"
                            disabled={upgradingFsd}
                            onClick={handleUpgradeLegacyFsd}
                            className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[11px] font-semibold hover:bg-amber-200 disabled:opacity-50 cursor-pointer"
                          >
                            {upgradingFsd ? 'Upgrading...' : 'Apply Faisalabad 2027 Upgrade'}
                          </button>
                        ) : (
                          evt.country === 'US' &&
                          evt.city === 'New York' &&
                          evt.id !== 'evt_nyc_global_summit' && (
                            <button
                              type="button"
                              onClick={() => openEditModal(evt)}
                              className="text-[11px] font-semibold text-amber-700 hover:underline mt-0.5 cursor-pointer"
                            >
                              Verify / Update Location
                            </button>
                          )
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs">{evt.eventDate}</td>
                      <td className="py-3 px-4 text-end font-mono tabular-nums text-xs">
                        <div>{(evt.soldQuantity ?? 0).toLocaleString()} / {(evt.totalQuantity ?? 0).toLocaleString()}</div>
                        <div className="text-[11px] text-slate-500">{remaining.toLocaleString()} left</div>
                      </td>
                      <td className="py-3 px-4 capitalize text-xs font-semibold">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[11px] ${
                            evt.status === 'published'
                              ? 'bg-emerald-50 text-emerald-700'
                              : evt.status === 'paused'
                                ? 'bg-amber-50 text-amber-700'
                                : evt.status === 'cancelled'
                                  ? 'bg-red-50 text-red-700'
                                  : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {evt.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-end space-x-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openInventoryForEvent(evt.id)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#09142B] hover:text-[#2563EB] hover:underline cursor-pointer"
                        >
                          <Ticket className="w-3 h-3" />
                          Inventory
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(evt)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:underline cursor-pointer"
                        >
                          <Edit3 className="w-3 h-3" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => openRulesForEvent(evt.id)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#09142B] hover:text-[#2563EB] hover:underline cursor-pointer"
                        >
                          <ShieldCheck className="w-3 h-3" />
                          Rules
                        </button>
                        {evt.status === 'published' && (
                          <button
                            type="button"
                            onClick={() => openEventDetail(evt.id)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-[#2563EB] hover:underline cursor-pointer"
                          >
                            <ExternalLink className="w-3 h-3" />
                            View
                          </button>
                        )}
                        {evt.status !== 'published' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleChangeEventStatus(evt, 'published')}
                            className="text-xs font-semibold text-emerald-700 hover:underline disabled:opacity-50 cursor-pointer"
                          >
                            {isBusy ? 'Publishing...' : 'Publish'}
                          </button>
                        )}
                        {evt.status === 'published' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleChangeEventStatus(evt, 'paused')}
                            className="text-xs font-semibold text-amber-700 hover:underline disabled:opacity-50 cursor-pointer"
                          >
                            Pause
                          </button>
                        )}
                        {evt.status !== 'cancelled' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleChangeEventStatus(evt, 'cancelled')}
                            className="text-xs font-semibold text-red-600 hover:underline disabled:opacity-50 cursor-pointer"
                          >
                            Cancel
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'inventory' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex-1 min-w-[240px]">
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Select Event to Manage Ticket Inventory
              </label>
              <select
                value={selectedInventoryEventId}
                onChange={(e) => {
                  setEditingTierId(null);
                  setSelectedInventoryEventId(e.target.value);
                }}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              >
                {manageableEvents.length === 0 ? (
                  <option value="">No events available — create an event first</option>
                ) : (
                  manageableEvents.map((evt) => (
                    <option key={evt.id} value={evt.id}>
                      {evt.title} ({evt.city}, {evt.country}) — {evt.status.toUpperCase()}
                    </option>
                  ))
                )}
              </select>
            </div>
            {selectedInventoryEvent && (
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-1 text-xs font-semibold uppercase rounded bg-slate-100 text-[#09142B]">
                  {selectedInventoryEvent.status}
                </span>
                {selectedInventoryEvent.status !== 'published' && (
                  <button
                    type="button"
                    disabled={updatingEventId === selectedInventoryEvent.id}
                    onClick={() => handleChangeEventStatus(selectedInventoryEvent, 'published')}
                    className="px-4 py-2 text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg cursor-pointer"
                  >
                    {updatingEventId === selectedInventoryEvent.id ? 'Publishing...' : 'Publish Event'}
                  </button>
                )}
              </div>
            )}
          </div>

          {selectedInventoryEvent && (
            <>
              {(() => {
                const totalCap = inventoryTiers.reduce((s, item) => s + item.quantity, 0);
                const totalSold = inventoryTiers.reduce((s, item) => s + item.sold, 0);
                const totalAvail = Math.max(0, totalCap - totalSold);
                const minPrice =
                  inventoryTiers.length > 0 ? Math.min(...inventoryTiers.map((item) => item.price)) : selectedInventoryEvent.basePrice;
                return (
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-white border border-slate-200 rounded-xl p-4">
                      <div className="text-xs text-slate-500">Total Capacity</div>
                      <div className="font-mono tabular-nums text-xl font-bold text-[#09142B] mt-1">
                        {totalCap.toLocaleString()}
                      </div>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-xl p-4">
                      <div className="text-xs text-slate-500">Tickets Sold</div>
                      <div className="font-mono tabular-nums text-xl font-bold text-[#2563EB] mt-1">
                        {totalSold.toLocaleString()}
                      </div>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-xl p-4">
                      <div className="text-xs text-slate-500">Remaining Available</div>
                      <div className="font-mono tabular-nums text-xl font-bold text-emerald-700 mt-1">
                        {totalAvail.toLocaleString()}
                      </div>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-xl p-4">
                      <div className="text-xs text-slate-500">Starting Price</div>
                      <div className="font-mono tabular-nums text-xl font-bold text-[#09142B] mt-1">
                        {minPrice === 0 ? 'Free ($0.00)' : formatCurrencyValue(minPrice, selectedCurrency, currencies)}
                      </div>
                    </div>
                  </div>
                );
              })()}

              <div className="grid lg:grid-cols-12 gap-6 items-start">
                {/* Add New Ticket Tier Form */}
                <form
                  onSubmit={handleAddInventoryTier}
                  className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4"
                >
                  <div className="flex items-center gap-2 font-display text-base font-bold text-[#09142B]">
                    <Layers className="w-4 h-4 text-[#2563EB]" />
                    Add Ticket Type
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Ticket Category</label>
                    <select
                      value={newTierName}
                      onChange={(e) => setNewTierName(e.target.value as TicketTierName)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                    >
                      {TIER_NAMES.map((tn) => (
                        <option key={tn} value={tn}>
                          {tn}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Price (USD) <RequiredMark />
                      </label>
                      <div className="relative">
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          required
                          value={Number.isNaN(newTierPrice) ? '' : newTierPrice}
                          onChange={(e) =>
                            setNewTierPrice(e.target.value === '' ? Number.NaN : Number(e.target.value))
                          }
                          className={getValidatedInputClass(
                            addTierPriceVal,
                            'w-full px-3 py-2 text-sm font-mono border rounded-lg focus:outline-none transition-colors'
                          )}
                        />
                        <FieldStatusIcon validation={addTierPriceVal} />
                      </div>
                      <FieldErrorText validation={addTierPriceVal} />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Quantity <RequiredMark />
                      </label>
                      <div className="relative">
                        <input
                          type="number"
                          min={1}
                          step={1}
                          required
                          value={Number.isNaN(newTierQty) ? '' : newTierQty}
                          onChange={(e) =>
                            setNewTierQty(e.target.value === '' ? Number.NaN : Math.floor(Number(e.target.value)))
                          }
                          className={getValidatedInputClass(
                            addTierQtyVal,
                            'w-full px-3 py-2 text-sm font-mono border rounded-lg focus:outline-none transition-colors'
                          )}
                        />
                        <FieldStatusIcon validation={addTierQtyVal} />
                      </div>
                      <FieldErrorText validation={addTierQtyVal} />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Included Access & Perks</label>
                    <div className="relative">
                      <input
                        value={newTierPerks}
                        onChange={(e) => setNewTierPerks(e.target.value)}
                        placeholder="e.g. Priority Gate Entry + Lounge Access"
                        className={getValidatedInputClass(addTierPerksVal)}
                      />
                      <FieldStatusIcon validation={addTierPerksVal} />
                    </div>
                    <FieldErrorText validation={addTierPerksVal} />
                  </div>

                  <button
                    type="submit"
                    disabled={inventorySaving || !isAddInventoryValid}
                    className="w-full py-2.5 bg-[#2563EB] hover:bg-blue-700 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    {inventorySaving ? 'Saving Inventory...' : 'Add Ticket Type'}
                  </button>
                </form>

                {/* Existing Ticket Inventory Table / Cards */}
                <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <h3 className="font-display text-base font-bold text-[#09142B]">
                      Ticket Inventory ({inventoryTiers.length} tiers)
                    </h3>
                    <span className="text-xs text-slate-500 truncate max-w-[240px]">
                      {selectedInventoryEvent.title}
                    </span>
                  </div>

                  {inventoryLoading ? (
                    <p className="text-sm text-slate-500">Loading ticket inventory...</p>
                  ) : inventoryTiers.length === 0 ? (
                    <p className="text-sm text-slate-500">
                      No ticket types found for this event yet. Add your first ticket tier on the left.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {inventoryTiers.map((tier) => {
                        const remaining = Math.max(0, tier.quantity - tier.sold);
                        const isEditing = editingTierId === tier.id;
                        return (
                          <div key={tier.id} className="p-4 border border-slate-200 rounded-lg space-y-3">
                            {isEditing ? (() => {
                              const editTierPriceVal = validatePriceValue(editTierPrice, 'Price');
                              const editTierQtyVal = validateQuantityValue(
                                editTierQty,
                                Math.max(1, tier.sold),
                                1000000,
                                'Quantity'
                              );
                              const editTierPerksVal = validateOptionalText(editTierPerks, 'Included perks', 300, 1);
                              const isEditTierValid =
                                editTierPriceVal.valid && editTierQtyVal.valid && editTierPerksVal.valid;
                              return (
                                <div className="space-y-3 text-xs">
                                  <div className="grid sm:grid-cols-3 gap-2">
                                    <select
                                      value={editTierName}
                                      onChange={(e) => setEditTierName(e.target.value as TicketTierName)}
                                      className="px-2.5 py-1.5 border border-emerald-500 rounded-md focus:outline-none"
                                    >
                                      {TIER_NAMES.map((tn) => (
                                        <option key={tn} value={tn}>
                                          {tn}
                                        </option>
                                      ))}
                                    </select>
                                    <div>
                                      <div className="relative">
                                        <input
                                          type="number"
                                          min={0}
                                          step="0.01"
                                          value={Number.isNaN(editTierPrice) ? '' : editTierPrice}
                                          onChange={(e) =>
                                            setEditTierPrice(e.target.value === '' ? Number.NaN : Number(e.target.value))
                                          }
                                          placeholder="Price USD"
                                          className={getValidatedInputClass(
                                            editTierPriceVal,
                                            'w-full px-2.5 py-1.5 font-mono border rounded-md focus:outline-none transition-colors'
                                          )}
                                        />
                                        <FieldStatusIcon validation={editTierPriceVal} />
                                      </div>
                                      <FieldErrorText validation={editTierPriceVal} />
                                    </div>
                                    <div>
                                      <div className="relative">
                                        <input
                                          type="number"
                                          min={Math.max(1, tier.sold)}
                                          step={1}
                                          value={Number.isNaN(editTierQty) ? '' : editTierQty}
                                          onChange={(e) =>
                                            setEditTierQty(
                                              e.target.value === '' ? Number.NaN : Math.floor(Number(e.target.value))
                                            )
                                          }
                                          placeholder="Quantity"
                                          className={getValidatedInputClass(
                                            editTierQtyVal,
                                            'w-full px-2.5 py-1.5 font-mono border rounded-md focus:outline-none transition-colors'
                                          )}
                                        />
                                        <FieldStatusIcon validation={editTierQtyVal} />
                                      </div>
                                      <FieldErrorText validation={editTierQtyVal} />
                                    </div>
                                  </div>
                                  <div>
                                    <div className="relative">
                                      <input
                                        value={editTierPerks}
                                        onChange={(e) => setEditTierPerks(e.target.value)}
                                        placeholder="Included perks"
                                        className={getValidatedInputClass(
                                          editTierPerksVal,
                                          'w-full px-2.5 py-1.5 border rounded-md focus:outline-none transition-colors'
                                        )}
                                      />
                                      <FieldStatusIcon validation={editTierPerksVal} />
                                    </div>
                                    <FieldErrorText validation={editTierPerksVal} />
                                  </div>
                                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                                    <span>Already sold: {tier.sold.toLocaleString()} (minimum quantity)</span>
                                    <div className="flex gap-2">
                                      <button
                                        type="button"
                                        onClick={() => setEditingTierId(null)}
                                        className="px-3 py-1 border border-slate-200 rounded-md cursor-pointer"
                                      >
                                        Cancel
                                      </button>
                                      <button
                                        type="button"
                                        disabled={inventorySaving || !isEditTierValid}
                                        onClick={() => handleSaveInventoryTier(tier)}
                                        className="px-3 py-1 bg-[#2563EB] hover:bg-blue-700 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed text-white font-semibold rounded-md cursor-pointer"
                                      >
                                        {inventorySaving ? 'Saving...' : 'Save Tier'}
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              );
                            })() : (
                              <>
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div>
                                    <div className="flex items-center gap-2">
                                      <span className="font-bold text-sm text-[#09142B]">{tier.name}</span>
                                      <span
                                        className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                                          remaining === 0
                                            ? 'bg-red-50 text-red-700'
                                            : remaining <= 10
                                              ? 'bg-amber-50 text-amber-800'
                                              : 'bg-emerald-50 text-emerald-700'
                                        }`}
                                      >
                                        {remaining === 0 ? 'Sold Out' : `${remaining.toLocaleString()} available`}
                                      </span>
                                    </div>
                                    <div className="text-xs text-slate-500 mt-0.5">
                                      {tier.perks || 'Standard event admission'}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-3 text-xs">
                                    <button
                                      type="button"
                                      onClick={() => startEditInventoryTier(tier)}
                                      className="inline-flex items-center gap-1 font-semibold text-[#2563EB] hover:underline cursor-pointer"
                                    >
                                      <Edit3 className="w-3 h-3" />
                                      Edit
                                    </button>
                                    <button
                                      type="button"
                                      disabled={inventorySaving || tier.sold > 0 || inventoryTiers.length <= 1}
                                      title={
                                        tier.sold > 0
                                          ? 'Cannot delete a tier with sold tickets'
                                          : inventoryTiers.length <= 1
                                            ? 'Keep at least one ticket tier on an event'
                                            : 'Delete ticket type'
                                      }
                                      onClick={() => handleDeleteInventoryTier(tier)}
                                      className="inline-flex items-center gap-1 font-semibold text-red-600 hover:underline disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                      Delete
                                    </button>
                                  </div>
                                </div>
                                <div className="grid grid-cols-4 gap-2 pt-2 border-t border-slate-100 text-xs font-mono tabular-nums">
                                  <div>
                                    <span className="block text-[11px] font-sans text-slate-500">Price</span>
                                    <span className="font-bold text-[#09142B]">
                                      {tier.price === 0 ? 'Free' : `$${tier.price.toFixed(2)}`}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="block text-[11px] font-sans text-slate-500">Total Qty</span>
                                    <span className="font-semibold text-[#09142B]">{tier.quantity.toLocaleString()}</span>
                                  </div>
                                  <div>
                                    <span className="block text-[11px] font-sans text-slate-500">Sold</span>
                                    <span className="font-semibold text-[#2563EB]">{tier.sold.toLocaleString()}</span>
                                  </div>
                                  <div>
                                    <span className="block text-[11px] font-sans text-slate-500">Remaining</span>
                                    <span className="font-semibold text-emerald-700">{remaining.toLocaleString()}</span>
                                  </div>
                                </div>
                              </>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'rules' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex-1 min-w-[240px]">
              <label className="block text-xs font-semibold text-slate-600 mb-1">Select Event to Configure Rules</label>
              <select
                value={selectedRuleEventId}
                onChange={(e) => setSelectedRuleEventId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              >
                {manageableEvents.map((evt) => (
                  <option key={evt.id} value={evt.id}>
                    {evt.title} ({evt.city}, {evt.country})
                  </option>
                ))}
              </select>
            </div>
            {selectedRuleEvent && (
              <button
                type="button"
                onClick={handleLoadDefaultRules}
                className="px-4 py-2 text-xs font-semibold bg-[#09142B] text-white rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                {t(language, 'loadDefaultRules')}
              </button>
            )}
          </div>

          <div className="grid lg:grid-cols-12 gap-6 items-start">
            {/* Add Rule Form */}
            <form onSubmit={handleCreateRule} className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex items-center gap-2 font-display text-base font-bold text-[#09142B]">
                <ShieldCheck className="w-4 h-4 text-[#2563EB]" />
                {t(language, 'addRule')}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Policy Category</label>
                <select
                  value={newRuleCat}
                  onChange={(e) => setNewRuleCat(e.target.value as EventRuleCategory)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                >
                  {RULE_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {getRuleCategoryLabel(cat, language)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Rule Title <RequiredMark />
                </label>
                <div className="relative">
                  <input
                    required
                    value={newRuleTitle}
                    onChange={(e) => setNewRuleTitle(e.target.value)}
                    placeholder="e.g. Gate ID Check & Dress Code"
                    className={getValidatedInputClass(newRuleTitleVal)}
                  />
                  <FieldStatusIcon validation={newRuleTitleVal} />
                </div>
                <FieldErrorText validation={newRuleTitleVal} />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Rule Description <RequiredMark />
                </label>
                <div className="relative">
                  <textarea
                    required
                    rows={3}
                    value={newRuleDesc}
                    onChange={(e) => setNewRuleDesc(e.target.value)}
                    placeholder="Explain entry requirement, transfer restriction, refund terms, or safety rules..."
                    className={getValidatedInputClass(newRuleDescVal)}
                  />
                  <FieldStatusIcon validation={newRuleDescVal} multiline />
                </div>
                <FieldErrorText validation={newRuleDescVal} />
              </div>

              {newRuleCat === 'age_restriction' && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Minimum Age (0 = All Ages) <RequiredMark />
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      min={0}
                      max={99}
                      value={Number.isNaN(newRuleMinAge) ? '' : newRuleMinAge}
                      onChange={(e) =>
                        setNewRuleMinAge(e.target.value === '' ? Number.NaN : Math.floor(Number(e.target.value)))
                      }
                      className={getValidatedInputClass(
                        newRuleMinAgeVal,
                        'w-full px-3 py-2 text-sm font-mono border rounded-lg focus:outline-none transition-colors'
                      )}
                    />
                    <FieldStatusIcon validation={newRuleMinAgeVal} />
                  </div>
                  <FieldErrorText validation={newRuleMinAgeVal} />
                </div>
              )}

              {newRuleCat === 'ticket_transfer' && (
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newRuleTransferAllowed}
                    onChange={(e) => setNewRuleTransferAllowed(e.target.checked)}
                    className="w-4 h-4 accent-[#2563EB]"
                  />
                  <span>{t(language, 'transferAllowedYes')}</span>
                </label>
              )}

              {newRuleCat === 'prohibited_safety' && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    {t(language, 'prohibitedItemsLabel')} (comma-separated)
                  </label>
                  <input
                    value={newRuleProhibited}
                    onChange={(e) => setNewRuleProhibited(e.target.value)}
                    placeholder="Glass bottles, Drones, Laser pointers, Outside alcohol"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 items-start">
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer pt-5">
                  <input
                    type="checkbox"
                    checked={newRuleMandatory}
                    onChange={(e) => setNewRuleMandatory(e.target.checked)}
                    className="w-4 h-4 accent-[#2563EB]"
                  />
                  <span>{t(language, 'mandatoryRule')}</span>
                </label>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-0.5">Order</label>
                  <div className="relative">
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      value={Number.isNaN(newRuleSort) ? '' : newRuleSort}
                      onChange={(e) =>
                        setNewRuleSort(e.target.value === '' ? Number.NaN : Math.floor(Number(e.target.value)))
                      }
                      className={getValidatedInputClass(
                        newRuleSortVal,
                        'w-full px-2.5 py-1.5 text-xs font-mono border rounded-lg focus:outline-none transition-colors'
                      )}
                    />
                    <FieldStatusIcon validation={newRuleSortVal} />
                  </div>
                  <FieldErrorText validation={newRuleSortVal} />
                </div>
              </div>

              <button
                type="submit"
                disabled={!isCreateRuleValid}
                className="w-full py-2.5 bg-[#2563EB] hover:bg-blue-700 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                {t(language, 'addRule')}
              </button>
            </form>

            {/* Saved Rules CRUD List */}
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="font-display text-base font-bold text-[#09142B]">
                  Saved Rules ({eventRulesList.length})
                </h3>
                <span className="text-xs text-slate-500">{selectedRuleEvent?.title}</span>
              </div>

              {eventRulesList.length === 0 ? (
                <p className="text-sm text-slate-500">
                  No rules configured yet for this event. Add a rule on the left or click "{t(language, 'loadDefaultRules')}".
                </p>
              ) : (
                <div className="space-y-3">
                  {eventRulesList.map((r) => (
                    <div key={r.id} className="p-4 border border-slate-200 rounded-lg space-y-2.5">
                      {editingRuleId === r.id ? (() => {
                        const editRuleTitleVal = validateRequiredText(editRuleTitle, 'Rule title', 2, 140);
                        const editRuleDescVal = validateRequiredText(editRuleDesc, 'Rule description', 5, 1500);
                        const editRuleMinAgeVal = validateNumberRange(editRuleMinAge, 0, 99, 'Minimum age');
                        const isEditRuleValid =
                          editRuleTitleVal.valid &&
                          editRuleDescVal.valid &&
                          (editRuleCat !== 'age_restriction' || editRuleMinAgeVal.valid);
                        return (
                          <div className="space-y-3 text-xs">
                            <div className="grid sm:grid-cols-2 gap-2">
                              <select
                                value={editRuleCat}
                                onChange={(e) => setEditRuleCat(e.target.value as EventRuleCategory)}
                                className="px-2.5 py-1.5 border border-emerald-500 rounded-md focus:outline-none"
                              >
                                {RULE_CATEGORIES.map((cat) => (
                                  <option key={cat} value={cat}>
                                    {getRuleCategoryLabel(cat, language)}
                                  </option>
                                ))}
                              </select>
                              <div>
                                <div className="relative">
                                  <input
                                    value={editRuleTitle}
                                    onChange={(e) => setEditRuleTitle(e.target.value)}
                                    className={getValidatedInputClass(
                                      editRuleTitleVal,
                                      'w-full px-2.5 py-1.5 border rounded-md font-semibold focus:outline-none transition-colors'
                                    )}
                                  />
                                  <FieldStatusIcon validation={editRuleTitleVal} />
                                </div>
                                <FieldErrorText validation={editRuleTitleVal} />
                              </div>
                            </div>
                            <div>
                              <div className="relative">
                                <textarea
                                  rows={2}
                                  value={editRuleDesc}
                                  onChange={(e) => setEditRuleDesc(e.target.value)}
                                  className={getValidatedInputClass(
                                    editRuleDescVal,
                                    'w-full px-2.5 py-1.5 border rounded-md focus:outline-none transition-colors'
                                  )}
                                />
                                <FieldStatusIcon validation={editRuleDescVal} multiline />
                              </div>
                              <FieldErrorText validation={editRuleDescVal} />
                            </div>
                            {editRuleCat === 'age_restriction' && (
                              <div>
                                <div className="relative">
                                  <input
                                    type="number"
                                    min={0}
                                    max={99}
                                    value={Number.isNaN(editRuleMinAge) ? '' : editRuleMinAge}
                                    onChange={(e) =>
                                      setEditRuleMinAge(
                                        e.target.value === '' ? Number.NaN : Math.floor(Number(e.target.value))
                                      )
                                    }
                                    placeholder="Minimum age"
                                    className={getValidatedInputClass(
                                      editRuleMinAgeVal,
                                      'w-full px-2.5 py-1.5 font-mono border rounded-md focus:outline-none transition-colors'
                                    )}
                                  />
                                  <FieldStatusIcon validation={editRuleMinAgeVal} />
                                </div>
                                <FieldErrorText validation={editRuleMinAgeVal} />
                              </div>
                            )}
                            {editRuleCat === 'ticket_transfer' && (
                              <label className="flex items-center gap-2 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={editRuleTransfer}
                                  onChange={(e) => setEditRuleTransfer(e.target.checked)}
                                />
                                <span>{t(language, 'transferAllowedYes')}</span>
                              </label>
                            )}
                            {editRuleCat === 'prohibited_safety' && (
                              <input
                                value={editRuleProhibited}
                                onChange={(e) => setEditRuleProhibited(e.target.value)}
                                placeholder="Prohibited items comma-separated"
                                className="w-full px-2.5 py-1.5 border border-slate-200 rounded-md"
                              />
                            )}
                            <div className="flex items-center justify-between">
                              <label className="flex items-center gap-2 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={editRuleMandatory}
                                  onChange={(e) => setEditRuleMandatory(e.target.checked)}
                                />
                                <span>{t(language, 'mandatoryRule')}</span>
                              </label>
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  onClick={() => setEditingRuleId(null)}
                                  className="px-3 py-1 border border-slate-200 rounded-md cursor-pointer"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={!isEditRuleValid}
                                  onClick={() => handleSaveRuleEdit(r.id)}
                                  className="px-3 py-1 bg-[#2563EB] hover:bg-blue-700 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed text-white font-semibold rounded-md cursor-pointer"
                                >
                                  Save
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })() : (
                        <>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-xs">
                              <span className="font-mono text-slate-400">#{r.sortOrder}</span>
                              <span className="font-semibold text-[#2563EB]">
                                {getRuleCategoryLabel(r.category, language)}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-bold text-[#09142B] text-sm">{r.title}</span>
                            </div>
                            <div className="flex items-center gap-3 text-xs">
                              <button
                                type="button"
                                onClick={() => startEditRule(r)}
                                className="inline-flex items-center gap-1 font-semibold text-[#2563EB] hover:underline cursor-pointer"
                              >
                                <Edit3 className="w-3 h-3" />
                                {t(language, 'editRule')}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteRule(r.id)}
                                className="inline-flex items-center gap-1 font-semibold text-red-600 hover:underline cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                                {t(language, 'deleteRule')}
                              </button>
                            </div>
                          </div>
                          <p className="text-xs text-slate-600 leading-relaxed">{r.description}</p>
                          {(typeof r.minimumAge === 'number' || typeof r.transferAllowed === 'boolean' || (r.prohibitedItems && r.prohibitedItems.length > 0)) && (
                            <div className="flex flex-wrap gap-3 text-[11px] text-slate-500 pt-1">
                              {typeof r.minimumAge === 'number' && (
                                <span className="font-mono">Age: {r.minimumAge > 0 ? `${r.minimumAge}+` : 'All Ages'}</span>
                              )}
                              {typeof r.transferAllowed === 'boolean' && (
                                <span>{r.transferAllowed ? t(language, 'transferAllowedYes') : t(language, 'transferAllowedNo')}</span>
                              )}
                              {r.prohibitedItems && r.prohibitedItems.length > 0 && (
                                <span>{r.prohibitedItems.join(' · ')}</span>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {selectedRuleEvent && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
                Live Customer View Preview
              </div>
              <EventRulesSection
                rules={eventRulesList}
                minimumAge={selectedRuleEvent.minimumAge}
                ageRestrictionNote={selectedRuleEvent.ageRestrictionNote}
              />
            </div>
          )}
        </div>
      )}

      {tab === 'reports' && (
        <SalesReportPanel
          title="Organizer Daily & Monthly Sales Reports"
          subtitle="Track ticket velocity, gross revenue, platform deductions, seller commissions, and net organizer earnings."
          bookings={bookings}
          events={events}
          selectedCurrency={selectedCurrency}
          currencies={currencies}
          modeContext="organizer"
        />
      )}

      {tab === 'players' && (
        <div className="space-y-6">
          <TournamentOpsPanel
            events={manageableEvents}
            teams={tournamentTeams}
            matches={tournamentMatches}
            onStatusMsg={setStatusMsg}
            onErrorMsg={setErrorMsg}
            onChanged={() => {
              triggerRefresh();
              loadAll();
            }}
          />

          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <div className="p-4 border-b border-slate-200">
              <h3 className="font-display text-base font-bold text-[#09142B]">
                Individual Player Registrations ({players.length})
              </h3>
              <p className="text-xs text-slate-500">
                Confirm, check in, or manage solo competitor entries for your tournaments.
              </p>
            </div>
            <table className="w-full text-xs text-start">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-3 px-4 font-semibold text-start">Player / Tag</th>
                  <th className="py-3 px-4 font-semibold text-start">Team & Division</th>
                  <th className="py-3 px-4 font-semibold text-start">Event</th>
                  <th className="py-3 px-4 font-semibold text-start">Match Slot</th>
                  <th className="py-3 px-4 font-semibold text-start">Status</th>
                  <th className="py-3 px-4 font-semibold text-end">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {players.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      No individual player registrations for your events yet.
                    </td>
                  </tr>
                ) : (
                  players.map((pl) => {
                    const evt = manageableEvents.find((e) => e.id === pl.eventId);
                    return (
                      <tr key={pl.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4 font-mono font-bold text-[#09142B]">{pl.gamerOrPlayerTag}</td>
                        <td className="py-3 px-4 text-slate-600">
                          {pl.teamName || 'Solo'} · {pl.division || 'Open'}
                        </td>
                        <td className="py-3 px-4 font-medium">{evt?.title || pl.eventId}</td>
                        <td className="py-3 px-4 font-mono text-slate-600">{pl.matchSlot || 'Unassigned'}</td>
                        <td className="py-3 px-4 uppercase font-semibold">{pl.status}</td>
                        <td className="py-3 px-4 text-end space-x-1.5 whitespace-nowrap">
                          {pl.status === 'pending' && (
                            <button
                              type="button"
                              onClick={async () => {
                                setErrorMsg('');
                                try {
                                  await updatePlayerRegistrationStatus(
                                    pl.id,
                                    'confirmed',
                                    pl.matchSlot && pl.matchSlot !== 'Bracket Pending Assignment'
                                      ? pl.matchSlot
                                      : 'Bracket Confirmed'
                                  );
                                  setStatusMsg(`Confirmed ${pl.gamerOrPlayerTag}.`);
                                  await loadAll();
                                } catch (err) {
                                  setErrorMsg(extractReadableError(err));
                                }
                              }}
                              className="px-2.5 py-1 bg-[#2563EB] text-white rounded font-semibold cursor-pointer"
                            >
                              Confirm
                            </button>
                          )}
                          {pl.status !== 'checked_in' && pl.status !== 'disqualified' && (
                            <button
                              type="button"
                              onClick={async () => {
                                setErrorMsg('');
                                try {
                                  await updatePlayerRegistrationStatus(
                                    pl.id,
                                    'checked_in',
                                    pl.matchSlot && pl.matchSlot !== 'Bracket Pending Assignment'
                                      ? pl.matchSlot
                                      : 'Venue Checked In'
                                  );
                                  setStatusMsg(`Checked in ${pl.gamerOrPlayerTag}.`);
                                  await loadAll();
                                } catch (err) {
                                  setErrorMsg(extractReadableError(err));
                                }
                              }}
                              className="px-2.5 py-1 bg-emerald-700 text-white rounded font-semibold cursor-pointer"
                            >
                              Check In
                            </button>
                          )}
                          {pl.status !== 'disqualified' && (
                            <button
                              type="button"
                              onClick={async () => {
                                setErrorMsg('');
                                try {
                                  await updatePlayerRegistrationStatus(pl.id, 'disqualified', 'Disqualified');
                                  setStatusMsg(`Updated ${pl.gamerOrPlayerTag} to disqualified.`);
                                  await loadAll();
                                } catch (err) {
                                  setErrorMsg(extractReadableError(err));
                                }
                              }}
                              className="px-2.5 py-1 bg-amber-600 text-white rounded font-semibold cursor-pointer"
                            >
                              Disqualify
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'create' && (
        <form onSubmit={handleCreateEvent} className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <h2 className="font-display text-lg font-bold text-[#09142B]">Launch New International Event</h2>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Event Name <RequiredMark />
              </label>
              <div className="relative">
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="International Premier Cup 2027"
                  className={getValidatedInputClass(createTitleVal)}
                />
                <FieldStatusIcon validation={createTitleVal} />
              </div>
              <FieldErrorText validation={createTitleVal} />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Short Tagline / Summary</label>
              <div className="relative">
                <input
                  value={shortDescription}
                  onChange={(e) => setShortDescription(e.target.value)}
                  placeholder="One-line highlight shown on marketplace cards and search results"
                  className={getValidatedInputClass(createShortDescVal)}
                />
                <FieldStatusIcon validation={createShortDescVal} />
              </div>
              <FieldErrorText validation={createShortDescVal} />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Primary Poster Visual</label>
              <select
                value={posterUrl}
                onChange={(e) => setPosterUrl(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-emerald-500 rounded-lg focus:outline-none"
              >
                {EVENT_GALLERY_PRESETS.map((preset) => (
                  <option key={preset.url} value={preset.url}>
                    {preset.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Category Group & Category</label>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={categoryGroup}
                  onChange={(e) => {
                    const grp = e.target.value as CategoryGroup;
                    setCategoryGroup(grp);
                    const first = EVENT_CATEGORIES.find((c) => c.group === grp);
                    const nextCat = first ? first.name : category;
                    if (first) setCategory(first.name);
                    setPosterUrl(getDefaultPosterForCategory(grp, nextCat));
                    setEventFormat(getSuggestedFormatForCategory(grp, nextCat));
                    setTournamentGameOrSport(nextCat);
                  }}
                  className="px-3 py-2 text-sm border border-emerald-500 rounded-lg focus:outline-none"
                >
                  {CATEGORY_GROUP_META.map((grp) => (
                    <option key={grp.id} value={grp.id}>
                      {grp.label}
                    </option>
                  ))}
                </select>
                <select
                  value={category}
                  onChange={(e) => {
                    const nextCat = e.target.value;
                    setCategory(nextCat);
                    setPosterUrl(getDefaultPosterForCategory(categoryGroup, nextCat));
                    setEventFormat(getSuggestedFormatForCategory(categoryGroup, nextCat));
                    setTournamentGameOrSport(nextCat);
                  }}
                  className="px-3 py-2 text-sm border border-emerald-500 rounded-lg focus:outline-none"
                >
                  {EVENT_CATEGORIES.filter((c) => c.group === categoryGroup).map((c) => (
                    <option key={c.id} value={c.name}>{c.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Event Format</label>
              <select
                value={eventFormat}
                onChange={(e) => setEventFormat(e.target.value as EventFormat)}
                className="w-full px-3 py-2 text-sm border border-emerald-500 rounded-lg focus:outline-none"
              >
                <option value="standard">Standard Event (Concert, Seminar, Show, Exhibition)</option>
                <option value="tournament">Tournament / Competition (Teams, Bracket, Prize Pool)</option>
                <option value="festival">Festival / Cultural Celebration (Performers, Stages, Passes)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Country <RequiredMark />
              </label>
              <select
                required
                value={country}
                onChange={(e) => {
                  const nextCountry = e.target.value;
                  countryTouchedRef.current = true;
                  setCountry(nextCountry);
                }}
                className={getValidatedInputClass(createCountryVal)}
              >
                <option value="">Select event country...</option>
                {countries.map((c) => (
                  <option key={c.id} value={c.id}>{c.name} ({c.id})</option>
                ))}
              </select>
              <FieldErrorText validation={createCountryVal} />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                City & Venue <RequiredMark />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <div className="relative">
                    <input
                      required
                      value={city}
                      onChange={(e) => {
                        cityTouchedRef.current = true;
                        setCity(e.target.value);
                      }}
                      placeholder="Enter event city (e.g. Faisalabad, Lahore, Dubai)"
                      className={getValidatedInputClass(createCityVal)}
                    />
                    <FieldStatusIcon validation={createCityVal} />
                  </div>
                  <FieldErrorText validation={createCityVal} />
                </div>
                <div>
                  <div className="relative">
                    <input
                      required
                      value={venue}
                      onChange={(e) => setVenue(e.target.value)}
                      placeholder="Stadium / Hall"
                      className={getValidatedInputClass(createVenueVal)}
                    />
                    <FieldStatusIcon validation={createVenueVal} />
                  </div>
                  <FieldErrorText validation={createVenueVal} />
                </div>
              </div>
              <p className="text-[11px] text-slate-500 mt-1">
                Location to save:{' '}
                <span className="font-semibold text-[#09142B]">
                  {city.trim() || 'City required'},{' '}
                  {country ? countries.find((c) => c.id === country)?.name || country : 'Country required'}
                </span>
              </p>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Date, Start Time & Doors Open <RequiredMark />
              </label>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <input
                    type="date"
                    value={eventDate}
                    onChange={(e) => setEventDate(e.target.value)}
                    className={getValidatedInputClass(
                      createEventDateVal,
                      'w-full px-2 py-2 text-xs border rounded-lg focus:outline-none transition-colors'
                    )}
                  />
                  <FieldErrorText validation={createEventDateVal} />
                </div>
                <div>
                  <input
                    type="time"
                    value={eventTime}
                    onChange={(e) => setEventTime(e.target.value)}
                    className={getValidatedInputClass(
                      createEventTimeVal,
                      'w-full px-2 py-2 text-xs border rounded-lg focus:outline-none transition-colors'
                    )}
                  />
                  <FieldErrorText validation={createEventTimeVal} />
                </div>
                <input type="time" value={doorsOpenTime} onChange={(e) => setDoorsOpenTime(e.target.value)} title="Doors open" className="px-2 py-2 text-xs border border-slate-200 rounded-lg" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Sale Window & Refund Policy <RequiredMark />
              </label>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <input
                    type="date"
                    value={saleStartDate}
                    onChange={(e) => setSaleStartDate(e.target.value)}
                    className={getValidatedInputClass(
                      createSaleStartVal,
                      'w-full px-2 py-2 text-xs border rounded-lg focus:outline-none transition-colors'
                    )}
                  />
                  <FieldErrorText validation={createSaleStartVal} />
                </div>
                <div>
                  <input
                    type="date"
                    value={saleEndDate}
                    onChange={(e) => setSaleEndDate(e.target.value)}
                    className={getValidatedInputClass(
                      createSaleEndVal,
                      'w-full px-2 py-2 text-xs border rounded-lg focus:outline-none transition-colors'
                    )}
                  />
                  <FieldErrorText validation={createSaleEndVal} />
                </div>
                <select value={refundPolicy} onChange={(e) => setRefundPolicy(e.target.value as EventItem['refundPolicy'])} className="px-2 py-2 text-xs border border-emerald-500 rounded-lg focus:outline-none">
                  <option value="flexible">Flexible</option>
                  <option value="moderate">Moderate</option>
                  <option value="strict">Strict</option>
                  <option value="no_refund">No Refund</option>
                </select>
              </div>
            </div>
          </div>

          {/* Gallery Images selector */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-600">Gallery Images (select up to 8)</label>
            <div className="flex flex-wrap gap-2">
              {EVENT_GALLERY_PRESETS.map((preset) => {
                const selected = selectedGalleryUrls.includes(preset.url);
                return (
                  <button
                    key={preset.url}
                    type="button"
                    onClick={() => toggleGalleryPreset(preset.url, selectedGalleryUrls, setSelectedGalleryUrls)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                      selected ? 'border-[#2563EB] bg-blue-50 text-[#09142B]' : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    {selected ? '✓ ' : '+ '}
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Rich Description Sections: Lineup, Highlights, Age & Contacts */}
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Participating Teams, Players or Performers (comma-separated)
              </label>
              <input
                value={teamsInput}
                onChange={(e) => setTeamsInput(e.target.value)}
                placeholder="e.g. Lahore Falcons, London Royals, Team Apex"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Event Highlights & Special Attractions (comma-separated)
              </label>
              <input
                value={highlightsInput}
                onChange={(e) => setHighlightsInput(e.target.value)}
                placeholder="e.g. Opening Drone Show, VIP Lounge Dining, Meet & Greet"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Age Restriction & Gate Note</label>
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={minimumAge}
                  onChange={(e) => setMinimumAge(Number(e.target.value))}
                  className="px-2.5 py-2 text-xs border border-emerald-500 rounded-lg focus:outline-none"
                >
                  <option value={0}>All Ages (0+)</option>
                  <option value={12}>12+</option>
                  <option value={14}>14+</option>
                  <option value={16}>16+</option>
                  <option value={18}>18+</option>
                  <option value={21}>21+</option>
                </select>
                <input
                  value={ageRestrictionNote}
                  onChange={(e) => setAgeRestrictionNote(e.target.value)}
                  placeholder="ID or guardian supervision note"
                  className="col-span-2 px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Organizer Contact Info (Email <RequiredMark />, Phone, Website)
              </label>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <div className="relative">
                    <input
                      type="email"
                      required
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                      placeholder="Support email *"
                      className={getValidatedInputClass(
                        createEmailVal,
                        'w-full px-2.5 py-2 text-xs border rounded-lg focus:outline-none transition-colors'
                      )}
                    />
                    <FieldStatusIcon validation={createEmailVal} />
                  </div>
                  <FieldErrorText validation={createEmailVal} />
                </div>
                <div>
                  <div className="relative">
                    <input
                      type="tel"
                      value={contactPhone}
                      onChange={(e) => setContactPhone(e.target.value)}
                      placeholder="+1 555 0100"
                      className={getValidatedInputClass(
                        createPhoneVal,
                        'w-full px-2.5 py-2 text-xs border rounded-lg focus:outline-none transition-colors'
                      )}
                    />
                    <FieldStatusIcon validation={createPhoneVal} />
                  </div>
                  <FieldErrorText validation={createPhoneVal} />
                </div>
                <div>
                  <div className="relative">
                    <input
                      value={contactWebsite}
                      onChange={(e) => setContactWebsite(e.target.value)}
                      placeholder="https://..."
                      className={getValidatedInputClass(
                        createWebsiteVal,
                        'w-full px-2.5 py-2 text-xs border rounded-lg focus:outline-none transition-colors'
                      )}
                    />
                    <FieldStatusIcon validation={createWebsiteVal} />
                  </div>
                  <FieldErrorText validation={createWebsiteVal} />
                </div>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Full Event Information & Description <RequiredMark />
            </label>
            <div className="relative">
              <textarea
                required
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe full schedule, seating sections, tournament format, attractions, and venue directions..."
                className={getValidatedInputClass(createDescVal)}
              />
              <FieldStatusIcon validation={createDescVal} multiline />
            </div>
            <FieldErrorText validation={createDescVal} />
          </div>

          {/* Tournament-Specific Details */}
          {eventFormat === 'tournament' && (
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-[#09142B]">
                  Tournament Details (Bracket, Schedule, Prize Pool & Entry Fees)
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setTiers([
                      { name: 'Player Entry', price: 25, quantity: 128, perks: 'Solo Competitor Slot + Player Badge' },
                      { name: 'Team Registration', price: 100, quantity: 32, perks: 'Full Squad Bracket Entry (up to 5)' },
                      { name: 'General Admission', price: 15, quantity: 500, perks: 'Spectator Seating Pass' },
                      { name: 'VIP', price: 65, quantity: 100, perks: 'Stage-Front VIP Lounge' },
                    ])
                  }
                  className="text-xs font-semibold text-[#2563EB] hover:underline cursor-pointer"
                >
                  Load Tournament Ticket Tiers
                </button>
              </div>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Tournament Name</label>
                  <input
                    value={tournamentName}
                    onChange={(e) => setTournamentName(e.target.value)}
                    placeholder="Defaults to Event Title if blank"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md bg-white"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Game or Sport</label>
                  <input
                    value={tournamentGameOrSport}
                    onChange={(e) => setTournamentGameOrSport(e.target.value)}
                    placeholder="e.g. Cricket T20, Valorant, PUBG Mobile"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md bg-white"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Registration Deadline</label>
                  <input
                    type="date"
                    value={tournamentRegDeadline}
                    onChange={(e) => setTournamentRegDeadline(e.target.value)}
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md bg-white"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Prize Pool</label>
                  <input
                    value={tournamentPrizePool}
                    onChange={(e) => setTournamentPrizePool(e.target.value)}
                    placeholder="e.g. $50,000 USD + Trophy"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md bg-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-medium text-slate-600 mb-1">Registration & Entry Fees Summary</label>
                  <input
                    value={tournamentEntryFeeNote}
                    onChange={(e) => setTournamentEntryFeeNote(e.target.value)}
                    placeholder="e.g. $25 Solo Player Entry · $100 Team Slot · Spectator Passes from $15"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md bg-white"
                  />
                </div>
              </div>
              <div className="grid sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Match Schedule</label>
                  <textarea
                    rows={2}
                    value={tournamentMatchSchedule}
                    onChange={(e) => setTournamentMatchSchedule(e.target.value)}
                    placeholder="Group stage qualifiers Day 1, Semi-finals & Grand Final timing..."
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md bg-white"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Tournament Rules & Bracket Format</label>
                  <textarea
                    rows={2}
                    value={tournamentRulesSummary}
                    onChange={(e) => setTournamentRulesSummary(e.target.value)}
                    placeholder="Double elimination Bo3, check-in 60m prior, anti-cheat & roster lock..."
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md bg-white"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Festival-Specific Details */}
          {eventFormat === 'festival' && (
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-[#09142B]">
                  Festival Program (Name, Type, Performers & Stage Schedule)
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setTiers([
                      { name: 'General Admission', price: 35, quantity: 1000, perks: 'Full Grounds & Main Stage Access' },
                      { name: 'VIP', price: 110, quantity: 250, perks: 'VIP Viewing Deck, Fast-Track Gate & Lounge' },
                      { name: 'Backstage', price: 240, quantity: 50, perks: 'Backstage Hospitality & Artist Meet Zone' },
                    ])
                  }
                  className="text-xs font-semibold text-[#2563EB] hover:underline cursor-pointer"
                >
                  Load Festival VIP & GA Tiers
                </button>
              </div>
              <div className="grid sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Festival Name</label>
                  <input
                    value={festivalName}
                    onChange={(e) => setFestivalName(e.target.value)}
                    placeholder="Defaults to Event Title if blank"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md bg-white"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Festival Type</label>
                  <input
                    value={festivalType}
                    onChange={(e) => setFestivalType(e.target.value)}
                    placeholder="e.g. Sufi & Qawwali Night, Eid Cultural Gala, Food & BBQ Expo"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md bg-white"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Performers / Featured Artists (comma-separated)</label>
                  <input
                    value={festivalPerformersInput}
                    onChange={(e) => setFestivalPerformersInput(e.target.value)}
                    placeholder="e.g. Rahat Fateh Ali Khan, Atif Aslam, Ensemble Orchestra"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md bg-white"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Festival Stage & Set Schedule</label>
                  <input
                    value={festivalScheduleSummary}
                    onChange={(e) => setFestivalScheduleSummary(e.target.value)}
                    placeholder="Gates 17:00 · Acoustic Set 18:30 · Headliner 21:00"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md bg-white"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Initial Policy Options attached automatically */}
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3">
            <div className="text-xs font-bold text-[#09142B]">Initial Event Rules & Safety Policies (5-Category Ruleset)</div>
            <div className="grid sm:grid-cols-2 gap-3 items-center text-xs">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={transferAllowedInit}
                  onChange={(e) => setTransferAllowedInit(e.target.checked)}
                  className="w-4 h-4 accent-[#2563EB]"
                />
                <span>{t(language, 'transferAllowedYes')}</span>
              </label>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">Prohibited Items (comma-separated)</label>
                <input
                  value={prohibitedItemsInit}
                  onChange={(e) => setProhibitedItemsInit(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                />
              </div>
            </div>
          </div>

          <div className="space-y-3 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#09142B]">
                  Ticket Tiers & Initial Inventory <RequiredMark />
                </h3>
                <p className="text-xs text-slate-500 font-mono tabular-nums">
                  Total capacity: {tiers.reduce((s, tItem) => s + (Number.isFinite(tItem.quantity) ? tItem.quantity : 0), 0).toLocaleString()} tickets · Starting from $
                  {tiers.length > 0 ? Math.min(...tiers.map((tItem) => (Number.isFinite(tItem.price) ? tItem.price : 0))).toFixed(2) : '0.00'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTiers([...tiers, { name: 'VIP', price: 90, quantity: 100, perks: 'VIP Hospitality' }])}
                className="text-xs font-semibold text-[#2563EB] hover:underline cursor-pointer"
              >
                + Add Tier
              </button>
            </div>
            {tiers.map((tier, idx) => {
              const tv = createTierValidators[idx];
              return (
                <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 bg-slate-50 p-3 rounded-lg border border-slate-200 items-start">
                  <select
                    value={tier.name}
                    onChange={(e) => {
                      const next = [...tiers];
                      next[idx].name = e.target.value as TicketTierName;
                      setTiers(next);
                    }}
                    className="sm:col-span-3 px-2.5 py-1.5 text-xs border border-emerald-500 rounded-md bg-white focus:outline-none"
                  >
                    {TIER_NAMES.map((tn) => (
                      <option key={tn} value={tn}>{tn}</option>
                    ))}
                  </select>
                  <div className="sm:col-span-2">
                    <div className="relative">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={Number.isNaN(tier.price) ? '' : tier.price}
                        onChange={(e) => {
                          const next = [...tiers];
                          next[idx].price = e.target.value === '' ? Number.NaN : Number(e.target.value);
                          setTiers(next);
                        }}
                        placeholder="Price USD *"
                        className={getValidatedInputClass(
                          tv.price,
                          'w-full px-2.5 py-1.5 text-xs font-mono border rounded-md bg-white focus:outline-none transition-colors'
                        )}
                      />
                      <FieldStatusIcon validation={tv.price} />
                    </div>
                    <FieldErrorText validation={tv.price} />
                  </div>
                  <div className="sm:col-span-2">
                    <div className="relative">
                      <input
                        type="number"
                        min={1}
                        step={1}
                        value={Number.isNaN(tier.quantity) ? '' : tier.quantity}
                        onChange={(e) => {
                          const next = [...tiers];
                          next[idx].quantity = e.target.value === '' ? Number.NaN : Math.floor(Number(e.target.value));
                          setTiers(next);
                        }}
                        placeholder="Quantity *"
                        className={getValidatedInputClass(
                          tv.quantity,
                          'w-full px-2.5 py-1.5 text-xs font-mono border rounded-md bg-white focus:outline-none transition-colors'
                        )}
                      />
                      <FieldStatusIcon validation={tv.quantity} />
                    </div>
                    <FieldErrorText validation={tv.quantity} />
                  </div>
                  <div className="sm:col-span-4">
                    <div className="relative">
                      <input
                        type="text"
                        value={tier.perks}
                        onChange={(e) => {
                          const next = [...tiers];
                          next[idx].perks = e.target.value;
                          setTiers(next);
                        }}
                        placeholder="Tier perks"
                        className={getValidatedInputClass(
                          tv.perks,
                          'w-full px-2.5 py-1.5 text-xs border rounded-md bg-white focus:outline-none transition-colors'
                        )}
                      />
                      <FieldStatusIcon validation={tv.perks} />
                    </div>
                    <FieldErrorText validation={tv.perks} />
                  </div>
                  <div className="sm:col-span-1 flex justify-end">
                    {tiers.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setTiers(tiers.filter((_, tIdx) => tIdx !== idx))}
                        aria-label={`Remove ${tier.name} tier`}
                        className="p-1.5 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="submit"
              disabled={publishingEvent || !isCreateEventValid}
              className="px-6 py-2.5 bg-[#2563EB] text-white text-sm font-semibold rounded-lg hover:bg-blue-700 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed cursor-pointer"
            >
              {publishingEvent ? 'Publishing Event...' : 'Publish Event & Inventory'}
            </button>
            <button
              type="button"
              disabled={publishingEvent || !isCreateEventValid}
              onClick={() => submitNewEvent('draft')}
              className="px-5 py-2.5 border border-slate-300 bg-white text-[#09142B] text-sm font-semibold rounded-lg hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              Save as Draft
            </button>
          </div>
        </form>
      )}

      {tab === 'sellers' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2 font-display text-base font-bold text-[#09142B]">
              <Users className="w-4 h-4 text-[#2563EB]" />
              Invite Ticket Seller
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Seller Full Name / Agency <RequiredMark />
              </label>
              <div className="relative">
                <input
                  required
                  value={sellerName}
                  onChange={(e) => setSellerName(e.target.value)}
                  placeholder="Seller Full Name / Agency"
                  className={getValidatedInputClass(sellerNameVal)}
                />
                <FieldStatusIcon validation={sellerNameVal} />
              </div>
              <FieldErrorText validation={sellerNameVal} />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Seller User UID (Optional)</label>
              <div className="relative">
                <input
                  value={sellerUserId}
                  onChange={(e) => setSellerUserId(e.target.value)}
                  placeholder="Seller User UID (leave blank for self)"
                  className={getValidatedInputClass(
                    sellerUidVal,
                    'w-full px-3 py-2 text-sm font-mono border rounded-lg focus:outline-none transition-colors'
                  )}
                />
                <FieldStatusIcon validation={sellerUidVal} />
              </div>
              <FieldErrorText validation={sellerUidVal} />
            </div>
            <div>
              <label className="block text-xs text-slate-600 mb-1">
                Commission % <RequiredMark />
              </label>
              <div className="relative">
                <input
                  type="number"
                  min={0}
                  max={30}
                  value={Number.isNaN(sellerCommission) ? '' : sellerCommission}
                  onChange={(e) =>
                    setSellerCommission(e.target.value === '' ? Number.NaN : Number(e.target.value))
                  }
                  className={getValidatedInputClass(
                    sellerCommVal,
                    'w-full px-3 py-2 text-sm font-mono border rounded-lg focus:outline-none transition-colors'
                  )}
                />
                <FieldStatusIcon validation={sellerCommVal} />
              </div>
              <FieldErrorText validation={sellerCommVal} />
            </div>
            <button
              type="button"
              disabled={!isSellerInviteValid}
              onClick={async () => {
                setErrorMsg('');
                if (!isSellerInviteValid) return;
                try {
                  const s = await inviteSellerAccount({
                    userId: sellerUserId || firebaseUser.uid,
                    displayName: sellerName,
                    commissionPct: sellerCommission,
                  });
                  setStatusMsg(`Seller ${s.displayName} activated with code ${s.sellerCode}.`);
                  setSellerName('');
                  await loadAll();
                } catch (err) {
                  setErrorMsg(extractReadableError(err));
                }
              }}
              className="w-full py-2.5 bg-[#09142B] hover:bg-slate-800 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              Generate Seller ID & Invite
            </button>
          </div>
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5">
            <h3 className="font-display text-base font-bold text-[#09142B] mb-3">Authorized Sellers</h3>
            {sellers.length === 0 ? (
              <p className="text-sm text-slate-500">No sellers invited yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {sellers.map((s) => (
                  <div key={s.id} className="py-3 flex items-center justify-between text-sm">
                    <div>
                      <div className="font-semibold text-[#09142B]">{s.displayName}</div>
                      <div className="text-xs font-mono text-slate-500">Code: {s.sellerCode}</div>
                    </div>
                    <div className="text-end font-mono text-xs">
                      <div className="font-semibold text-[#2563EB]">{s.commissionPct}% commission</div>
                      <div className="text-slate-500">{s.totalSalesCount ?? 0} sales</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'coupons' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2 font-display text-base font-bold text-[#09142B]">
              <Tag className="w-4 h-4 text-[#2563EB]" />
              Create Discount Coupon
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Event <RequiredMark />
              </label>
              <select
                value={couponEventId}
                onChange={(e) => setCouponEventId(e.target.value)}
                className={`w-full px-3 py-2 text-sm border rounded-lg focus:outline-none ${
                  couponEventVal.valid ? 'border-emerald-500' : 'border-red-500'
                }`}
              >
                {events.length === 0 ? (
                  <option value="">Create an event first</option>
                ) : (
                  events.map((evt) => (
                    <option key={evt.id} value={evt.id}>{evt.title}</option>
                  ))
                )}
              </select>
              <FieldErrorText validation={couponEventVal} />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Coupon Code <RequiredMark />
              </label>
              <div className="relative">
                <input
                  required
                  value={couponCode}
                  onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                  placeholder="PROMO25"
                  className={getValidatedInputClass(
                    couponCodeVal,
                    'w-full px-3 py-2 text-sm font-mono border rounded-lg focus:outline-none transition-colors'
                  )}
                />
                <FieldStatusIcon validation={couponCodeVal} />
              </div>
              <FieldErrorText validation={couponCodeVal} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Discount % <RequiredMark />
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={Number.isNaN(couponDiscount) ? '' : couponDiscount}
                    onChange={(e) =>
                      setCouponDiscount(e.target.value === '' ? Number.NaN : Math.floor(Number(e.target.value)))
                    }
                    placeholder="Discount %"
                    className={getValidatedInputClass(
                      couponDiscVal,
                      'w-full px-3 py-2 text-sm font-mono border rounded-lg focus:outline-none transition-colors'
                    )}
                  />
                  <FieldStatusIcon validation={couponDiscVal} />
                </div>
                <FieldErrorText validation={couponDiscVal} />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Max Uses <RequiredMark />
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min={1}
                    value={Number.isNaN(couponMaxUses) ? '' : couponMaxUses}
                    onChange={(e) =>
                      setCouponMaxUses(e.target.value === '' ? Number.NaN : Math.floor(Number(e.target.value)))
                    }
                    placeholder="Max Uses"
                    className={getValidatedInputClass(
                      couponMaxUsesVal,
                      'w-full px-3 py-2 text-sm font-mono border rounded-lg focus:outline-none transition-colors'
                    )}
                  />
                  <FieldStatusIcon validation={couponMaxUsesVal} />
                </div>
                <FieldErrorText validation={couponMaxUsesVal} />
              </div>
            </div>
            <button
              type="button"
              disabled={!isCouponValid}
              onClick={async () => {
                setErrorMsg('');
                if (!isCouponValid) return;
                try {
                  await createEventCoupon({
                    eventId: couponEventId,
                    code: couponCode,
                    discountPct: couponDiscount,
                    maxUses: couponMaxUses,
                  });
                  setCouponCode('');
                  setStatusMsg('Discount coupon created.');
                  await loadAll();
                } catch (err) {
                  setErrorMsg(extractReadableError(err));
                }
              }}
              className="w-full py-2.5 bg-[#2563EB] hover:bg-blue-700 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              Create Coupon
            </button>
          </div>
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5">
            <h3 className="font-display text-base font-bold text-[#09142B] mb-3">Event Coupons</h3>
            {coupons.length === 0 ? (
              <p className="text-sm text-slate-500">No coupons created for your events.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {coupons.map((c) => (
                  <div key={c.id} className="py-3 flex items-center justify-between text-sm">
                    <div>
                      <span className="font-mono font-bold text-[#09142B]">{c.code}</span>
                      <div className="font-mono text-xs text-slate-600">
                        {c.discountPct}% off · {c.usedCount}/{c.maxUses} used
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        setErrorMsg('');
                        try {
                          await toggleCouponActive(c.id, !c.active);
                          await loadAll();
                        } catch (err) {
                          setErrorMsg(extractReadableError(err));
                        }
                      }}
                      className={`px-3 py-1 text-xs font-semibold rounded border cursor-pointer ${
                        c.active ? 'border-emerald-300 text-emerald-700 bg-emerald-50' : 'border-slate-200 text-slate-500'
                      }`}
                    >
                      {c.active ? 'Active' : 'Paused'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'refunds' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h3 className="font-display text-base font-bold text-[#09142B]">Customer Refund Requests</h3>
          {refunds.length === 0 ? (
            <p className="text-sm text-slate-500">No refund requests pending.</p>
          ) : (
            refunds.map((ref) => (
              <div key={ref.id} className="p-4 border border-slate-200 rounded-lg flex flex-wrap items-center justify-between gap-4">
                <div className="text-xs space-y-1">
                  <div className="font-mono font-semibold text-[#09142B]">
                    {ref.bookingId} · ${ref.amount.toFixed(2)} {ref.currency}
                  </div>
                  <div className="text-slate-600">{ref.reason}</div>
                  <div className="text-slate-500 uppercase font-semibold">Status: {ref.status}</div>
                </div>
                {ref.status === 'requested' && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleRefundAction(ref, 'approved')}
                      className="px-3 py-1.5 bg-emerald-700 text-white text-xs font-semibold rounded-md cursor-pointer"
                    >
                      Approve Refund
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRefundAction(ref, 'rejected')}
                      className="px-3 py-1.5 bg-red-600 text-white text-xs font-semibold rounded-md cursor-pointer"
                    >
                      Reject
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'wallet' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2 font-display text-base font-bold text-[#09142B]">
              <Wallet className="w-4 h-4 text-[#2563EB]" />
              Organizer Wallet & Payouts
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                <div className="text-slate-500">Available</div>
                <div className="font-mono tabular-nums text-base font-bold text-[#09142B]">
                  {formatCurrencyValue(primaryWallet?.availableBalance ?? 0, selectedCurrency, currencies)}
                </div>
              </div>
              <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                <div className="text-slate-500">Pending</div>
                <div className="font-mono tabular-nums text-base font-bold text-[#09142B]">
                  {formatCurrencyValue(primaryWallet?.pendingBalance ?? 0, selectedCurrency, currencies)}
                </div>
              </div>
            </div>

            <div className="text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
              <span>
                KYC Verification: <span className="font-semibold uppercase">{profile.kycStatus}</span>
              </span>
              {profile.kycStatus !== 'verified' && (
                <button
                  type="button"
                  onClick={() => setActiveView('profile')}
                  className="text-[#2563EB] font-semibold hover:underline cursor-pointer"
                >
                  Open Profile KYC
                </button>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Payout Amount (USD) <RequiredMark />
              </label>
              <div className="relative">
                <input
                  type="number"
                  min={1}
                  step="0.01"
                  value={Number.isNaN(payoutAmount) ? '' : payoutAmount}
                  onChange={(e) =>
                    setPayoutAmount(e.target.value === '' ? Number.NaN : Number(e.target.value))
                  }
                  className={getValidatedInputClass(
                    payoutAmountVal,
                    'w-full px-3 py-2 text-sm font-mono border rounded-lg focus:outline-none transition-colors'
                  )}
                />
                <FieldStatusIcon validation={payoutAmountVal} />
              </div>
              <FieldErrorText validation={payoutAmountVal} />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Payout Method</label>
              <select
                value={payoutMethod}
                onChange={(e) => setPayoutMethod(e.target.value as PayoutRecord['method'])}
                className="w-full px-3 py-2 text-sm border border-emerald-500 rounded-lg focus:outline-none"
              >
                <option value="bank_transfer">International Bank Wire</option>
                <option value="stripe_connect">Stripe Connect Payout</option>
                <option value="paypal_payout">PayPal Payout</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Masked Account Destination <RequiredMark />
              </label>
              <div className="relative">
                <input
                  value={payoutDest}
                  onChange={(e) => setPayoutDest(e.target.value)}
                  placeholder="Masked destination (e.g. IBAN-****4821)"
                  className={getValidatedInputClass(payoutDestVal)}
                />
                <FieldStatusIcon validation={payoutDestVal} />
              </div>
              <FieldErrorText validation={payoutDestVal} />
            </div>
            <button
              type="button"
              disabled={!isPayoutValid}
              onClick={handlePayoutSubmit}
              className="w-full py-2.5 bg-[#09142B] hover:bg-slate-800 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              Request Payout ({commissionConfig.withdrawalFeePct}% fee)
            </button>
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
            <h3 className="font-display text-base font-bold text-[#09142B] mb-3">Payout History</h3>
            {payouts.length === 0 ? (
              <p className="text-sm text-slate-500">No payout requests submitted.</p>
            ) : (
              <div className="divide-y divide-slate-100 text-xs">
                {payouts.map((p) => (
                  <div key={p.id} className="py-3 flex items-center justify-between">
                    <div>
                      <div className="font-mono font-semibold text-[#09142B]">{p.id}</div>
                      <div className="text-slate-500">{p.method} · {p.destinationMask}</div>
                    </div>
                    <div className="text-end font-mono tabular-nums">
                      <div className="font-bold">${p.netAmount.toFixed(2)} net</div>
                      <div className="uppercase text-slate-500">{p.status}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Full Edit Event Description & Details Modal */}
      {editingEvent && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEdit}
            className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-display text-lg font-bold text-[#09142B]">Edit Event Description & Details</h3>
              <button type="button" onClick={() => setEditingEvent(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-600 mb-1">
                    Event Title <RequiredMark />
                  </label>
                  <div className="relative">
                    <input
                      required
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className={getValidatedInputClass(editTitleVal)}
                    />
                    <FieldStatusIcon validation={editTitleVal} />
                  </div>
                  <FieldErrorText validation={editTitleVal} />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">
                    Organizer Name {isAdmin ? <RequiredMark /> : '(Super Admin Managed)'}
                  </label>
                  <div className="relative">
                    <input
                      required={isAdmin}
                      disabled={!isAdmin}
                      value={editOrganizerName}
                      onChange={(e) => setEditOrganizerName(e.target.value)}
                      className={
                        isAdmin
                          ? getValidatedInputClass(editOrganizerNameVal)
                          : 'w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-slate-50 text-slate-500 cursor-not-allowed'
                      }
                    />
                    {isAdmin && <FieldStatusIcon validation={editOrganizerNameVal} />}
                  </div>
                  {isAdmin && <FieldErrorText validation={editOrganizerNameVal} />}
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-600 mb-1">Short Description</label>
                <div className="relative">
                  <input
                    value={editShortDesc}
                    onChange={(e) => setEditShortDesc(e.target.value)}
                    className={getValidatedInputClass(editShortDescVal)}
                  />
                  <FieldStatusIcon validation={editShortDescVal} />
                </div>
                <FieldErrorText validation={editShortDescVal} />
              </div>

              <div className="grid sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Category Group</label>
                  <select
                    value={editCategoryGroup}
                    onChange={(e) => {
                      const grp = e.target.value as CategoryGroup;
                      setEditCategoryGroup(grp);
                      const first = EVENT_CATEGORIES.find((c) => c.group === grp);
                      if (first) setEditCategory(first.name);
                    }}
                    className="w-full px-2.5 py-2 text-xs border border-emerald-500 rounded-lg focus:outline-none"
                  >
                    {CATEGORY_GROUP_META.map((grp) => (
                      <option key={grp.id} value={grp.id}>
                        {grp.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Category</label>
                  <select value={editCategory} onChange={(e) => setEditCategory(e.target.value)} className="w-full px-2.5 py-2 text-xs border border-emerald-500 rounded-lg focus:outline-none">
                    {EVENT_CATEGORIES.filter((c) => c.group === editCategoryGroup).map((c) => (
                      <option key={c.id} value={c.name}>{c.name}</option>
                    ))}
                    {!EVENT_CATEGORIES.some((c) => c.group === editCategoryGroup && c.name === editCategory) && (
                      <option value={editCategory}>{editCategory}</option>
                    )}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Format</label>
                  <select
                    value={editEventFormat}
                    onChange={(e) => setEditEventFormat(e.target.value as EventFormat)}
                    className="w-full px-2.5 py-2 text-xs border border-emerald-500 rounded-lg focus:outline-none"
                  >
                    <option value="standard">Standard Event</option>
                    <option value="tournament">Tournament</option>
                    <option value="festival">Festival</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Poster Visual</label>
                  <select value={editPosterUrl} onChange={(e) => setEditPosterUrl(e.target.value)} className="w-full px-2.5 py-2 text-xs border border-emerald-500 rounded-lg focus:outline-none">
                    {EVENT_GALLERY_PRESETS.map((p) => (
                      <option key={p.url} value={p.url}>{p.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              {editEventFormat === 'tournament' && (
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2.5">
                  <div className="font-bold text-[#09142B]">Tournament Fields</div>
                  <div className="grid sm:grid-cols-3 gap-2">
                    <input
                      value={editTournamentName}
                      onChange={(e) => setEditTournamentName(e.target.value)}
                      placeholder="Tournament name"
                      className="px-2.5 py-1.5 border border-slate-200 rounded bg-white"
                    />
                    <input
                      value={editTournamentGame}
                      onChange={(e) => setEditTournamentGame(e.target.value)}
                      placeholder="Game or sport"
                      className="px-2.5 py-1.5 border border-slate-200 rounded bg-white"
                    />
                    <input
                      type="date"
                      value={editTournamentRegDeadline}
                      onChange={(e) => setEditTournamentRegDeadline(e.target.value)}
                      title="Registration deadline"
                      className="px-2.5 py-1.5 border border-slate-200 rounded bg-white"
                    />
                    <input
                      value={editTournamentPrizePool}
                      onChange={(e) => setEditTournamentPrizePool(e.target.value)}
                      placeholder="Prize pool"
                      className="px-2.5 py-1.5 border border-slate-200 rounded bg-white"
                    />
                    <input
                      value={editTournamentEntryFeeNote}
                      onChange={(e) => setEditTournamentEntryFeeNote(e.target.value)}
                      placeholder="Entry fee note"
                      className="sm:col-span-2 px-2.5 py-1.5 border border-slate-200 rounded bg-white"
                    />
                  </div>
                  <div className="grid sm:grid-cols-2 gap-2">
                    <textarea
                      rows={2}
                      value={editTournamentMatchSchedule}
                      onChange={(e) => setEditTournamentMatchSchedule(e.target.value)}
                      placeholder="Match schedule..."
                      className="px-2.5 py-1.5 border border-slate-200 rounded bg-white"
                    />
                    <textarea
                      rows={2}
                      value={editTournamentRulesSummary}
                      onChange={(e) => setEditTournamentRulesSummary(e.target.value)}
                      placeholder="Tournament rules & format..."
                      className="px-2.5 py-1.5 border border-slate-200 rounded bg-white"
                    />
                  </div>
                </div>
              )}

              {editEventFormat === 'festival' && (
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2.5">
                  <div className="font-bold text-[#09142B]">Festival Fields</div>
                  <div className="grid sm:grid-cols-2 gap-2">
                    <input
                      value={editFestivalName}
                      onChange={(e) => setEditFestivalName(e.target.value)}
                      placeholder="Festival name"
                      className="px-2.5 py-1.5 border border-slate-200 rounded bg-white"
                    />
                    <input
                      value={editFestivalType}
                      onChange={(e) => setEditFestivalType(e.target.value)}
                      placeholder="Festival type"
                      className="px-2.5 py-1.5 border border-slate-200 rounded bg-white"
                    />
                    <input
                      value={editFestivalPerformers}
                      onChange={(e) => setEditFestivalPerformers(e.target.value)}
                      placeholder="Performers (comma-separated)"
                      className="px-2.5 py-1.5 border border-slate-200 rounded bg-white"
                    />
                    <input
                      value={editFestivalSchedule}
                      onChange={(e) => setEditFestivalSchedule(e.target.value)}
                      placeholder="Stage / set schedule"
                      className="px-2.5 py-1.5 border border-slate-200 rounded bg-white"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block font-medium text-slate-600 mb-1">Gallery Images</label>
                <div className="flex flex-wrap gap-1.5">
                  {EVENT_GALLERY_PRESETS.map((preset) => {
                    const selected = editGalleryUrls.includes(preset.url);
                    return (
                      <button
                        key={preset.url}
                        type="button"
                        onClick={() => toggleGalleryPreset(preset.url, editGalleryUrls, setEditGalleryUrls)}
                        className={`px-2.5 py-1 rounded border cursor-pointer ${
                          selected ? 'border-[#2563EB] bg-blue-50 text-[#09142B]' : 'border-slate-200 text-slate-500'
                        }`}
                      >
                        {selected ? '✓ ' : '+ '}
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-600 mb-1">
                    Country <RequiredMark />
                  </label>
                  <select
                    value={editCountry}
                    onChange={(e) => setEditCountry(e.target.value)}
                    className={getValidatedInputClass(editCountryVal)}
                  >
                    {countries.map((c) => (
                      <option key={c.id} value={c.id}>{c.name} ({c.id})</option>
                    ))}
                  </select>
                  <FieldErrorText validation={editCountryVal} />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">
                    City <RequiredMark />
                  </label>
                  <div className="relative">
                    <input
                      required
                      value={editCity}
                      onChange={(e) => setEditCity(e.target.value)}
                      placeholder="Enter event city"
                      className={getValidatedInputClass(editCityVal)}
                    />
                    <FieldStatusIcon validation={editCityVal} />
                  </div>
                  <FieldErrorText validation={editCityVal} />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">
                    Venue <RequiredMark />
                  </label>
                  <div className="relative">
                    <input
                      required
                      value={editVenue}
                      onChange={(e) => setEditVenue(e.target.value)}
                      className={getValidatedInputClass(editVenueVal)}
                    />
                    <FieldStatusIcon validation={editVenueVal} />
                  </div>
                  <FieldErrorText validation={editVenueVal} />
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2">
                <div>
                  <label className="block font-medium text-slate-600 mb-1">
                    Date <RequiredMark />
                  </label>
                  <input
                    type="date"
                    value={editDate}
                    onChange={(e) => setEditDate(e.target.value)}
                    className={getValidatedInputClass(
                      editDateVal,
                      'w-full px-2 py-2 text-xs border rounded-lg focus:outline-none transition-colors'
                    )}
                  />
                  <FieldErrorText validation={editDateVal} />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">
                    Time <RequiredMark />
                  </label>
                  <input
                    type="time"
                    value={editTime}
                    onChange={(e) => setEditTime(e.target.value)}
                    className={getValidatedInputClass(
                      editTimeVal,
                      'w-full px-2 py-2 text-xs border rounded-lg focus:outline-none transition-colors'
                    )}
                  />
                  <FieldErrorText validation={editTimeVal} />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Doors Open</label>
                  <input type="time" value={editDoorsOpen} onChange={(e) => setEditDoorsOpen(e.target.value)} className="w-full px-2 py-2 text-xs border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Refund Policy</label>
                  <select value={editPolicy} onChange={(e) => setEditPolicy(e.target.value as EventItem['refundPolicy'])} className="w-full px-2 py-2 text-xs border border-emerald-500 rounded-lg focus:outline-none">
                    <option value="flexible">Flexible</option>
                    <option value="moderate">Moderate</option>
                    <option value="strict">Strict</option>
                    <option value="no_refund">No Refund</option>
                  </select>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Participating Teams / Players (comma-separated)</label>
                  <input value={editTeamsInput} onChange={(e) => setEditTeamsInput(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Highlights & Attractions (comma-separated)</label>
                  <input value={editHighlightsInput} onChange={(e) => setEditHighlightsInput(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg" />
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-2">
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Min Age (0=All)</label>
                  <div className="relative">
                    <input
                      type="number"
                      min={0}
                      max={99}
                      value={Number.isNaN(editMinAge) ? '' : editMinAge}
                      onChange={(e) =>
                        setEditMinAge(e.target.value === '' ? Number.NaN : Math.floor(Number(e.target.value)))
                      }
                      className={getValidatedInputClass(
                        editMinAgeVal,
                        'w-full px-2.5 py-2 text-xs font-mono border rounded-lg focus:outline-none transition-colors'
                      )}
                    />
                    <FieldStatusIcon validation={editMinAgeVal} />
                  </div>
                  <FieldErrorText validation={editMinAgeVal} />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-medium text-slate-600 mb-1">Age Restriction Note</label>
                  <input value={editAgeNote} onChange={(e) => setEditAgeNote(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg" />
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-2">
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Contact Email</label>
                  <div className="relative">
                    <input
                      type="email"
                      value={editContactEmail}
                      onChange={(e) => setEditContactEmail(e.target.value)}
                      className={getValidatedInputClass(
                        editEmailVal,
                        'w-full px-2.5 py-2 text-xs border rounded-lg focus:outline-none transition-colors'
                      )}
                    />
                    <FieldStatusIcon validation={editEmailVal} />
                  </div>
                  <FieldErrorText validation={editEmailVal} />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Contact Phone</label>
                  <div className="relative">
                    <input
                      type="tel"
                      value={editContactPhone}
                      onChange={(e) => setEditContactPhone(e.target.value)}
                      className={getValidatedInputClass(
                        editPhoneVal,
                        'w-full px-2.5 py-2 text-xs border rounded-lg focus:outline-none transition-colors'
                      )}
                    />
                    <FieldStatusIcon validation={editPhoneVal} />
                  </div>
                  <FieldErrorText validation={editPhoneVal} />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Website</label>
                  <div className="relative">
                    <input
                      value={editContactWebsite}
                      onChange={(e) => setEditContactWebsite(e.target.value)}
                      className={getValidatedInputClass(
                        editWebsiteVal,
                        'w-full px-2.5 py-2 text-xs border rounded-lg focus:outline-none transition-colors'
                      )}
                    />
                    <FieldStatusIcon validation={editWebsiteVal} />
                  </div>
                  <FieldErrorText validation={editWebsiteVal} />
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-600 mb-1">
                  Full Event Description <RequiredMark />
                </label>
                <div className="relative">
                  <textarea
                    rows={4}
                    required
                    value={editDesc}
                    onChange={(e) => setEditDesc(e.target.value)}
                    className={getValidatedInputClass(editDescVal)}
                  />
                  <FieldStatusIcon validation={editDescVal} multiline />
                </div>
                <FieldErrorText validation={editDescVal} />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingEvent(null)} className="px-4 py-2 text-xs font-medium border border-slate-200 rounded-lg cursor-pointer">
                Cancel
              </button>
              <button
                type="submit"
                disabled={!isEditEventValid}
                className="px-5 py-2 text-xs font-semibold bg-[#2563EB] hover:bg-blue-700 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed text-white rounded-lg cursor-pointer"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
