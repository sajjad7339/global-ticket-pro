import { useEffect, useMemo, useState } from 'react';
import {
  Download,
  Edit3,
  PlusCircle,
  QrCode,
  ShieldCheck,
  Tag,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { EVENT_CATEGORIES, EVENT_GALLERY_PRESETS } from '../data/catalog';
import { formatCurrencyValue, getRuleCategoryLabel, t } from '../i18n/translations';
import { signInWithGooglePopup } from '../lib/firebase';
import {
  applyDefaultRulesTemplate,
  approveOrRejectRefundWithBookingSync,
  createEventCoupon,
  createEventRule,
  createEventWithTiers,
  deleteEventRule,
  fetchOrganizerDashboardData,
  fetchOrganizerPlayers,
  fetchRulesForEvent,
  fetchUserDashboardData,
  inviteSellerAccount,
  reconcileOrganizerWallet,
  submitPayoutRequest,
  toggleCouponActive,
  updateEventDetails,
  updateEventRule,
  updateEventStatus,
  updatePlayerRegistrationStatus,
} from '../services/firestoreService';
import type {
  BookingRecord,
  CategoryGroup,
  CouponRecord,
  EventItem,
  EventRule,
  EventRuleCategory,
  PayoutRecord,
  PlayerRegistration,
  RefundRecord,
  SellerProfile,
  TicketTierName,
  WalletRecord,
} from '../types/models';
import { EventRulesSection } from './EventRulesSection';
import { SalesReportPanel } from './SalesReportPanel';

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

export function OrganizerDashboard() {
  const {
    firebaseUser,
    profile,
    isAdmin,
    events: catalogEvents,
    eventRules: globalEventRules,
    countries,
    selectedCurrency,
    currencies,
    commissionConfig,
    language,
    setActiveView,
  } = useApp();

  const [tab, setTab] = useState<
    'events' | 'create' | 'rules' | 'reports' | 'players' | 'sellers' | 'coupons' | 'refunds' | 'wallet'
  >('events');
  const [events, setEvents] = useState<EventItem[]>([]);
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [sellers, setSellers] = useState<SellerProfile[]>([]);
  const [refunds, setRefunds] = useState<RefundRecord[]>([]);
  const [coupons, setCoupons] = useState<CouponRecord[]>([]);
  const [players, setPlayers] = useState<PlayerRegistration[]>([]);
  const [wallets, setWallets] = useState<WalletRecord[]>([]);
  const [payouts, setPayouts] = useState<PayoutRecord[]>([]);
  const [statusMsg, setStatusMsg] = useState('');

  // Manageable events: organizer's own events, or all platform events when Super Admin
  const manageableEvents = useMemo(() => {
    if (!isAdmin) return events;
    const byId = new Map<string, EventItem>();
    for (const e of events) byId.set(e.id, e);
    for (const e of catalogEvents) {
      if (!byId.has(e.id)) byId.set(e.id, e);
    }
    return Array.from(byId.values());
  }, [events, catalogEvents, isAdmin]);

  // Edit Event Modal state (all Event Description fields)
  const [editingEvent, setEditingEvent] = useState<EventItem | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editShortDesc, setEditShortDesc] = useState('');
  const [editCategoryGroup, setEditCategoryGroup] = useState<CategoryGroup>('SPORTS');
  const [editCategory, setEditCategory] = useState('Cricket');
  const [editPosterUrl, setEditPosterUrl] = useState('');
  const [editGalleryUrls, setEditGalleryUrls] = useState<string[]>([]);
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

  // Create Event state (rich Event Description + Initial Rules)
  const [title, setTitle] = useState('');
  const [shortDescription, setShortDescription] = useState('');
  const [categoryGroup, setCategoryGroup] = useState<CategoryGroup>('SPORTS');
  const [category, setCategory] = useState('Cricket');
  const [description, setDescription] = useState('');
  const [country, setCountry] = useState('US');
  const [city, setCity] = useState('New York');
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

  const loadAll = async () => {
    if (!firebaseUser) return;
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
  };

  useEffect(() => {
    loadAll();
  }, [firebaseUser]);

  useEffect(() => {
    if (manageableEvents.length > 0 && !manageableEvents.some((e) => e.id === selectedRuleEventId)) {
      setSelectedRuleEventId(manageableEvents[0].id);
    }
  }, [manageableEvents, selectedRuleEventId]);

  useEffect(() => {
    if (selectedRuleEventId) {
      loadRulesForSelected(selectedRuleEventId);
    }
  }, [selectedRuleEventId]);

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

  const toggleGalleryPreset = (url: string, current: string[], setter: (next: string[]) => void) => {
    if (current.includes(url)) {
      setter(current.filter((u) => u !== url));
    } else if (current.length < 8) {
      setter([...current, url]);
    }
  };

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !venue.trim() || description.trim().length < 10) {
      setStatusMsg('Please provide event title, venue, and a description of at least 10 characters.');
      return;
    }
    const taxRate = countries.find((c) => c.id === country)?.taxRatePct ?? 0;
    const gallery = Array.from(new Set([posterUrl, ...selectedGalleryUrls])).slice(0, 8);
    const participatingTeams = parseCommaList(teamsInput, 24);
    const highlights = parseCommaList(highlightsInput, 16);
    const prohibitedItems = parseCommaList(prohibitedItemsInit, 20);

    const eventId = await createEventWithTiers(
      {
        organizerId: firebaseUser.uid,
        organizerName: profile.fullName,
        title: title.trim(),
        shortDescription: shortDescription.trim().slice(0, 320),
        categoryGroup,
        category,
        description: description.trim(),
        posterUrl,
        galleryUrls: gallery,
        participatingTeams,
        highlights,
        country,
        city: city.trim(),
        venue: venue.trim(),
        eventDate,
        eventTime,
        doorsOpenTime: doorsOpenTime.trim(),
        saleStartDate,
        saleEndDate,
        baseCurrency: 'USD',
        basePrice: Math.min(...tiers.map((tierItem) => tierItem.price)),
        totalQuantity: tiers.reduce((sum, tierItem) => sum + tierItem.quantity, 0),
        status: 'published',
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
    setStatusMsg(`Event "${title}" published with 5 default policies (${eventId}).`);
    setTitle('');
    setShortDescription('');
    setDescription('');
    setVenue('');
    setTeamsInput('');
    setHighlightsInput('');
    setSelectedRuleEventId(eventId);
    setTab('events');
    await loadAll();
  };

  const openEditModal = (evt: EventItem) => {
    setEditingEvent(evt);
    setEditTitle(evt.title);
    setEditShortDesc(evt.shortDescription || '');
    setEditCategoryGroup(evt.categoryGroup);
    setEditCategory(evt.category);
    setEditPosterUrl(evt.posterUrl || EVENT_GALLERY_PRESETS[0].url);
    setEditGalleryUrls(evt.galleryUrls || (evt.posterUrl ? [evt.posterUrl] : []));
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
    if (!editingEvent) return;
    await updateEventDetails(editingEvent.id, {
      title: editTitle.trim(),
      shortDescription: editShortDesc.trim().slice(0, 320),
      categoryGroup: editCategoryGroup,
      category: editCategory,
      posterUrl: editPosterUrl.trim(),
      galleryUrls: Array.from(new Set([editPosterUrl.trim(), ...editGalleryUrls].filter(Boolean))).slice(0, 8),
      participatingTeams: parseCommaList(editTeamsInput, 24),
      highlights: parseCommaList(editHighlightsInput, 16),
      city: editCity.trim(),
      venue: editVenue.trim(),
      eventDate: editDate,
      eventTime: editTime,
      doorsOpenTime: editDoorsOpen.trim(),
      minimumAge: Math.max(0, Math.min(99, editMinAge)),
      ageRestrictionNote: editAgeNote.trim().slice(0, 200),
      contactEmail: editContactEmail.trim().slice(0, 200),
      contactPhone: editContactPhone.trim().slice(0, 40),
      contactWebsite: editContactWebsite.trim().slice(0, 300),
      description: editDesc.trim(),
      refundPolicy: editPolicy,
    });
    setStatusMsg(`Updated event description and metadata for "${editTitle}".`);
    setEditingEvent(null);
    await loadAll();
  };

  const openRulesForEvent = (evtId: string) => {
    setSelectedRuleEventId(evtId);
    setTab('rules');
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRuleEvent || !newRuleTitle.trim() || newRuleDesc.trim().length < 5) {
      setStatusMsg('Rule title (min 2 chars) and description (min 5 chars) are required.');
      return;
    }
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
  };

  const handleDeleteRule = async (ruleId: string) => {
    await deleteEventRule(ruleId);
    setStatusMsg('Deleted event rule.');
    if (selectedRuleEventId) await loadRulesForSelected(selectedRuleEventId);
  };

  const handleLoadDefaultRules = async () => {
    if (!selectedRuleEvent) return;
    await applyDefaultRulesTemplate(selectedRuleEvent);
    setStatusMsg(`Loaded 5-category default rules for "${selectedRuleEvent.title}".`);
    await loadRulesForSelected(selectedRuleEvent.id);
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
    await approveOrRejectRefundWithBookingSync(ref, nextStatus);
    setStatusMsg(`Refund ${ref.id} marked ${nextStatus}.`);
    await loadAll();
  };

  const handlePayoutSubmit = async () => {
    if (!primaryWallet) {
      setStatusMsg('Create an event or complete a booking first to initialize your organizer wallet.');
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
      setStatusMsg(err instanceof Error ? err.message : 'Payout request failed.');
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
            onClick={() => setTab('create')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#2563EB] text-white rounded-lg hover:bg-blue-700 cursor-pointer"
          >
            <PlusCircle className="w-3.5 h-3.5" />
            Create Event
          </button>
        </div>
      </div>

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
            onClick={() => setTab(tKey.id)}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap cursor-pointer ${
              tab === tKey.id ? 'bg-[#09142B] text-white' : 'text-slate-600 hover:text-[#09142B]'
            }`}
          >
            {tKey.label}
          </button>
        ))}
      </div>

      {statusMsg && (
        <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-[#09142B]">{statusMsg}</div>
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
                manageableEvents.map((evt) => (
                  <tr key={evt.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#09142B]">{evt.title}</div>
                      {evt.shortDescription && (
                        <div className="text-xs text-slate-500 truncate max-w-xs">{evt.shortDescription}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">{evt.city}, {evt.country}</td>
                    <td className="py-3 px-4 font-mono text-xs">{evt.eventDate}</td>
                    <td className="py-3 px-4 text-end font-mono tabular-nums text-xs">
                      {evt.soldQuantity} / {evt.totalQuantity}
                    </td>
                    <td className="py-3 px-4 capitalize text-xs font-semibold">{evt.status}</td>
                    <td className="py-3 px-4 text-end space-x-3 whitespace-nowrap">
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
                      {evt.status !== 'published' && (
                        <button
                          type="button"
                          onClick={() => updateEventStatus(evt.id, 'published').then(loadAll)}
                          className="text-xs font-semibold text-emerald-700 hover:underline cursor-pointer"
                        >
                          Publish
                        </button>
                      )}
                      {evt.status === 'published' && (
                        <button
                          type="button"
                          onClick={() => updateEventStatus(evt.id, 'paused').then(loadAll)}
                          className="text-xs font-semibold text-amber-700 hover:underline cursor-pointer"
                        >
                          Pause
                        </button>
                      )}
                      {evt.status !== 'cancelled' && (
                        <button
                          type="button"
                          onClick={() => updateEventStatus(evt.id, 'cancelled').then(loadAll)}
                          className="text-xs font-semibold text-red-600 hover:underline cursor-pointer"
                        >
                          Cancel
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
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
                <label className="block text-xs font-medium text-slate-600 mb-1">Rule Title</label>
                <input
                  required
                  value={newRuleTitle}
                  onChange={(e) => setNewRuleTitle(e.target.value)}
                  placeholder="e.g. Gate ID Check & Dress Code"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Rule Description</label>
                <textarea
                  required
                  rows={3}
                  value={newRuleDesc}
                  onChange={(e) => setNewRuleDesc(e.target.value)}
                  placeholder="Explain entry requirement, transfer restriction, refund terms, or safety rules..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              {newRuleCat === 'age_restriction' && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Minimum Age (0 = All Ages)</label>
                  <input
                    type="number"
                    min={0}
                    max={99}
                    value={newRuleMinAge}
                    onChange={(e) => setNewRuleMinAge(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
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

              <div className="grid grid-cols-2 gap-3 items-center">
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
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
                  <input
                    type="number"
                    min={0}
                    max={1000}
                    value={newRuleSort}
                    onChange={(e) => setNewRuleSort(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={!selectedRuleEvent}
                className="w-full py-2.5 bg-[#2563EB] hover:bg-blue-700 disabled:bg-slate-300 text-white text-xs font-semibold rounded-lg cursor-pointer"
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
                      {editingRuleId === r.id ? (
                        <div className="space-y-3 text-xs">
                          <div className="grid sm:grid-cols-2 gap-2">
                            <select
                              value={editRuleCat}
                              onChange={(e) => setEditRuleCat(e.target.value as EventRuleCategory)}
                              className="px-2.5 py-1.5 border border-slate-200 rounded-md"
                            >
                              {RULE_CATEGORIES.map((cat) => (
                                <option key={cat} value={cat}>
                                  {getRuleCategoryLabel(cat, language)}
                                </option>
                              ))}
                            </select>
                            <input
                              value={editRuleTitle}
                              onChange={(e) => setEditRuleTitle(e.target.value)}
                              className="px-2.5 py-1.5 border border-slate-200 rounded-md font-semibold"
                            />
                          </div>
                          <textarea
                            rows={2}
                            value={editRuleDesc}
                            onChange={(e) => setEditRuleDesc(e.target.value)}
                            className="w-full px-2.5 py-1.5 border border-slate-200 rounded-md"
                          />
                          {editRuleCat === 'age_restriction' && (
                            <input
                              type="number"
                              min={0}
                              max={99}
                              value={editRuleMinAge}
                              onChange={(e) => setEditRuleMinAge(Number(e.target.value))}
                              placeholder="Minimum age"
                              className="px-2.5 py-1.5 font-mono border border-slate-200 rounded-md"
                            />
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
                                onClick={() => handleSaveRuleEdit(r.id)}
                                className="px-3 py-1 bg-[#2563EB] text-white font-semibold rounded-md cursor-pointer"
                              >
                                Save
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : (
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
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <div className="p-4 border-b border-slate-200">
            <h3 className="font-display text-base font-bold text-[#09142B]">Registered Players & Teams</h3>
            <p className="text-xs text-slate-500">Assign match brackets and check in tournament competitors.</p>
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
                    No tournament participants registered for your events yet.
                  </td>
                </tr>
              ) : (
                players.map((pl) => {
                  const evt = events.find((e) => e.id === pl.eventId);
                  return (
                    <tr key={pl.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-mono font-bold text-[#09142B]">{pl.gamerOrPlayerTag}</td>
                      <td className="py-3 px-4 text-slate-600">
                        {pl.teamName || 'Solo'} · {pl.division || 'Open'}
                      </td>
                      <td className="py-3 px-4 font-medium">{evt?.title || pl.eventId}</td>
                      <td className="py-3 px-4 font-mono text-slate-600">{pl.matchSlot || 'Unassigned'}</td>
                      <td className="py-3 px-4 uppercase font-semibold">{pl.status}</td>
                      <td className="py-3 px-4 text-end space-x-2">
                        {pl.status !== 'checked_in' && (
                          <button
                            type="button"
                            onClick={async () => {
                              await updatePlayerRegistrationStatus(pl.id, 'checked_in', 'Main Stage — Match A1');
                              setStatusMsg(`Checked in ${pl.gamerOrPlayerTag}.`);
                              await loadAll();
                            }}
                            className="px-2.5 py-1 bg-emerald-700 text-white rounded font-semibold cursor-pointer"
                          >
                            Check In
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

      {tab === 'create' && (
        <form onSubmit={handleCreateEvent} className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <h2 className="font-display text-lg font-bold text-[#09142B]">Launch New International Event</h2>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Event Name</label>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="International Premier Cup 2027"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Short Tagline / Summary</label>
              <input
                value={shortDescription}
                onChange={(e) => setShortDescription(e.target.value)}
                placeholder="One-line highlight shown on marketplace cards and search results"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Primary Poster Visual</label>
              <select
                value={posterUrl}
                onChange={(e) => setPosterUrl(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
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
                    if (first) setCategory(first.name);
                  }}
                  className="px-3 py-2 text-sm border border-slate-200 rounded-lg"
                >
                  <option value="SPORTS">Sports</option>
                  <option value="GAMING">Gaming & Esports</option>
                  <option value="OTHER">Concerts, Conferences & Other</option>
                </select>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="px-3 py-2 text-sm border border-slate-200 rounded-lg"
                >
                  {EVENT_CATEGORIES.filter((c) => c.group === categoryGroup).map((c) => (
                    <option key={c.id} value={c.name}>{c.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Country</label>
              <select value={country} onChange={(e) => setCountry(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg">
                {countries.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">City & Venue</label>
              <div className="grid grid-cols-2 gap-2">
                <input required value={city} onChange={(e) => setCity(e.target.value)} placeholder="City" className="px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                <input required value={venue} onChange={(e) => setVenue(e.target.value)} placeholder="Stadium / Hall" className="px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Date, Start Time & Doors Open</label>
              <div className="grid grid-cols-3 gap-2">
                <input type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} className="px-2 py-2 text-xs border border-slate-200 rounded-lg" />
                <input type="time" value={eventTime} onChange={(e) => setEventTime(e.target.value)} className="px-2 py-2 text-xs border border-slate-200 rounded-lg" />
                <input type="time" value={doorsOpenTime} onChange={(e) => setDoorsOpenTime(e.target.value)} title="Doors open" className="px-2 py-2 text-xs border border-slate-200 rounded-lg" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Sale Window & Refund Policy</label>
              <div className="grid grid-cols-3 gap-2">
                <input type="date" value={saleStartDate} onChange={(e) => setSaleStartDate(e.target.value)} className="px-2 py-2 text-xs border border-slate-200 rounded-lg" />
                <input type="date" value={saleEndDate} onChange={(e) => setSaleEndDate(e.target.value)} className="px-2 py-2 text-xs border border-slate-200 rounded-lg" />
                <select value={refundPolicy} onChange={(e) => setRefundPolicy(e.target.value as EventItem['refundPolicy'])} className="px-2 py-2 text-xs border border-slate-200 rounded-lg">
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
                  className="px-2.5 py-2 text-xs border border-slate-200 rounded-lg"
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
              <label className="block text-xs font-medium text-slate-600 mb-1">Organizer Contact Info</label>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="email"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  placeholder="Support email"
                  className="px-2.5 py-2 text-xs border border-slate-200 rounded-lg"
                />
                <input
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder="+1 555 0100"
                  className="px-2.5 py-2 text-xs border border-slate-200 rounded-lg"
                />
                <input
                  value={contactWebsite}
                  onChange={(e) => setContactWebsite(e.target.value)}
                  placeholder="https://..."
                  className="px-2.5 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Full Event Information & Description</label>
            <textarea
              required
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe full schedule, seating sections, tournament format, attractions, and venue directions..."
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>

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
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#09142B]">Ticket Tiers</h3>
              <button
                type="button"
                onClick={() => setTiers([...tiers, { name: 'VIP', price: 90, quantity: 100, perks: 'VIP Hospitality' }])}
                className="text-xs font-semibold text-[#2563EB] hover:underline cursor-pointer"
              >
                + Add Tier
              </button>
            </div>
            {tiers.map((tier, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-4 gap-2 bg-slate-50 p-3 rounded-lg border border-slate-200">
                <select
                  value={tier.name}
                  onChange={(e) => {
                    const next = [...tiers];
                    next[idx].name = e.target.value as TicketTierName;
                    setTiers(next);
                  }}
                  className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                >
                  {TIER_NAMES.map((tn) => (
                    <option key={tn} value={tn}>{tn}</option>
                  ))}
                </select>
                <input
                  type="number"
                  min={0}
                  value={tier.price}
                  onChange={(e) => {
                    const next = [...tiers];
                    next[idx].price = Number(e.target.value);
                    setTiers(next);
                  }}
                  placeholder="Price USD"
                  className="px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-md bg-white"
                />
                <input
                  type="number"
                  min={1}
                  value={tier.quantity}
                  onChange={(e) => {
                    const next = [...tiers];
                    next[idx].quantity = Number(e.target.value);
                    setTiers(next);
                  }}
                  placeholder="Quantity"
                  className="px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-md bg-white"
                />
                <input
                  type="text"
                  value={tier.perks}
                  onChange={(e) => {
                    const next = [...tiers];
                    next[idx].perks = e.target.value;
                    setTiers(next);
                  }}
                  placeholder="Tier perks"
                  className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                />
              </div>
            ))}
          </div>

          <button type="submit" className="px-6 py-2.5 bg-[#2563EB] text-white text-sm font-semibold rounded-lg hover:bg-blue-700 cursor-pointer">
            Publish Event & Inventory
          </button>
        </form>
      )}

      {tab === 'sellers' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2 font-display text-base font-bold text-[#09142B]">
              <Users className="w-4 h-4 text-[#2563EB]" />
              Invite Ticket Seller
            </div>
            <input
              value={sellerName}
              onChange={(e) => setSellerName(e.target.value)}
              placeholder="Seller Full Name / Agency"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
            <input
              value={sellerUserId}
              onChange={(e) => setSellerUserId(e.target.value)}
              placeholder="Seller User UID (leave blank for self)"
              className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
            />
            <div>
              <label className="block text-xs text-slate-600 mb-1">Commission %</label>
              <input
                type="number"
                min={0}
                max={30}
                value={sellerCommission}
                onChange={(e) => setSellerCommission(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
            </div>
            <button
              type="button"
              onClick={async () => {
                if (!sellerName.trim()) return;
                const s = await inviteSellerAccount({
                  userId: sellerUserId || firebaseUser.uid,
                  displayName: sellerName,
                  commissionPct: sellerCommission,
                });
                setStatusMsg(`Seller ${s.displayName} activated with code ${s.sellerCode}.`);
                setSellerName('');
                await loadAll();
              }}
              className="w-full py-2.5 bg-[#09142B] text-white text-xs font-semibold rounded-lg cursor-pointer"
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
            <select
              value={couponEventId}
              onChange={(e) => setCouponEventId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            >
              {events.map((evt) => (
                <option key={evt.id} value={evt.id}>{evt.title}</option>
              ))}
            </select>
            <input
              value={couponCode}
              onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
              placeholder="PROMO25"
              className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min={1}
                max={100}
                value={couponDiscount}
                onChange={(e) => setCouponDiscount(Number(e.target.value))}
                placeholder="Discount %"
                className="px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
              <input
                type="number"
                min={1}
                value={couponMaxUses}
                onChange={(e) => setCouponMaxUses(Number(e.target.value))}
                placeholder="Max Uses"
                className="px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
            </div>
            <button
              type="button"
              onClick={async () => {
                if (!couponEventId || !couponCode.trim()) return;
                await createEventCoupon({
                  eventId: couponEventId,
                  code: couponCode,
                  discountPct: couponDiscount,
                  maxUses: couponMaxUses,
                });
                setCouponCode('');
                setStatusMsg('Discount coupon created.');
                await loadAll();
              }}
              className="w-full py-2.5 bg-[#2563EB] text-white text-xs font-semibold rounded-lg cursor-pointer"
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
                        await toggleCouponActive(c.id, !c.active);
                        await loadAll();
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

            <input
              type="number"
              min={1}
              value={payoutAmount}
              onChange={(e) => setPayoutAmount(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
            />
            <select
              value={payoutMethod}
              onChange={(e) => setPayoutMethod(e.target.value as PayoutRecord['method'])}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            >
              <option value="bank_transfer">International Bank Wire</option>
              <option value="stripe_connect">Stripe Connect Payout</option>
              <option value="paypal_payout">PayPal Payout</option>
            </select>
            <input
              value={payoutDest}
              onChange={(e) => setPayoutDest(e.target.value)}
              placeholder="Masked destination (e.g. IBAN-****4821)"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
            <button
              type="button"
              onClick={handlePayoutSubmit}
              className="w-full py-2.5 bg-[#09142B] text-white text-xs font-semibold rounded-lg cursor-pointer"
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
                  <label className="block font-medium text-slate-600 mb-1">Event Title</label>
                  <input required value={editTitle} onChange={(e) => setEditTitle(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Short Description</label>
                  <input value={editShortDesc} onChange={(e) => setEditShortDesc(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-3">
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
                    className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-lg"
                  >
                    <option value="SPORTS">Sports</option>
                    <option value="GAMING">Gaming</option>
                    <option value="OTHER">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Category</label>
                  <select value={editCategory} onChange={(e) => setEditCategory(e.target.value)} className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-lg">
                    {EVENT_CATEGORIES.filter((c) => c.group === editCategoryGroup).map((c) => (
                      <option key={c.id} value={c.name}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Poster Visual</label>
                  <select value={editPosterUrl} onChange={(e) => setEditPosterUrl(e.target.value)} className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-lg">
                    {EVENT_GALLERY_PRESETS.map((p) => (
                      <option key={p.url} value={p.url}>{p.label}</option>
                    ))}
                  </select>
                </div>
              </div>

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

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-600 mb-1">City</label>
                  <input required value={editCity} onChange={(e) => setEditCity(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Venue</label>
                  <input required value={editVenue} onChange={(e) => setEditVenue(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2">
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Date</label>
                  <input type="date" value={editDate} onChange={(e) => setEditDate(e.target.value)} className="w-full px-2 py-2 text-xs border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Time</label>
                  <input type="time" value={editTime} onChange={(e) => setEditTime(e.target.value)} className="w-full px-2 py-2 text-xs border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Doors Open</label>
                  <input type="time" value={editDoorsOpen} onChange={(e) => setEditDoorsOpen(e.target.value)} className="w-full px-2 py-2 text-xs border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Refund Policy</label>
                  <select value={editPolicy} onChange={(e) => setEditPolicy(e.target.value as EventItem['refundPolicy'])} className="w-full px-2 py-2 text-xs border border-slate-200 rounded-lg">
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
                  <input type="number" min={0} max={99} value={editMinAge} onChange={(e) => setEditMinAge(Number(e.target.value))} className="w-full px-2.5 py-2 text-xs font-mono border border-slate-200 rounded-lg" />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-medium text-slate-600 mb-1">Age Restriction Note</label>
                  <input value={editAgeNote} onChange={(e) => setEditAgeNote(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg" />
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-2">
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Contact Email</label>
                  <input value={editContactEmail} onChange={(e) => setEditContactEmail(e.target.value)} className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Contact Phone</label>
                  <input value={editContactPhone} onChange={(e) => setEditContactPhone(e.target.value)} className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Website</label>
                  <input value={editContactWebsite} onChange={(e) => setEditContactWebsite(e.target.value)} className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-lg" />
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-600 mb-1">Full Event Description</label>
                <textarea rows={4} required value={editDesc} onChange={(e) => setEditDesc(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingEvent(null)} className="px-4 py-2 text-xs font-medium border border-slate-200 rounded-lg cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="px-5 py-2 text-xs font-semibold bg-[#2563EB] text-white rounded-lg cursor-pointer">
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
