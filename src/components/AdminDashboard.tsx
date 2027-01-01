import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import {
  AlertCircle,
  BarChart3,
  Building2,
  Calendar,
  CheckCircle2,
  CreditCard,
  Eye,
  FileText,
  Globe,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  PlayCircle,
  QrCode,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Ticket,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatCurrencyValue } from '../i18n/translations';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  db,
  formatPermissionError,
  isBootstrapAdminEmail,
  signInWithGooglePopup,
  signOutAccount,
} from '../lib/firebase';
import {
  adminModerateReview,
  adminSaveCountry,
  adminSaveCurrency,
  adminUpdateEventFlags,
  adminUpdateOrganizerStatus,
  adminUpdatePayoutStatusAndWallet,
  adminUpdateUserAccountControl,
  approveOrRejectRefundWithBookingSync,
  fetchAdminDashboardData,
  initializeBootstrapSuperAdmin,
  inspectCurrentAccountDiagnostics,
  LEGACY_FSD_EVENT_ID,
  logSecurityAudit,
  runAdminPermissionsSelfTest,
  seedInitialMarketplaceCatalog,
  subscribeAllTournamentMatches,
  subscribeAllTournamentTeams,
  updateEventDetails,
  upgradeLegacyFsdEventIfNeeded,
  verifyAdminSessionWithServer,
  type AccountDiagnostics,
  type AdminPermissionTestResult,
  type ServerAdminVerificationResult,
} from '../services/firestoreService';
import { EVENT_CATEGORIES } from '../data/catalog';
import {
  CATEGORY_GROUP_META,
  getSuggestedFormatForCategory,
  isTournamentEvent,
} from '../utils/categoryMeta';
import type {
  AuditLogRecord,
  BookingRecord,
  CategoryGroup,
  EventFormat,
  EventItem,
  OrganizerProfile,
  PaymentRecord,
  PayoutRecord,
  RefundRecord,
  ReviewRecord,
  TicketRecord,
  TournamentMatch,
  TournamentTeamRegistration,
  UserProfile,
  UserRole,
} from '../types/models';
import { SalesReportPanel } from './SalesReportPanel';
import { TournamentOpsPanel } from './TournamentOpsPanel';
import {
  validateNumberRange,
  validatePatternCode,
  validateRequiredText,
} from '../utils/formValidation';
import {
  FieldErrorText,
  FieldStatusIcon,
  getValidatedInputClass,
  RequiredMark,
} from './ValidationIndicator';

type AdminSection =
  | 'overview'
  | 'users'
  | 'organizers'
  | 'events'
  | 'tickets'
  | 'financials'
  | 'reports'
  | 'regions'
  | 'audit';

type FinancialSubTab = 'transactions' | 'refunds' | 'commissions' | 'payouts';

export function AdminDashboard() {
  const {
    isAdmin,
    firebaseUser,
    profile,
    setProfile,
    events: catalogEvents,
    countries,
    currencies,
    commissionConfig,
    selectedCurrency,
    openScannerWithPayload,
    openEventDetail,
    triggerRefresh,
  } = useApp();

  const [section, setSection] = useState<AdminSection>('overview');
  const [financialTab, setFinancialTab] = useState<FinancialSubTab>('transactions');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Server-side Admin Verification & Account Diagnostics
  const [serverVerification, setServerVerification] = useState<ServerAdminVerificationResult | null>(null);
  const [verifyingServer, setVerifyingServer] = useState(false);
  const [accountDiagnostics, setAccountDiagnostics] = useState<AccountDiagnostics | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [loadingData, setLoadingData] = useState(false);

  // Core Firestore Admin Collections
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [organizers, setOrganizers] = useState<OrganizerProfile[]>([]);
  const [allEvents, setAllEvents] = useState<EventItem[]>([]);
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [refunds, setRefunds] = useState<RefundRecord[]>([]);
  const [payouts, setPayouts] = useState<PayoutRecord[]>([]);
  const [reviews, setReviews] = useState<ReviewRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [tickets, setTickets] = useState<TicketRecord[]>([]);

  // Feedback banners
  const [msg, setMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Search & Filter states
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState<'ALL' | UserRole>('ALL');
  const [userStatusFilter, setUserStatusFilter] = useState<'ALL' | UserProfile['status']>('ALL');
  const [selectedUserProfile, setSelectedUserProfile] = useState<UserProfile | null>(null);

  const [orgSearch, setOrgSearch] = useState('');
  const [orgStatusFilter, setOrgStatusFilter] = useState<'ALL' | OrganizerProfile['approvalStatus']>('ALL');
  const [selectedOrganizerForEvents, setSelectedOrganizerForEvents] = useState<OrganizerProfile | null>(null);

  const [eventSearch, setEventSearch] = useState('');
  const [eventStatusFilter, setEventStatusFilter] = useState<'ALL' | EventItem['status']>('ALL');
  const [confirmCancelEventId, setConfirmCancelEventId] = useState<string | null>(null);
  const [fixingFaisalabad, setFixingFaisalabad] = useState(false);

  // Admin Edit Event modal state
  const [editingEvent, setEditingEvent] = useState<EventItem | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editCity, setEditCity] = useState('');
  const [editCountry, setEditCountry] = useState('PK');
  const [editVenue, setEditVenue] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editCategoryGroup, setEditCategoryGroup] = useState<CategoryGroup>('SPORTS');
  const [editCategory, setEditCategory] = useState('Cricket');
  const [editEventFormat, setEditEventFormat] = useState<EventFormat>('tournament');
  const [editOrganizerName, setEditOrganizerName] = useState('');
  const [editStatus, setEditStatus] = useState<EventItem['status']>('published');
  const [editTournamentName, setEditTournamentName] = useState('');
  const [editTournamentGame, setEditTournamentGame] = useState('');
  const [editTournamentRegDeadline, setEditTournamentRegDeadline] = useState('');
  const [editTournamentPrizePool, setEditTournamentPrizePool] = useState('');
  const [editTournamentEntryFeeNote, setEditTournamentEntryFeeNote] = useState('');
  const [editTournamentMatchSchedule, setEditTournamentMatchSchedule] = useState('');
  const [editTournamentRulesSummary, setEditTournamentRulesSummary] = useState('');
  const [editTeamsInput, setEditTeamsInput] = useState('');
  const [savingEventEdit, setSavingEventEdit] = useState(false);

  // Admin Tournament Ops modal state
  const [tournamentOpsEventId, setTournamentOpsEventId] = useState<string | null>(null);
  const [adminTournamentTeams, setAdminTournamentTeams] = useState<TournamentTeamRegistration[]>([]);
  const [adminTournamentMatches, setAdminTournamentMatches] = useState<TournamentMatch[]>([]);

  const [ticketSearch, setTicketSearch] = useState('');
  const [ticketEntryFilter, setTicketEntryFilter] = useState<'ALL' | TicketRecord['entryStatus']>('ALL');
  const [ticketPaymentFilter, setTicketPaymentFilter] = useState<'ALL' | TicketRecord['paymentStatus']>('ALL');

  // Commission Config Form
  const [pct, setPct] = useState(commissionConfig.percentagePct);
  const [fixedFee, setFixedFee] = useState(commissionConfig.fixedTicketFeeUsd);
  const [sellerPct, setSellerPct] = useState(commissionConfig.defaultSellerCommissionPct);
  const [withdrawPct, setWithdrawPct] = useState(commissionConfig.withdrawalFeePct);

  // Country & Currency quick-add forms
  const [newCountryCode, setNewCountryCode] = useState('');
  const [newCountryName, setNewCountryName] = useState('');
  const [newCountryCur, setNewCountryCur] = useState('USD');
  const [newCountryTax, setNewCountryTax] = useState(10);

  const [newCurrencyCode, setNewCurrencyCode] = useState('');
  const [newCurrencySymbol, setNewCurrencySymbol] = useState('');
  const [newCurrencyName, setNewCurrencyName] = useState('');
  const [newCurrencyRate, setNewCurrencyRate] = useState(1);

  const [permTests, setPermTests] = useState<AdminPermissionTestResult[]>([]);
  const [runningPermTests, setRunningPermTests] = useState(false);
  const [syncingAdmin, setSyncingAdmin] = useState(false);
  const [updatingUid, setUpdatingUid] = useState<string | null>(null);

  const runServerVerification = useCallback(async () => {
    if (!firebaseUser) {
      setServerVerification(null);
      setAccountDiagnostics(null);
      return;
    }
    setVerifyingServer(true);
    try {
      const [srv, diag] = await Promise.all([
        verifyAdminSessionWithServer(),
        inspectCurrentAccountDiagnostics(),
      ]);
      setServerVerification(srv);
      setAccountDiagnostics(diag);
    } catch (err) {
      setServerVerification({
        authorized: false,
        error: 'SERVER_VERIFY_ERROR',
        message: err instanceof Error ? err.message : 'Unable to reach server-side admin verification.',
      });
    } finally {
      setVerifyingServer(false);
    }
  }, [firebaseUser]);

  const legacyFsdCheckedRef = useRef(false);

  const loadAdminData = useCallback(async () => {
    if (!isAdmin || !serverVerification?.authorized) {
      if (!isAdmin) {
        legacyFsdCheckedRef.current = false;
      }
      return;
    }
    setErrorMsg('');
    setLoadingData(true);
    try {
      let upgradeError = '';
      if (!legacyFsdCheckedRef.current) {
        legacyFsdCheckedRef.current = true;
        try {
          await upgradeLegacyFsdEventIfNeeded({ quiet: false });
        } catch (upgradeErr) {
          upgradeError = formatPermissionError(upgradeErr, 'Failed to update Faisalabad event record.');
        }
      }
      const data = await fetchAdminDashboardData();
      setUsers(data.users);
      setOrganizers(data.organizers);
      setAllEvents(data.events);
      setBookings(data.bookings);
      setPayments(data.payments);
      setRefunds(data.refunds);
      setPayouts(data.payouts);
      setReviews(data.reviews);
      setAuditLogs(data.auditLogs);
      setTickets(data.tickets);
      if (upgradeError) {
        setErrorMsg(upgradeError);
      } else if (data.failedCollections.length > 0) {
        setErrorMsg(
          `Firestore admin read denied on: ${data.failedCollections.join(', ')}. Ensure your Super Admin rules are deployed and active.`
        );
      }
    } catch (err) {
      setErrorMsg(formatPermissionError(err, 'Failed to load Super Admin dashboard records.'));
    } finally {
      setLoadingData(false);
    }
  }, [isAdmin, serverVerification?.authorized]);

  useEffect(() => {
    runServerVerification();
  }, [runServerVerification, profile?.role, profile?.status]);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  useEffect(() => {
    setPct(commissionConfig.percentagePct);
    setFixedFee(commissionConfig.fixedTicketFeeUsd);
    setSellerPct(commissionConfig.defaultSellerCommissionPct);
    setWithdrawPct(commissionConfig.withdrawalFeePct);
  }, [commissionConfig]);

  useEffect(() => {
    if (!tournamentOpsEventId || !isAdmin || !serverVerification?.authorized) {
      setAdminTournamentTeams([]);
      setAdminTournamentMatches([]);
      return;
    }
    const unsubTeams = subscribeAllTournamentTeams(setAdminTournamentTeams, (err) =>
      setErrorMsg(formatPermissionError(err, 'Failed loading tournament team registrations.'))
    );
    const unsubMatches = subscribeAllTournamentMatches(setAdminTournamentMatches, (err) =>
      setErrorMsg(formatPermissionError(err, 'Failed loading tournament match schedules.'))
    );
    return () => {
      unsubTeams();
      unsubMatches();
    };
  }, [tournamentOpsEventId, isAdmin, serverVerification?.authorized]);

  // Combined events list: authoritative Firestore admin events list, falling back to catalog if needed
  const eventsList = useMemo(() => {
    return allEvents.length > 0 ? allEvents : catalogEvents;
  }, [allEvents, catalogEvents]);

  // 8 Core Admin Dashboard Statistics
  const dashboardStats = useMemo(() => {
    const validBookings = bookings.filter((b) => b.status !== 'refunded' && b.status !== 'cancelled');
    const totalRevenueUsd = validBookings.reduce((sum, b) => sum + b.totalAmount, 0);
    const totalCommissionUsd = validBookings.reduce((sum, b) => sum + (b.platformFee ?? 0), 0);
    const totalTicketsSold = validBookings.reduce((sum, b) => sum + b.quantity, 0);

    const pendingOrganizers = organizers.filter((o) => o.approvalStatus === 'pending').length;
    const pendingKycUsers = users.filter((u) => u.status === 'pending_kyc' || u.kycStatus === 'pending').length;
    const draftEvents = eventsList.filter((e) => e.status === 'draft').length;
    const pendingPayouts = payouts.filter((p) => p.status === 'pending').length;
    const pendingRefunds = refunds.filter((r) => r.status === 'requested').length;
    const pendingApprovals = pendingOrganizers + pendingKycUsers + draftEvents + pendingPayouts + pendingRefunds;

    const suspendedUsers = users.filter((u) => u.status === 'suspended').length;
    const suspendedOrgs = organizers.filter((o) => o.approvalStatus === 'suspended').length;
    const suspendedAccounts = suspendedUsers + suspendedOrgs;

    return {
      totalUsers: users.length,
      totalOrganizers: organizers.length,
      totalEvents: eventsList.length,
      totalTicketsSold,
      totalRevenueUsd,
      totalCommissionUsd,
      pendingApprovals,
      suspendedAccounts,
      pendingOrganizers,
      pendingKycUsers,
      draftEvents,
      pendingPayouts,
      pendingRefunds,
    };
  }, [bookings, eventsList, organizers, payouts, refunds, users]);

  // Filtered Views
  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (userRoleFilter !== 'ALL' && u.role !== userRoleFilter) return false;
      if (userStatusFilter !== 'ALL' && u.status !== userStatusFilter) return false;
      if (!q) return true;
      return (
        (u.fullName || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.uid || '').toLowerCase().includes(q) ||
        (u.country || '').toLowerCase().includes(q)
      );
    });
  }, [users, userSearch, userRoleFilter, userStatusFilter]);

  const filteredOrganizers = useMemo(() => {
    const q = orgSearch.trim().toLowerCase();
    return organizers.filter((o) => {
      if (orgStatusFilter !== 'ALL' && o.approvalStatus !== orgStatusFilter) return false;
      if (!q) return true;
      return (
        (o.organizationName || '').toLowerCase().includes(q) ||
        (o.userId || '').toLowerCase().includes(q) ||
        (o.country || '').toLowerCase().includes(q)
      );
    });
  }, [organizers, orgSearch, orgStatusFilter]);

  const filteredEvents = useMemo(() => {
    const q = eventSearch.trim().toLowerCase();
    return eventsList.filter((e) => {
      if (eventStatusFilter !== 'ALL' && e.status !== eventStatusFilter) return false;
      if (!q) return true;
      return (
        (e.title || '').toLowerCase().includes(q) ||
        (e.organizerName || '').toLowerCase().includes(q) ||
        (e.city || '').toLowerCase().includes(q) ||
        (e.country || '').toLowerCase().includes(q) ||
        (e.id || '').toLowerCase().includes(q)
      );
    });
  }, [eventsList, eventSearch, eventStatusFilter]);

  const filteredTickets = useMemo(() => {
    const q = ticketSearch.trim().toLowerCase();
    return tickets.filter((tkt) => {
      if (ticketEntryFilter !== 'ALL' && tkt.entryStatus !== ticketEntryFilter) return false;
      if (ticketPaymentFilter !== 'ALL' && tkt.paymentStatus !== ticketPaymentFilter) return false;
      if (!q) return true;
      return (
        (tkt.ticketNumber || '').toLowerCase().includes(q) ||
        (tkt.customerName || '').toLowerCase().includes(q) ||
        (tkt.eventTitle || '').toLowerCase().includes(q) ||
        (tkt.userId || '').toLowerCase().includes(q)
      );
    });
  }, [tickets, ticketSearch, ticketEntryFilter, ticketPaymentFilter]);

  // Validation hooks for Commission, Country, Currency
  const pctVal = validateNumberRange(pct, 0, 50, 'Platform commission %');
  const fixedFeeVal = validateNumberRange(fixedFee, 0, 100, 'Fixed ticket fee');
  const sellerPctVal = validateNumberRange(sellerPct, 0, 50, 'Seller commission %');
  const withdrawPctVal = validateNumberRange(withdrawPct, 0, 25, 'Withdrawal fee %');
  const isCommissionValid = pctVal.valid && fixedFeeVal.valid && sellerPctVal.valid && withdrawPctVal.valid;

  const countryIsoVal = validatePatternCode(newCountryCode, 'Country ISO code', 'iso');
  const countryNameVal = validateRequiredText(newCountryName, 'Country name', 2, 80);
  const countryCurVal = validatePatternCode(newCountryCur, 'Currency code', 'currency');
  const countryTaxVal = validateNumberRange(newCountryTax, 0, 50, 'Tax rate %');
  const isCountryValid = countryIsoVal.valid && countryNameVal.valid && countryCurVal.valid && countryTaxVal.valid;

  const currencyCodeVal = validatePatternCode(newCurrencyCode, 'Currency code', 'currency');
  const currencySymbolVal = validateRequiredText(newCurrencySymbol, 'Currency symbol', 1, 8);
  const currencyNameVal = validateRequiredText(newCurrencyName, 'Currency name', 2, 60);
  const currencyRateVal = validateNumberRange(newCurrencyRate, 0, 100000, 'Exchange rate', true);
  const isCurrencyValid =
    currencyCodeVal.valid && currencySymbolVal.valid && currencyNameVal.valid && currencyRateVal.valid;

  const handleAdminGoogleSignIn = async () => {
    setErrorMsg('');
    setMsg('');
    setAuthBusy(true);
    try {
      await signInWithGooglePopup();
      await runServerVerification();
    } catch (err) {
      setErrorMsg(formatPermissionError(err, 'Firebase sign-in failed or popup was closed.'));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleInitializePrimaryAdmin = async () => {
    setErrorMsg('');
    setMsg('');
    setSyncingAdmin(true);
    try {
      const res = await initializeBootstrapSuperAdmin();
      setProfile(res.profile);
      setAccountDiagnostics(res.diagnostics);
      await runServerVerification();
      setMsg(`Super Admin initialized and verified for UID ${res.diagnostics.uid}.`);
    } catch (err) {
      setErrorMsg(formatPermissionError(err, 'Failed to initialize Super Admin account.'));
    } finally {
      setSyncingAdmin(false);
    }
  };

  // 1. SECURE ADMIN LOGIN & SERVER-SIDE VERIFICATION GATE
  if (!firebaseUser || !isAdmin || !serverVerification?.authorized) {
    const isBootstrap = isBootstrapAdminEmail(firebaseUser?.email);
    const needsBootstrapInit =
      Boolean(firebaseUser) &&
      isBootstrap &&
      (!accountDiagnostics?.profileExists ||
        accountDiagnostics.assignedRole !== 'super_admin' ||
        accountDiagnostics.accountStatus !== 'active' ||
        !accountDiagnostics.hasAdminDoc);

    return (
      <div className="min-h-[calc(100vh-4rem)] bg-slate-50 py-12 px-4 sm:px-6 flex items-center justify-center">
        <div className="w-full max-w-xl bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
          <div className="bg-[#09142B] text-white px-6 py-6 border-b border-white/10">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#2563EB]/20 border border-[#2563EB]/40 flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5 text-[#EAB308]" />
              </div>
              <div>
                <h1 className="font-display text-xl font-bold tracking-tight">Super Admin Portal Login</h1>
                <p className="text-xs text-slate-300 mt-0.5">
                  Firebase Authentication · Server-Side JWT & Role Verification
                </p>
              </div>
            </div>
          </div>

          <div className="p-6 space-y-5 text-sm">
            {!firebaseUser ? (
              <div className="space-y-4">
                <p className="text-slate-600 text-xs leading-relaxed">
                  Access to the Global Ticket Pro Super Admin Console is strictly restricted to verified{' '}
                  <span className="font-mono text-[#09142B] font-semibold">super_admin</span> accounts. Sign in with
                  your authorized Google account to verify your Firebase UID and server session.
                </p>

                <button
                  type="button"
                  disabled={authBusy}
                  onClick={handleAdminGoogleSignIn}
                  className="w-full py-3 px-4 bg-[#2563EB] hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                >
                  {authBusy ? 'Authenticating with Firebase...' : 'Sign In with Firebase Google Auth'}
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Authenticated Email</span>
                    <span className="font-medium text-[#09142B]">{firebaseUser.email || 'Unknown'}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 shrink-0">Firebase UID</span>
                    <span className="font-mono text-[11px] text-[#09142B] truncate">{firebaseUser.uid}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Email Verified Claim</span>
                    <span
                      className={`font-mono font-semibold ${
                        firebaseUser.emailVerified ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {firebaseUser.emailVerified ? 'Verified' : 'Unverified'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Firestore Role / Status</span>
                    <span className="font-mono font-semibold text-[#09142B]">
                      {profile?.role || accountDiagnostics?.assignedRole || 'none'} ·{' '}
                      {profile?.status || accountDiagnostics?.accountStatus || 'unknown'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Server-Side Verification</span>
                    <span
                      className={`font-mono font-semibold ${
                        verifyingServer
                          ? 'text-slate-500'
                          : serverVerification?.authorized
                            ? 'text-emerald-700'
                            : 'text-red-700'
                      }`}
                    >
                      {verifyingServer
                        ? 'Checking JWT...'
                        : serverVerification?.authorized
                          ? 'Authorized'
                          : serverVerification?.error || 'Denied'}
                    </span>
                  </div>
                </div>

                {serverVerification && !serverVerification.authorized && (
                  <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-900 flex items-start gap-2.5">
                    <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <div className="font-semibold">Authorization Denied</div>
                      <div>{serverVerification.message || 'Your account does not have Super Admin privileges.'}</div>
                    </div>
                  </div>
                )}

                {needsBootstrapInit && (
                  <div className="p-3.5 bg-blue-50 border border-blue-200 rounded-lg text-xs text-[#09142B] space-y-2.5">
                    <div className="font-semibold">Primary Super Admin Initialization Required</div>
                    <p className="text-slate-600 leading-relaxed">
                      Your email matches the designated bootstrap administrator ({BOOTSTRAP_ADMIN_EMAIL}). Initialize
                      your <span className="font-mono">/users/{'{uid}'}</span> and{' '}
                      <span className="font-mono">/admins/{'{uid}'}</span> records in Firestore to unlock the console.
                    </p>
                    <button
                      type="button"
                      disabled={syncingAdmin}
                      onClick={handleInitializePrimaryAdmin}
                      className="w-full py-2.5 px-4 bg-[#09142B] hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      {syncingAdmin ? 'Initializing Super Admin...' : 'Initialize Primary Super Admin Account'}
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    disabled={verifyingServer}
                    onClick={runServerVerification}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-4 bg-[#2563EB] hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${verifyingServer ? 'animate-spin' : ''}`} />
                    {verifyingServer ? 'Verifying...' : 'Re-verify Server Session'}
                  </button>
                  <button
                    type="button"
                    onClick={() => signOutAccount()}
                    className="inline-flex items-center justify-center gap-1.5 py-2.5 px-4 border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign Out & Switch Account
                  </button>
                </div>
              </div>
            )}

            {errorMsg && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800 font-medium">
                {errorMsg}
              </div>
            )}
            {msg && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 font-medium">
                {msg}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Action Handlers
  const saveCommissionSettings = async () => {
    if (!isCommissionValid) return;
    setErrorMsg('');
    setMsg('');
    try {
      await updateDoc(doc(db, 'commissions', 'default'), {
        percentagePct: pct,
        fixedTicketFeeUsd: fixedFee,
        defaultSellerCommissionPct: sellerPct,
        withdrawalFeePct: withdrawPct,
        updatedAt: new Date().toISOString(),
      });
      await logSecurityAudit('UPDATE_COMMISSION_RULES', 'commissions', 'default', 'warning', `Set ${pct}% + $${fixedFee}`);
      setMsg('Platform commission structure updated.');
    } catch (err) {
      setErrorMsg(formatPermissionError(err, 'Failed to update commission settings.'));
    }
  };

  const handleAccountControl = async (
    u: UserProfile,
    changes: { status?: UserProfile['status']; role?: UserRole; kycStatus?: UserProfile['kycStatus'] },
    summaryLabel: string
  ) => {
    setErrorMsg('');
    setMsg('');
    setUpdatingUid(u.uid);
    try {
      await adminUpdateUserAccountControl(u, changes);
      setMsg(`${u.fullName} (${u.email}): ${summaryLabel}`);
      if (selectedUserProfile?.uid === u.uid) {
        setSelectedUserProfile({ ...u, ...changes });
      }
      await loadAdminData();
    } catch (err) {
      setErrorMsg(formatPermissionError(err, 'Failed to update account activation or role.'));
    } finally {
      setUpdatingUid(null);
    }
  };

  const handleOrganizerApproval = async (
    org: OrganizerProfile,
    approvalStatus: OrganizerProfile['approvalStatus']
  ) => {
    setErrorMsg('');
    setMsg('');
    try {
      await adminUpdateOrganizerStatus(org, approvalStatus);
      setMsg(`Organizer "${org.organizationName}" set to ${approvalStatus}.`);
      await loadAdminData();
    } catch (err) {
      setErrorMsg(formatPermissionError(err, 'Failed to update organizer status.'));
    }
  };

  const handleEventStatusChange = async (evt: EventItem, nextStatus: EventItem['status']) => {
    setErrorMsg('');
    setMsg('');
    try {
      await adminUpdateEventFlags(evt.id, { status: nextStatus });
      await logSecurityAudit('ADMIN_EVENT_STATUS', 'events', evt.id, nextStatus === 'cancelled' || nextStatus === 'rejected' ? 'warning' : 'info', `${evt.title} -> ${nextStatus}`);
      setConfirmCancelEventId(null);
      setMsg(`Event "${evt.title}" updated to ${nextStatus}.`);
      triggerRefresh();
      await loadAdminData();
    } catch (err) {
      setErrorMsg(formatPermissionError(err, 'Failed to update event status.'));
    }
  };

  const openEditEventModal = (evt: EventItem) => {
    setErrorMsg('');
    setMsg('');
    setEditingEvent(evt);
    setEditTitle(evt.title || '');
    setEditCity(evt.city || '');
    setEditCountry(evt.country || 'PK');
    setEditVenue(evt.venue || '');
    setEditDate(evt.eventDate || '');
    setEditCategoryGroup(evt.categoryGroup || 'SPORTS');
    setEditCategory(evt.category || 'Cricket');
    setEditEventFormat(
      evt.eventFormat ||
        (evt.tournamentMeta
          ? 'tournament'
          : evt.festivalMeta
            ? 'festival'
            : getSuggestedFormatForCategory(evt.categoryGroup || 'SPORTS', evt.category || 'Cricket'))
    );
    setEditOrganizerName(evt.organizerName || '');
    setEditStatus(evt.status || 'published');
    setEditTournamentName(evt.tournamentMeta?.tournamentName || '');
    setEditTournamentGame(evt.tournamentMeta?.gameOrSport || evt.category || '');
    setEditTournamentRegDeadline(evt.tournamentMeta?.registrationDeadline || '');
    setEditTournamentPrizePool(evt.tournamentMeta?.prizePool || '');
    setEditTournamentEntryFeeNote(evt.tournamentMeta?.entryFeeNote || '');
    setEditTournamentMatchSchedule(evt.tournamentMeta?.matchSchedule || '');
    setEditTournamentRulesSummary(evt.tournamentMeta?.tournamentRulesSummary || '');
    setEditTeamsInput((evt.participatingTeams || []).join(', '));
  };

  const handleSaveAdminEventEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEvent) return;
    setErrorMsg('');
    setMsg('');
    setSavingEventEdit(true);
    try {
      const parsedTeams = editTeamsInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 24);
      const hasAnyTournamentMetaInput = Boolean(
        editTournamentName.trim() ||
          editTournamentGame.trim() !== (editingEvent.category || '') ||
          editTournamentRegDeadline.trim() ||
          editTournamentMatchSchedule.trim() ||
          editTournamentRulesSummary.trim() ||
          editTournamentPrizePool.trim() ||
          editTournamentEntryFeeNote.trim() ||
          editingEvent.tournamentMeta
      );
      await updateEventDetails(editingEvent.id, {
        title: editTitle.trim(),
        city: editCity.trim(),
        country: editCountry.trim(),
        venue: editVenue.trim(),
        eventDate: editDate.trim(),
        categoryGroup: editCategoryGroup,
        category: editCategory.trim(),
        eventFormat: editEventFormat,
        ...(editEventFormat === 'tournament'
          ? {
              ...(hasAnyTournamentMetaInput
                ? {
                    tournamentMeta: {
                      tournamentName: (editTournamentName.trim() || editTitle.trim()).slice(0, 160),
                      gameOrSport: (editTournamentGame.trim() || editCategory.trim()).slice(0, 80),
                      registrationDeadline: editTournamentRegDeadline.trim().slice(0, 40),
                      matchSchedule: editTournamentMatchSchedule.trim().slice(0, 1000),
                      tournamentRulesSummary: editTournamentRulesSummary.trim().slice(0, 1500),
                      prizePool: editTournamentPrizePool.trim().slice(0, 120),
                      entryFeeNote: editTournamentEntryFeeNote.trim().slice(0, 200),
                    },
                  }
                : {}),
              participatingTeams: parsedTeams,
            }
          : {}),
        organizerName: editOrganizerName.trim(),
        status: editStatus,
      });
      await logSecurityAudit(
        'ADMIN_EVENT_EDIT',
        'events',
        editingEvent.id,
        'info',
        `Updated details for ${editTitle.trim()}`
      );
      setMsg(`Updated "${editTitle.trim()}" (${editingEvent.id}) in Firestore.`);
      setEditingEvent(null);
      triggerRefresh();
      await loadAdminData();
    } catch (err) {
      setErrorMsg(formatPermissionError(err, 'Failed to save event changes.'));
    } finally {
      setSavingEventEdit(false);
    }
  };

  const handleFixFaisalabadEvent = async () => {
    setErrorMsg('');
    setMsg('');
    setFixingFaisalabad(true);
    try {
      const updated = await upgradeLegacyFsdEventIfNeeded({ quiet: false });
      await logSecurityAudit(
        'ADMIN_FIX_FAISALABAD_EVENT',
        'events',
        LEGACY_FSD_EVENT_ID,
        'info',
        updated ? 'Applied Faisalabad International Cricket Tournament 2027 details' : 'Already up to date'
      );
      setMsg(
        updated
          ? 'Faisalabad International Cricket Tournament 2027 updated and verified in Firestore.'
          : 'Faisalabad event already matches the verified details.'
      );
      triggerRefresh();
      await loadAdminData();
    } catch (err) {
      setErrorMsg(formatPermissionError(err, 'Failed to update Faisalabad event record.'));
    } finally {
      setFixingFaisalabad(false);
    }
  };

  const handleRunPermissionTests = async () => {
    setErrorMsg('');
    setMsg('');
    setRunningPermTests(true);
    try {
      const results = await runAdminPermissionsSelfTest();
      setPermTests(results);
      const passedCount = results.filter((r) => r.passed).length;
      if (passedCount === results.length) {
        setMsg(`All ${results.length}/${results.length} Super Admin permission checks passed.`);
      } else {
        setErrorMsg(`${results.length - passedCount} Super Admin permission check(s) failed.`);
      }
      await loadAdminData();
    } catch (err) {
      setErrorMsg(formatPermissionError(err, 'Failed to run Super Admin permissions self-test.'));
    } finally {
      setRunningPermTests(false);
    }
  };

  const updatePayoutStatus = async (p: PayoutRecord, status: PayoutRecord['status']) => {
    setErrorMsg('');
    try {
      await adminUpdatePayoutStatusAndWallet(p, status);
      await logSecurityAudit('PAYOUT_DECISION', 'payouts', p.id, 'warning', `Payout ${status}`);
      setMsg(`Payout ${p.id} marked ${status} and wallet reconciled.`);
      await loadAdminData();
    } catch (err) {
      setErrorMsg(formatPermissionError(err, 'Failed to update payout status.'));
    }
  };

  const navItems: { id: AdminSection; label: string; Icon: typeof LayoutDashboard; count?: number }[] = [
    { id: 'overview', label: 'Overview', Icon: LayoutDashboard },
    { id: 'users', label: 'Users', Icon: Users, count: users.length },
    { id: 'organizers', label: 'Organizers', Icon: Building2, count: dashboardStats.pendingOrganizers || undefined },
    { id: 'events', label: 'Events', Icon: Calendar, count: eventsList.length },
    { id: 'tickets', label: 'Tickets & QR', Icon: Ticket, count: tickets.length },
    {
      id: 'financials',
      label: 'Financials',
      Icon: CreditCard,
      count: dashboardStats.pendingPayouts + dashboardStats.pendingRefunds || undefined,
    },
    { id: 'reports', label: 'Sales Reports', Icon: BarChart3 },
    { id: 'regions', label: 'Regions & FX', Icon: Globe },
    { id: 'audit', label: 'Audit Logs', Icon: FileText },
  ];

  const sectionTitleMap: Record<AdminSection, string> = {
    overview: 'Executive Overview',
    users: 'User Management',
    organizers: 'Organizer Management',
    events: 'Event Management',
    tickets: 'Ticket & QR Monitoring',
    financials: 'Financial Management',
    reports: 'Daily & Monthly Sales Reports',
    regions: 'Countries & Multi-Currency FX',
    audit: 'Security Audit Logs',
  };

  const statusToneClass = (status: string) => {
    if (['active', 'approved', 'published', 'succeeded', 'paid', 'valid', 'confirmed'].includes(status)) {
      return 'text-emerald-700';
    }
    if (['suspended', 'rejected', 'cancelled', 'failed'].includes(status)) {
      return 'text-red-700';
    }
    if (['pending', 'pending_kyc', 'requested', 'draft', 'paused'].includes(status)) {
      return 'text-amber-700';
    }
    return 'text-slate-700';
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-slate-50 flex">
      {/* Desktop Dark Blue Sidebar Navigation */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col bg-[#09142B] text-white border-r border-white/10">
        <div className="px-5 py-5 border-b border-white/10">
          <div className="text-xs font-medium text-slate-400">Super Admin Console</div>
          <div className="font-display text-base font-bold text-white mt-0.5 truncate">
            {profile?.fullName || 'Super Admin'}
          </div>
          <div className="font-mono text-[11px] text-slate-400 truncate mt-0.5">
            UID {firebaseUser.uid.slice(0, 14)}
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {navItems.map(({ id, label, Icon, count }) => {
            const active = section === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setSection(id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#2563EB] text-white'
                    : 'text-slate-300 hover:bg-white/5 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{label}</span>
                </span>
                {typeof count === 'number' && count > 0 && (
                  <span className="font-mono tabular-nums text-[11px] opacity-85 ml-2">{count}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 space-y-2">
          <button
            type="button"
            onClick={async () => {
              setErrorMsg('');
              try {
                const res = await seedInitialMarketplaceCatalog(firebaseUser.uid, {
                  forceSync: true,
                  throwIfNotAdmin: true,
                });
                setMsg(
                  res.createdEventsCount > 0 || res.createdTiersCount > 0 || res.createdRulesCount > 0
                    ? `Catalog synced (${res.createdEventsCount} events, ${res.createdTiersCount} tiers, ${res.createdRulesCount} rules added).`
                    : 'Marketplace seed catalog verified & already up to date.'
                );
                await loadAdminData();
              } catch (err) {
                setErrorMsg(formatPermissionError(err, 'Failed to synchronize seed catalog.'));
              }
            }}
            className="w-full py-2 px-3 bg-white/10 hover:bg-white/15 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
          >
            Sync Global Catalog
          </button>
          <button
            type="button"
            onClick={() => signOutAccount()}
            className="w-full flex items-center justify-center gap-1.5 py-2 px-3 text-slate-300 hover:text-white hover:bg-white/5 text-xs font-medium rounded-lg transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative w-64 max-w-[80vw] bg-[#09142B] text-white flex flex-col h-full z-10">
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <div>
                <div className="text-xs text-slate-400">Super Admin Console</div>
                <div className="font-display text-sm font-bold text-white">{profile?.fullName || 'Super Admin'}</div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
              {navItems.map(({ id, label, Icon, count }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setSection(id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    section === id ? 'bg-[#2563EB] text-white' : 'text-slate-300 hover:bg-white/5'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="w-4 h-4" />
                    {label}
                  </span>
                  {typeof count === 'number' && count > 0 && (
                    <span className="font-mono tabular-nums text-[11px]">{count}</span>
                  )}
                </button>
              ))}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Workspace Header */}
        <header className="bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-[#09142B] hover:bg-slate-100 rounded-lg cursor-pointer"
              aria-label="Open admin menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span>Super Admin</span>
                <span aria-hidden="true">/</span>
                <span className="font-semibold text-[#09142B] truncate">{sectionTitleMap[section]}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="hidden sm:flex items-center gap-1.5 text-xs text-emerald-700 font-medium">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span className="whitespace-nowrap">Server Verified · {firebaseUser.email}</span>
            </div>
            <button
              type="button"
              disabled={loadingData}
              onClick={loadAdminData}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#09142B] hover:bg-slate-800 disabled:opacity-50 text-white rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
              Refresh Data
            </button>
          </div>
        </header>

        <div className="flex-1 p-4 sm:p-6 lg:p-8 pb-24 space-y-6 max-w-7xl w-full mx-auto">
          {errorMsg && (
            <div className="p-3.5 bg-red-50 border border-red-200 rounded-xl text-xs text-red-900 font-medium flex items-center justify-between gap-3">
              <span>{errorMsg}</span>
              <button type="button" onClick={() => setErrorMsg('')} className="text-red-700 hover:underline cursor-pointer">
                Dismiss
              </button>
            </div>
          )}
          {msg && (
            <div className="p-3.5 bg-blue-50 border border-blue-200 rounded-xl text-xs text-[#09142B] font-medium flex items-center justify-between gap-3">
              <span>{msg}</span>
              <button type="button" onClick={() => setMsg('')} className="text-[#2563EB] hover:underline cursor-pointer">
                Dismiss
              </button>
            </div>
          )}

          {/* 2. OVERVIEW SECTION */}
          {section === 'overview' && (
            <div className="space-y-6">
              {/* 8 Required KPI Statistics Cards */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {[
                  { label: 'Total Users', value: String(dashboardStats.totalUsers), sub: 'Registered accounts' },
                  { label: 'Total Organizers', value: String(dashboardStats.totalOrganizers), sub: `${dashboardStats.pendingOrganizers} pending review` },
                  { label: 'Total Events', value: String(dashboardStats.totalEvents), sub: `${dashboardStats.draftEvents} drafts` },
                  { label: 'Total Tickets Sold', value: String(dashboardStats.totalTicketsSold), sub: `${tickets.length} QR passes issued` },
                  {
                    label: 'Total Revenue',
                    value: formatCurrencyValue(dashboardStats.totalRevenueUsd, selectedCurrency, currencies),
                    sub: 'Confirmed gross sales',
                  },
                  {
                    label: 'Total Platform Commission',
                    value: formatCurrencyValue(dashboardStats.totalCommissionUsd, selectedCurrency, currencies),
                    sub: `${commissionConfig.percentagePct}% + $${commissionConfig.fixedTicketFeeUsd}/ticket`,
                  },
                  {
                    label: 'Pending Approvals',
                    value: String(dashboardStats.pendingApprovals),
                    sub: 'Organizers, KYC, payouts & refunds',
                  },
                  {
                    label: 'Suspended Accounts',
                    value: String(dashboardStats.suspendedAccounts),
                    sub: 'Restricted user & organizer profiles',
                  },
                ].map((kpi) => (
                  <div key={kpi.label} className="bg-white border border-slate-200 rounded-xl p-4">
                    <div className="text-xs font-medium text-slate-500">{kpi.label}</div>
                    <div className="font-mono tabular-nums text-2xl font-bold text-[#09142B] mt-1">{kpi.value}</div>
                    <div className="text-[11px] text-slate-500 mt-1">{kpi.sub}</div>
                  </div>
                ))}
              </div>

              {/* Server Verification & Security Diagnostic Strip */}
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-base font-bold text-[#09142B]">
                      Super Admin Security & Permission Verification
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Signed in as <span className="font-medium text-[#09142B]">{firebaseUser.email}</span> · UID{' '}
                      <span className="font-mono text-[#09142B]">{firebaseUser.uid}</span> · Server Verified{' '}
                      <span className="font-mono">
                        {serverVerification.verifiedAt ? new Date(serverVerification.verifiedAt).toLocaleTimeString() : 'Active'}
                      </span>
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {isBootstrapAdminEmail(firebaseUser.email) && (
                      <button
                        type="button"
                        disabled={syncingAdmin}
                        onClick={handleInitializePrimaryAdmin}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${syncingAdmin ? 'animate-spin' : ''}`} />
                        {syncingAdmin ? 'Syncing...' : 'Sync Admin Registry'}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={runningPermTests}
                      onClick={handleRunPermissionTests}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#2563EB] hover:bg-blue-700 text-white rounded-lg cursor-pointer disabled:opacity-50"
                    >
                      <PlayCircle className="w-3.5 h-3.5" />
                      {runningPermTests ? 'Running Tests...' : 'Run Admin Permission Tests'}
                    </button>
                  </div>
                </div>

                {permTests.length > 0 && (
                  <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
                    {permTests.map((tRes) => {
                      const isWide = tRes.detail.includes('\n') || tRes.detail.length > 180;
                      return (
                        <div
                          key={tRes.name}
                          className={`p-3 rounded-lg border text-xs space-y-1 ${
                            isWide ? 'sm:col-span-2 lg:col-span-4' : ''
                          } ${
                            tRes.passed
                              ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                              : 'bg-red-50 border-red-200 text-red-950'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 font-semibold">
                            {tRes.passed ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            ) : (
                              <AlertCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                            )}
                            <span className="truncate">{tRes.name}</span>
                          </div>
                          <div className="text-[11px] font-mono break-all whitespace-pre-wrap opacity-90">{tRes.detail}</div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Action Queues & Recent Activity */}
              <div className="grid lg:grid-cols-2 gap-6">
                <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-base font-bold text-[#09142B]">Recent Payments</h2>
                    <button
                      type="button"
                      onClick={() => setSection('financials')}
                      className="text-xs font-semibold text-[#2563EB] hover:underline cursor-pointer"
                    >
                      View All
                    </button>
                  </div>
                  {payments.length === 0 ? (
                    <p className="text-xs text-slate-500">No payments processed yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 text-xs">
                      {payments.slice(0, 8).map((p) => (
                        <div key={p.id} className="py-2.5 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-mono text-[#09142B] truncate">{p.id}</div>
                            <div className="text-slate-500">
                              {p.provider.toUpperCase()} · {new Date(p.createdAt).toLocaleDateString()}
                            </div>
                          </div>
                          <span className="font-mono tabular-nums font-bold text-[#09142B]">
                            ${p.amount.toFixed(2)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                  <h2 className="font-display text-base font-bold text-[#09142B]">Pending Refunds & Reported Reviews</h2>
                  <div className="space-y-2 text-xs">
                    {refunds.filter((r) => r.status === 'requested').length === 0 ? (
                      <p className="text-slate-500">No pending refund requests.</p>
                    ) : (
                      refunds
                        .filter((r) => r.status === 'requested')
                        .map((r) => (
                          <div
                            key={r.id}
                            className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between gap-3"
                          >
                            <div>
                              <div className="font-mono font-bold text-[#09142B]">
                                {r.bookingId} · ${r.amount.toFixed(2)}
                              </div>
                              <div className="text-slate-600">{r.reason}</div>
                            </div>
                            <div className="flex gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={async () => {
                                  setErrorMsg('');
                                  try {
                                    await approveOrRejectRefundWithBookingSync(r, 'approved');
                                    setMsg(`Refund ${r.id} approved.`);
                                    await loadAdminData();
                                  } catch (err) {
                                    setErrorMsg(formatPermissionError(err, 'Failed to approve refund.'));
                                  }
                                }}
                                className="px-2.5 py-1 bg-emerald-700 text-white rounded font-semibold cursor-pointer"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  setErrorMsg('');
                                  try {
                                    await approveOrRejectRefundWithBookingSync(r, 'rejected');
                                    setMsg(`Refund ${r.id} rejected.`);
                                    await loadAdminData();
                                  } catch (err) {
                                    setErrorMsg(formatPermissionError(err, 'Failed to reject refund.'));
                                  }
                                }}
                                className="px-2.5 py-1 bg-red-600 text-white rounded font-semibold cursor-pointer"
                              >
                                Reject
                              </button>
                            </div>
                          </div>
                        ))
                    )}
                  </div>

                  {reviews.filter((r) => r.reported).length > 0 && (
                    <div className="pt-3 border-t border-slate-100 space-y-2 text-xs">
                      <div className="font-semibold text-[#09142B]">
                        Reported Reviews ({reviews.filter((r) => r.reported).length})
                      </div>
                      {reviews
                        .filter((r) => r.reported)
                        .map((rev) => (
                          <div
                            key={rev.id}
                            className="p-3 bg-amber-50 border border-amber-200 rounded-lg flex items-center justify-between gap-3"
                          >
                            <div>
                              <div className="font-semibold text-[#09142B]">
                                {rev.authorName} ({rev.rating}/5)
                              </div>
                              <div className="text-slate-700">{rev.comment}</div>
                            </div>
                            <div className="flex gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={async () => {
                                  setErrorMsg('');
                                  try {
                                    await adminModerateReview(rev.id, 'clear');
                                    await loadAdminData();
                                  } catch (err) {
                                    setErrorMsg(formatPermissionError(err, 'Failed to moderate review.'));
                                  }
                                }}
                                className="px-2.5 py-1 bg-white border border-slate-200 rounded font-semibold cursor-pointer"
                              >
                                Keep
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  setErrorMsg('');
                                  try {
                                    await adminModerateReview(rev.id, 'delete');
                                    await loadAdminData();
                                  } catch (err) {
                                    setErrorMsg(formatPermissionError(err, 'Failed to delete review.'));
                                  }
                                }}
                                className="px-2.5 py-1 bg-red-600 text-white rounded font-semibold cursor-pointer"
                              >
                                Remove
                              </button>
                            </div>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 3. USER MANAGEMENT */}
          {section === 'users' && (
            <div className="space-y-4">
              <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Search users by name, email, UID, or country..."
                    className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <select
                    value={userRoleFilter}
                    onChange={(e) => setUserRoleFilter(e.target.value as 'ALL' | UserRole)}
                    className="px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="ALL">All Roles</option>
                    <option value="customer">customer</option>
                    <option value="organizer">organizer</option>
                    <option value="seller">seller</option>
                    <option value="player">player</option>
                    <option value="super_admin">super_admin</option>
                  </select>
                  <select
                    value={userStatusFilter}
                    onChange={(e) => setUserStatusFilter(e.target.value as 'ALL' | UserProfile['status'])}
                    className="px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="active">active</option>
                    <option value="pending_kyc">pending_kyc</option>
                    <option value="suspended">suspended</option>
                  </select>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
                <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                  <h2 className="font-display text-sm font-bold text-[#09142B]">
                    Registered Accounts ({filteredUsers.length} of {users.length})
                  </h2>
                  <span className="text-xs text-slate-500">Super Admin role & activation control</span>
                </div>
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-3 px-4 font-semibold">User & Firebase UID</th>
                      <th className="py-3 px-4 font-semibold">Assigned Role</th>
                      <th className="py-3 px-4 font-semibold">Country</th>
                      <th className="py-3 px-4 font-semibold">KYC</th>
                      <th className="py-3 px-4 font-semibold">Status</th>
                      <th className="py-3 px-4 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredUsers.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-slate-500">
                          No user accounts match the current search or filters.
                        </td>
                      </tr>
                    ) : (
                      filteredUsers.map((u) => {
                        const isBootstrapOwner = isBootstrapAdminEmail(u.email);
                        const isBusy = updatingUid === u.uid;
                        return (
                          <tr key={u.uid} className="hover:bg-slate-50">
                            <td className="py-3 px-4">
                              <div className="font-semibold text-[#09142B]">{u.fullName}</div>
                              <div className="text-slate-500">{u.email}</div>
                              <div className="font-mono text-[11px] text-slate-400">UID: {u.uid}</div>
                            </td>
                            <td className="py-3 px-4">
                              <select
                                value={u.role}
                                disabled={isBootstrapOwner || isBusy}
                                onChange={(e) => {
                                  const nextRole = e.target.value as UserRole;
                                  if (nextRole !== u.role) {
                                    handleAccountControl(u, { role: nextRole }, `Assigned role ${nextRole}`);
                                  }
                                }}
                                className="px-2 py-1 border border-slate-200 rounded bg-white font-mono text-xs disabled:bg-slate-100 disabled:text-slate-500"
                              >
                                <option value="customer">customer</option>
                                <option value="organizer">organizer</option>
                                <option value="seller">seller</option>
                                <option value="player">player</option>
                                <option value="super_admin">super_admin</option>
                              </select>
                            </td>
                            <td className="py-3 px-4">{u.country}</td>
                            <td className="py-3 px-4 uppercase font-semibold">{u.kycStatus}</td>
                            <td className={`py-3 px-4 font-mono uppercase font-semibold ${statusToneClass(u.status)}`}>
                              {u.status}
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap space-x-2.5">
                              <button
                                type="button"
                                onClick={() => setSelectedUserProfile(u)}
                                className="inline-flex items-center gap-1 text-[#09142B] font-semibold hover:underline cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                Profile
                              </button>
                              {u.kycStatus !== 'verified' && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleAccountControl(u, { kycStatus: 'verified' }, 'KYC verified')}
                                  className="text-[#2563EB] font-semibold hover:underline disabled:opacity-40 cursor-pointer"
                                >
                                  Verify KYC
                                </button>
                              )}
                              {u.status !== 'active' && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleAccountControl(u, { status: 'active' }, 'Account activated')}
                                  className="text-emerald-700 font-semibold hover:underline disabled:opacity-40 cursor-pointer"
                                >
                                  Activate
                                </button>
                              )}
                              {!isBootstrapOwner && u.status !== 'suspended' && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleAccountControl(u, { status: 'suspended' }, 'Account suspended')}
                                  className="text-red-600 font-semibold hover:underline disabled:opacity-40 cursor-pointer"
                                >
                                  Suspend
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

          {/* 4. ORGANIZER MANAGEMENT */}
          {section === 'organizers' && (
            <div className="space-y-4">
              <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={orgSearch}
                    onChange={(e) => setOrgSearch(e.target.value)}
                    placeholder="Search organizers by name, country, or UID..."
                    className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
                <select
                  value={orgStatusFilter}
                  onChange={(e) => setOrgStatusFilter(e.target.value as 'ALL' | OrganizerProfile['approvalStatus'])}
                  className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="ALL">All Approval States</option>
                  <option value="pending">pending</option>
                  <option value="approved">approved</option>
                  <option value="rejected">rejected</option>
                  <option value="suspended">suspended</option>
                </select>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
                <div className="px-4 py-3 border-b border-slate-200 font-display text-sm font-bold text-[#09142B]">
                  Organizer Directory ({filteredOrganizers.length})
                </div>
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Organization</th>
                      <th className="py-3 px-4 font-semibold">Location & Plan</th>
                      <th className="py-3 px-4 font-semibold text-right">Events</th>
                      <th className="py-3 px-4 font-semibold">Approval Status</th>
                      <th className="py-3 px-4 font-semibold text-right">Admin Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredOrganizers.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-slate-500">
                          No organizers match your filter.
                        </td>
                      </tr>
                    ) : (
                      filteredOrganizers.map((org) => {
                        const orgEventCount = eventsList.filter((e) => e.organizerId === org.userId).length;
                        return (
                          <tr key={org.id} className="hover:bg-slate-50">
                            <td className="py-3 px-4">
                              <div className="font-semibold text-[#09142B]">{org.organizationName}</div>
                              <div className="font-mono text-[11px] text-slate-400">UID: {org.userId}</div>
                            </td>
                            <td className="py-3 px-4 text-slate-600">
                              {org.city ? `${org.city}, ` : ''}
                              {org.country} · {org.subscriptionPlan} (limit {org.eventLimit})
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                              {orgEventCount}
                            </td>
                            <td className={`py-3 px-4 font-mono uppercase font-semibold ${statusToneClass(org.approvalStatus)}`}>
                              {org.approvalStatus}
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                              <button
                                type="button"
                                onClick={() => setSelectedOrganizerForEvents(org)}
                                className="px-2.5 py-1 border border-slate-200 hover:bg-slate-100 text-[#09142B] rounded font-semibold cursor-pointer"
                              >
                                View Events ({orgEventCount})
                              </button>
                              {org.approvalStatus !== 'approved' && (
                                <button
                                  type="button"
                                  onClick={() => handleOrganizerApproval(org, 'approved')}
                                  className="px-2.5 py-1 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold rounded cursor-pointer"
                                >
                                  {org.approvalStatus === 'suspended' ? 'Activate' : 'Approve'}
                                </button>
                              )}
                              {org.approvalStatus === 'pending' && (
                                <button
                                  type="button"
                                  onClick={() => handleOrganizerApproval(org, 'rejected')}
                                  className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white font-semibold rounded cursor-pointer"
                                >
                                  Reject
                                </button>
                              )}
                              {org.approvalStatus !== 'suspended' && (
                                <button
                                  type="button"
                                  onClick={() => handleOrganizerApproval(org, 'suspended')}
                                  className="px-2.5 py-1 bg-red-600 hover:bg-red-700 text-white font-semibold rounded cursor-pointer"
                                >
                                  Suspend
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

          {/* 5. EVENT MANAGEMENT */}
          {section === 'events' && (() => {
            const fsdEvt = eventsList.find((e) => e.id === LEGACY_FSD_EVENT_ID);
            const fsdNeedsFix = Boolean(
              fsdEvt &&
                (fsdEvt.title !== 'Faisalabad International Cricket Tournament 2027' ||
                  fsdEvt.city !== 'Faisalabad' ||
                  fsdEvt.country !== 'PK' ||
                  fsdEvt.venue !== 'Faisalabad Cricket Ground' ||
                  fsdEvt.eventDate !== '2027-02-15' ||
                  fsdEvt.category !== 'Cricket' ||
                  fsdEvt.categoryGroup !== 'SPORTS' ||
                  fsdEvt.eventFormat !== 'tournament' ||
                  fsdEvt.organizerName !== 'Mubashar Sound & Electronics' ||
                  fsdEvt.status !== 'published')
            );
            return (
            <div className="space-y-4">
              {fsdNeedsFix && (
                <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-semibold text-amber-950">
                      Legacy details detected on Faisalabad event ({LEGACY_FSD_EVENT_ID})
                    </div>
                    <div className="text-amber-800 mt-0.5">
                      Apply the corrected Faisalabad International Cricket Tournament 2027 details while preserving event ID, ownership, and ticket inventory.
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={fixingFaisalabad}
                    onClick={handleFixFaisalabadEvent}
                    className="px-3.5 py-2 bg-[#09142B] hover:bg-slate-800 disabled:opacity-50 text-white font-semibold rounded-lg cursor-pointer shrink-0"
                  >
                    {fixingFaisalabad ? 'Updating...' : 'Update Faisalabad Event'}
                  </button>
                </div>
              )}

              <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={eventSearch}
                    onChange={(e) => setEventSearch(e.target.value)}
                    placeholder="Search events by title, organizer, city, country, or ID..."
                    className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
                <select
                  value={eventStatusFilter}
                  onChange={(e) => setEventStatusFilter(e.target.value as 'ALL' | EventItem['status'])}
                  className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="draft">draft</option>
                  <option value="published">published</option>
                  <option value="paused">paused</option>
                  <option value="completed">completed</option>
                  <option value="rejected">rejected</option>
                  <option value="cancelled">cancelled</option>
                </select>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
                <div className="px-4 py-3 border-b border-slate-200 font-display text-sm font-bold text-[#09142B]">
                  All Platform Events ({filteredEvents.length})
                </div>
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Event & Organizer</th>
                      <th className="py-3 px-4 font-semibold">Location & Date</th>
                      <th className="py-3 px-4 font-semibold text-right">Sold / Cap</th>
                      <th className="py-3 px-4 font-semibold">Flags</th>
                      <th className="py-3 px-4 font-semibold">Status</th>
                      <th className="py-3 px-4 font-semibold text-right">Governance Controls</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredEvents.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-slate-500">
                          No events match the current filter.
                        </td>
                      </tr>
                    ) : (
                      filteredEvents.map((evt) => (
                        <tr key={evt.id} className="hover:bg-slate-50">
                          <td className="py-3 px-4">
                            <button
                              type="button"
                              onClick={() => openEventDetail(evt.id)}
                              className="font-semibold text-[#09142B] hover:text-[#2563EB] text-left cursor-pointer"
                            >
                              {evt.title}
                            </button>
                            <div className="text-slate-500">
                              {evt.organizerName} · {evt.category}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-slate-600">
                            <div>
                              {evt.city}, {evt.country}
                            </div>
                            <div className="text-[11px] text-slate-500">{evt.venue}</div>
                            <div className="font-mono text-[11px]">{evt.eventDate}</div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums">
                            {evt.soldQuantity} / {evt.totalQuantity}
                          </td>
                          <td className="py-3 px-4 space-x-1.5 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={async () => {
                                setErrorMsg('');
                                try {
                                  await adminUpdateEventFlags(evt.id, { featured: !evt.featured });
                                  setMsg(`Updated Featured flag on ${evt.title}`);
                                  await loadAdminData();
                                } catch (err) {
                                  setErrorMsg(formatPermissionError(err, 'Failed to update event featured flag.'));
                                }
                              }}
                              className={`px-2 py-0.5 rounded border cursor-pointer ${
                                evt.featured
                                  ? 'bg-amber-100 border-amber-300 text-amber-900 font-semibold'
                                  : 'border-slate-200 text-slate-500'
                              }`}
                            >
                              Featured
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                setErrorMsg('');
                                try {
                                  await adminUpdateEventFlags(evt.id, { trending: !evt.trending });
                                  setMsg(`Updated Trending flag on ${evt.title}`);
                                  await loadAdminData();
                                } catch (err) {
                                  setErrorMsg(formatPermissionError(err, 'Failed to update event trending flag.'));
                                }
                              }}
                              className={`px-2 py-0.5 rounded border cursor-pointer ${
                                evt.trending
                                  ? 'bg-blue-100 border-blue-300 text-[#2563EB] font-semibold'
                                  : 'border-slate-200 text-slate-500'
                              }`}
                            >
                              Trending
                            </button>
                          </td>
                          <td className={`py-3 px-4 font-mono uppercase font-semibold ${statusToneClass(evt.status)}`}>
                            {evt.status}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
                            {isTournamentEvent(evt) && (
                              <button
                                type="button"
                                onClick={() => setTournamentOpsEventId(evt.id)}
                                className="px-2.5 py-1 border border-blue-200 bg-blue-50 hover:bg-blue-100 text-[#2563EB] rounded font-semibold cursor-pointer"
                              >
                                Teams & Matches
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditEventModal(evt)}
                              className="px-2.5 py-1 border border-slate-200 hover:bg-slate-100 text-[#09142B] rounded font-semibold cursor-pointer"
                            >
                              Edit
                            </button>
                            {evt.status === 'draft' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleEventStatusChange(evt, 'published')}
                                  className="px-2.5 py-1 bg-emerald-700 text-white rounded font-semibold cursor-pointer"
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleEventStatusChange(evt, 'rejected')}
                                  className="px-2.5 py-1 bg-amber-600 text-white rounded font-semibold cursor-pointer"
                                >
                                  Reject
                                </button>
                              </>
                            )}
                            <select
                              value={evt.status}
                              onChange={(e) => handleEventStatusChange(evt, e.target.value as EventItem['status'])}
                              className="px-2 py-1 border border-slate-200 rounded bg-white text-xs"
                              aria-label={`Change status for ${evt.title}`}
                            >
                              <option value="draft">Draft</option>
                              <option value="published">Published</option>
                              <option value="paused">Paused</option>
                              <option value="completed">Completed</option>
                              <option value="rejected">Rejected</option>
                              <option value="cancelled">Cancelled</option>
                            </select>
                            {evt.status !== 'cancelled' && (
                              confirmCancelEventId === evt.id ? (
                                <span className="inline-flex items-center gap-1 ml-1">
                                  <button
                                    type="button"
                                    onClick={() => handleEventStatusChange(evt, 'cancelled')}
                                    className="px-2 py-1 bg-red-600 text-white rounded font-semibold cursor-pointer"
                                  >
                                    Confirm Cancel
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmCancelEventId(null)}
                                    className="px-2 py-1 border border-slate-200 rounded text-slate-600 cursor-pointer"
                                  >
                                    Keep
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmCancelEventId(evt.id)}
                                  className="px-2 py-1 text-red-600 font-semibold hover:underline cursor-pointer"
                                >
                                  Cancel Event
                                </button>
                              )
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
            );
          })()}

          {/* 6. TICKET MANAGEMENT & QR MONITORING */}
          {section === 'tickets' && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { label: 'Total Tickets Issued', value: String(tickets.length) },
                  {
                    label: 'Valid / Unscanned QR',
                    value: String(tickets.filter((t) => t.entryStatus === 'valid').length),
                  },
                  {
                    label: 'Verified at Gate (Used)',
                    value: String(tickets.filter((t) => t.entryStatus === 'used').length),
                  },
                  {
                    label: 'Cancelled / Refunded',
                    value: String(tickets.filter((t) => t.entryStatus === 'cancelled' || t.paymentStatus === 'refunded').length),
                  },
                ].map((stat) => (
                  <div key={stat.label} className="bg-white border border-slate-200 rounded-xl p-4">
                    <div className="text-xs text-slate-500">{stat.label}</div>
                    <div className="font-mono tabular-nums text-xl font-bold text-[#09142B] mt-1">{stat.value}</div>
                  </div>
                ))}
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={ticketSearch}
                    onChange={(e) => setTicketSearch(e.target.value)}
                    placeholder="Search ticket #, customer name, event, or user UID..."
                    className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <select
                    value={ticketEntryFilter}
                    onChange={(e) => setTicketEntryFilter(e.target.value as 'ALL' | TicketRecord['entryStatus'])}
                    className="px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="ALL">All QR Entry States</option>
                    <option value="valid">valid</option>
                    <option value="used">used</option>
                    <option value="cancelled">cancelled</option>
                  </select>
                  <select
                    value={ticketPaymentFilter}
                    onChange={(e) => setTicketPaymentFilter(e.target.value as 'ALL' | TicketRecord['paymentStatus'])}
                    className="px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="ALL">All Payment States</option>
                    <option value="paid">paid</option>
                    <option value="free">free</option>
                    <option value="refunded">refunded</option>
                    <option value="pending">pending</option>
                  </select>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
                <div className="px-4 py-3 border-b border-slate-200 font-display text-sm font-bold text-[#09142B]">
                  Issued Tickets & QR Verification Ledger ({filteredTickets.length})
                </div>
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Ticket #</th>
                      <th className="py-3 px-4 font-semibold">Attendee</th>
                      <th className="py-3 px-4 font-semibold">Event & Tier</th>
                      <th className="py-3 px-4 font-semibold text-right">Price</th>
                      <th className="py-3 px-4 font-semibold">Payment</th>
                      <th className="py-3 px-4 font-semibold">QR Entry Status</th>
                      <th className="py-3 px-4 font-semibold">Verification Audit</th>
                      <th className="py-3 px-4 font-semibold text-right">Scanner</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredTickets.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-8 text-center text-slate-500">
                          No tickets match the selected filters.
                        </td>
                      </tr>
                    ) : (
                      filteredTickets.slice(0, 100).map((tkt) => (
                        <tr key={tkt.id} className="hover:bg-slate-50">
                          <td className="py-3 px-4 font-mono font-semibold text-[#09142B]">{tkt.ticketNumber}</td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-[#09142B]">{tkt.customerName}</div>
                            <div className="font-mono text-[11px] text-slate-400">{(tkt.userId || '').slice(0, 12)}</div>
                          </td>
                          <td className="py-3 px-4">
                            <div>{tkt.eventTitle}</div>
                            <div className="text-slate-500">{tkt.ticketTypeName}</div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums">
                            {tkt.currency} {(tkt.price ?? 0).toFixed(2)}
                          </td>
                          <td className="py-3 px-4 font-mono uppercase">{tkt.paymentStatus}</td>
                          <td className={`py-3 px-4 font-mono uppercase font-semibold ${statusToneClass(tkt.entryStatus)}`}>
                            {tkt.entryStatus}
                          </td>
                          <td className="py-3 px-4 text-slate-600">
                            {tkt.scannedAt ? (
                              <div>
                                <div className="font-mono text-[11px]">
                                  Scanned {new Date(tkt.scannedAt).toLocaleString()}
                                </div>
                                {tkt.scannedBy && (
                                  <div className="font-mono text-[11px] text-slate-400">By: {tkt.scannedBy.slice(0, 12)}</div>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-400 font-mono text-[11px]">
                                HMAC {(tkt.qrSignature || '').slice(0, 10)}…
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => openScannerWithPayload(tkt.qrPayload)}
                              className="inline-flex items-center gap-1 text-[#2563EB] font-semibold hover:underline cursor-pointer"
                            >
                              <QrCode className="w-3.5 h-3.5" />
                              Inspect QR
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 7. FINANCIAL MANAGEMENT */}
          {section === 'financials' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
                {(
                  [
                    { id: 'transactions', label: `Transactions (${payments.length})` },
                    { id: 'refunds', label: `Refunds (${refunds.filter((r) => r.status === 'requested').length})` },
                    { id: 'commissions', label: 'Commissions' },
                    { id: 'payouts', label: `Payout Requests (${payouts.filter((p) => p.status === 'pending').length})` },
                  ] as const
                ).map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setFinancialTab(sub.id)}
                    className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                      financialTab === sub.id ? 'bg-[#09142B] text-white' : 'text-slate-600 hover:text-[#09142B]'
                    }`}
                  >
                    {sub.label}
                  </button>
                ))}
              </div>

              {financialTab === 'transactions' && (
                <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
                  <div className="px-4 py-3 border-b border-slate-200 font-display text-sm font-bold text-[#09142B]">
                    Payment Transactions & Booking Ledger ({bookings.length})
                  </div>
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-3 px-4 font-semibold">Booking ID</th>
                        <th className="py-3 px-4 font-semibold">Provider</th>
                        <th className="py-3 px-4 font-semibold text-right">Qty</th>
                        <th className="py-3 px-4 font-semibold text-right">Total</th>
                        <th className="py-3 px-4 font-semibold text-right">Platform Fee</th>
                        <th className="py-3 px-4 font-semibold text-right">Organizer Net</th>
                        <th className="py-3 px-4 font-semibold">Status</th>
                        <th className="py-3 px-4 font-semibold">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {bookings.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-8 text-center text-slate-500">
                            No booking transactions recorded yet.
                          </td>
                        </tr>
                      ) : (
                        bookings.slice(0, 100).map((b) => (
                          <tr key={b.id} className="hover:bg-slate-50">
                            <td className="py-3 px-4 font-mono text-[#09142B]">{b.id}</td>
                            <td className="py-3 px-4 font-mono uppercase">{b.paymentProvider}</td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums">{b.quantity}</td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                              {b.currency} {b.totalAmount.toFixed(2)}
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums text-[#2563EB]">
                              ${(b.platformFee ?? 0).toFixed(2)}
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums">
                              ${(b.organizerNet ?? 0).toFixed(2)}
                            </td>
                            <td className={`py-3 px-4 font-mono uppercase font-semibold ${statusToneClass(b.status)}`}>
                              {b.status}
                            </td>
                            <td className="py-3 px-4 font-mono text-slate-500">
                              {new Date(b.createdAt).toLocaleDateString()}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {financialTab === 'refunds' && (
                <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
                  <h2 className="font-display text-base font-bold text-[#09142B]">Refund Requests ({refunds.length})</h2>
                  {refunds.length === 0 ? (
                    <p className="text-xs text-slate-500">No refund requests submitted.</p>
                  ) : (
                    refunds.map((r) => (
                      <div
                        key={r.id}
                        className="p-3.5 border border-slate-200 rounded-lg flex flex-wrap items-center justify-between gap-4 text-xs"
                      >
                        <div>
                          <div className="font-mono font-bold text-[#09142B]">
                            {r.id} · Booking {r.bookingId} · {r.currency} {r.amount.toFixed(2)}
                          </div>
                          <div className="text-slate-600 mt-0.5">{r.reason}</div>
                          <div className={`font-mono uppercase font-semibold mt-1 ${statusToneClass(r.status)}`}>
                            {r.status}
                          </div>
                        </div>
                        {r.status === 'requested' && (
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={async () => {
                                setErrorMsg('');
                                try {
                                  await approveOrRejectRefundWithBookingSync(r, 'approved');
                                  setMsg(`Refund ${r.id} approved and booking synced.`);
                                  await loadAdminData();
                                } catch (err) {
                                  setErrorMsg(formatPermissionError(err, 'Failed to approve refund.'));
                                }
                              }}
                              className="px-3 py-1.5 bg-emerald-700 text-white font-semibold rounded-md cursor-pointer"
                            >
                              Approve Refund
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                setErrorMsg('');
                                try {
                                  await approveOrRejectRefundWithBookingSync(r, 'rejected');
                                  setMsg(`Refund ${r.id} rejected.`);
                                  await loadAdminData();
                                } catch (err) {
                                  setErrorMsg(formatPermissionError(err, 'Failed to reject refund.'));
                                }
                              }}
                              className="px-3 py-1.5 bg-red-600 text-white font-semibold rounded-md cursor-pointer"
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

              {financialTab === 'commissions' && (
                <div className="bg-white border border-slate-200 rounded-xl p-6 max-w-xl space-y-4">
                  <div>
                    <h2 className="font-display text-lg font-bold text-[#09142B]">Global Platform Commission Engine</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Total collected commission:{' '}
                      <span className="font-mono tabular-nums font-bold text-[#09142B]">
                        {formatCurrencyValue(dashboardStats.totalCommissionUsd, selectedCurrency, currencies)}
                      </span>
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-4 text-xs">
                    <div>
                      <label className="block text-slate-600 mb-1">
                        Platform Commission (%) <RequiredMark />
                      </label>
                      <div className="relative">
                        <input
                          type="number"
                          step="0.1"
                          value={Number.isNaN(pct) ? '' : pct}
                          onChange={(e) => setPct(e.target.value === '' ? Number.NaN : Number(e.target.value))}
                          className={getValidatedInputClass(pctVal, 'w-full px-3 py-2 font-mono border rounded-lg focus:outline-none transition-colors')}
                        />
                        <FieldStatusIcon validation={pctVal} />
                      </div>
                      <FieldErrorText validation={pctVal} />
                    </div>
                    <div>
                      <label className="block text-slate-600 mb-1">
                        Fixed Ticket Fee (USD) <RequiredMark />
                      </label>
                      <div className="relative">
                        <input
                          type="number"
                          step="0.1"
                          value={Number.isNaN(fixedFee) ? '' : fixedFee}
                          onChange={(e) => setFixedFee(e.target.value === '' ? Number.NaN : Number(e.target.value))}
                          className={getValidatedInputClass(fixedFeeVal, 'w-full px-3 py-2 font-mono border rounded-lg focus:outline-none transition-colors')}
                        />
                        <FieldStatusIcon validation={fixedFeeVal} />
                      </div>
                      <FieldErrorText validation={fixedFeeVal} />
                    </div>
                    <div>
                      <label className="block text-slate-600 mb-1">
                        Default Seller Commission (%) <RequiredMark />
                      </label>
                      <div className="relative">
                        <input
                          type="number"
                          step="0.1"
                          value={Number.isNaN(sellerPct) ? '' : sellerPct}
                          onChange={(e) => setSellerPct(e.target.value === '' ? Number.NaN : Number(e.target.value))}
                          className={getValidatedInputClass(sellerPctVal, 'w-full px-3 py-2 font-mono border rounded-lg focus:outline-none transition-colors')}
                        />
                        <FieldStatusIcon validation={sellerPctVal} />
                      </div>
                      <FieldErrorText validation={sellerPctVal} />
                    </div>
                    <div>
                      <label className="block text-slate-600 mb-1">
                        Withdrawal Fee (%) <RequiredMark />
                      </label>
                      <div className="relative">
                        <input
                          type="number"
                          step="0.1"
                          value={Number.isNaN(withdrawPct) ? '' : withdrawPct}
                          onChange={(e) => setWithdrawPct(e.target.value === '' ? Number.NaN : Number(e.target.value))}
                          className={getValidatedInputClass(withdrawPctVal, 'w-full px-3 py-2 font-mono border rounded-lg focus:outline-none transition-colors')}
                        />
                        <FieldStatusIcon validation={withdrawPctVal} />
                      </div>
                      <FieldErrorText validation={withdrawPctVal} />
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!isCommissionValid}
                    onClick={saveCommissionSettings}
                    className="px-5 py-2.5 bg-[#2563EB] hover:bg-blue-700 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    Save Commission Rules
                  </button>
                </div>
              )}

              {financialTab === 'payouts' && (
                <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
                  <h2 className="font-display text-base font-bold text-[#09142B]">Payout Withdrawal Requests ({payouts.length})</h2>
                  {payouts.length === 0 ? (
                    <p className="text-sm text-slate-500">No payout requests awaiting review.</p>
                  ) : (
                    payouts.map((p) => (
                      <div
                        key={p.id}
                        className="py-3 border-b border-slate-100 last:border-0 flex flex-wrap items-center justify-between gap-4 text-xs"
                      >
                        <div>
                          <div className="font-mono font-bold text-[#09142B]">
                            {p.id} · ${p.netAmount.toFixed(2)} net (${p.amount.toFixed(2)} gross)
                          </div>
                          <div className="text-slate-500">
                            {p.method} · {p.destinationMask} · KYC: {p.kycVerified ? 'Yes' : 'No'} ·{' '}
                            <span className={`font-mono uppercase font-semibold ${statusToneClass(p.status)}`}>
                              {p.status}
                            </span>
                          </div>
                        </div>
                        {p.status === 'pending' && (
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => updatePayoutStatus(p, 'paid')}
                              className="px-3 py-1.5 bg-emerald-700 text-white rounded-md font-semibold cursor-pointer"
                            >
                              Mark Paid
                            </button>
                            <button
                              type="button"
                              onClick={() => updatePayoutStatus(p, 'rejected')}
                              className="px-3 py-1.5 bg-red-600 text-white rounded-md font-semibold cursor-pointer"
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
            </div>
          )}

          {/* SALES REPORTS */}
          {section === 'reports' && (
            <SalesReportPanel
              title="Global Platform Daily & Monthly Sales Reports"
              subtitle="Platform-wide ticket sales, TEST MODE & live orders, platform commission revenue, and seller commissions."
              bookings={bookings}
              events={eventsList}
              selectedCurrency={selectedCurrency}
              currencies={currencies}
              modeContext="admin"
            />
          )}

          {/* REGIONS & FX */}
          {section === 'regions' && (
            <div className="space-y-6">
              <div className="grid md:grid-cols-2 gap-6">
                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs">
                  <h3 className="font-display text-sm font-bold text-[#09142B]">Add / Update Country</h3>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <div className="relative">
                        <input
                          value={newCountryCode}
                          onChange={(e) => setNewCountryCode(e.target.value.toUpperCase())}
                          placeholder="ISO * (e.g. TR)"
                          className={getValidatedInputClass(countryIsoVal, 'w-full px-3 py-2 border rounded-lg font-mono focus:outline-none transition-colors')}
                        />
                        <FieldStatusIcon validation={countryIsoVal} />
                      </div>
                      <FieldErrorText validation={countryIsoVal} />
                    </div>
                    <div>
                      <div className="relative">
                        <input
                          value={newCountryName}
                          onChange={(e) => setNewCountryName(e.target.value)}
                          placeholder="Country Name *"
                          className={getValidatedInputClass(countryNameVal, 'w-full px-3 py-2 border rounded-lg focus:outline-none transition-colors')}
                        />
                        <FieldStatusIcon validation={countryNameVal} />
                      </div>
                      <FieldErrorText validation={countryNameVal} />
                    </div>
                    <div>
                      <div className="relative">
                        <input
                          value={newCountryCur}
                          onChange={(e) => setNewCountryCur(e.target.value.toUpperCase())}
                          placeholder="Currency * (TRY)"
                          className={getValidatedInputClass(countryCurVal, 'w-full px-3 py-2 border rounded-lg font-mono focus:outline-none transition-colors')}
                        />
                        <FieldStatusIcon validation={countryCurVal} />
                      </div>
                      <FieldErrorText validation={countryCurVal} />
                    </div>
                    <div>
                      <div className="relative">
                        <input
                          type="number"
                          value={Number.isNaN(newCountryTax) ? '' : newCountryTax}
                          onChange={(e) => setNewCountryTax(e.target.value === '' ? Number.NaN : Number(e.target.value))}
                          placeholder="Tax % *"
                          className={getValidatedInputClass(countryTaxVal, 'w-full px-3 py-2 border rounded-lg font-mono focus:outline-none transition-colors')}
                        />
                        <FieldStatusIcon validation={countryTaxVal} />
                      </div>
                      <FieldErrorText validation={countryTaxVal} />
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!isCountryValid}
                    onClick={async () => {
                      if (!isCountryValid) return;
                      setErrorMsg('');
                      try {
                        await adminSaveCountry({
                          id: newCountryCode.trim(),
                          name: newCountryName.trim(),
                          defaultCurrency: newCountryCur.trim() || 'USD',
                          taxRatePct: newCountryTax,
                          supportedPayments: ['stripe', 'local'],
                          enabled: true,
                        });
                        setNewCountryCode('');
                        setNewCountryName('');
                        setMsg('Country configuration saved.');
                      } catch (err) {
                        setErrorMsg(formatPermissionError(err, 'Failed to save country configuration.'));
                      }
                    }}
                    className="px-4 py-2 bg-[#09142B] hover:bg-slate-800 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed text-white font-semibold rounded-lg cursor-pointer"
                  >
                    Save Country
                  </button>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs">
                  <h3 className="font-display text-sm font-bold text-[#09142B]">Add / Update Currency</h3>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <div className="relative">
                        <input
                          value={newCurrencyCode}
                          onChange={(e) => setNewCurrencyCode(e.target.value.toUpperCase())}
                          placeholder="Code * (e.g. TRY)"
                          className={getValidatedInputClass(currencyCodeVal, 'w-full px-3 py-2 border rounded-lg font-mono focus:outline-none transition-colors')}
                        />
                        <FieldStatusIcon validation={currencyCodeVal} />
                      </div>
                      <FieldErrorText validation={currencyCodeVal} />
                    </div>
                    <div>
                      <div className="relative">
                        <input
                          value={newCurrencySymbol}
                          onChange={(e) => setNewCurrencySymbol(e.target.value)}
                          placeholder="Symbol * (₺)"
                          className={getValidatedInputClass(currencySymbolVal, 'w-full px-3 py-2 border rounded-lg focus:outline-none transition-colors')}
                        />
                        <FieldStatusIcon validation={currencySymbolVal} />
                      </div>
                      <FieldErrorText validation={currencySymbolVal} />
                    </div>
                    <div>
                      <div className="relative">
                        <input
                          value={newCurrencyName}
                          onChange={(e) => setNewCurrencyName(e.target.value)}
                          placeholder="Currency Name *"
                          className={getValidatedInputClass(currencyNameVal, 'w-full px-3 py-2 border rounded-lg focus:outline-none transition-colors')}
                        />
                        <FieldStatusIcon validation={currencyNameVal} />
                      </div>
                      <FieldErrorText validation={currencyNameVal} />
                    </div>
                    <div>
                      <div className="relative">
                        <input
                          type="number"
                          step="0.01"
                          value={Number.isNaN(newCurrencyRate) ? '' : newCurrencyRate}
                          onChange={(e) => setNewCurrencyRate(e.target.value === '' ? Number.NaN : Number(e.target.value))}
                          placeholder="Rate to 1 USD *"
                          className={getValidatedInputClass(currencyRateVal, 'w-full px-3 py-2 border rounded-lg font-mono focus:outline-none transition-colors')}
                        />
                        <FieldStatusIcon validation={currencyRateVal} />
                      </div>
                      <FieldErrorText validation={currencyRateVal} />
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!isCurrencyValid}
                    onClick={async () => {
                      if (!isCurrencyValid) return;
                      setErrorMsg('');
                      try {
                        await adminSaveCurrency({
                          id: newCurrencyCode.trim(),
                          symbol: newCurrencySymbol.trim() || newCurrencyCode.trim(),
                          name: newCurrencyName.trim(),
                          rateToUsd: Math.max(0.001, newCurrencyRate),
                          enabled: true,
                        });
                        setNewCurrencyCode('');
                        setNewCurrencyName('');
                        setNewCurrencySymbol('');
                        setMsg('Currency exchange rate saved.');
                      } catch (err) {
                        setErrorMsg(formatPermissionError(err, 'Failed to save currency configuration.'));
                      }
                    }}
                    className="px-4 py-2 bg-[#2563EB] hover:bg-blue-700 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed text-white font-semibold rounded-lg cursor-pointer"
                  >
                    Save Currency
                  </button>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Country</th>
                      <th className="py-3 px-4 font-semibold">Currency</th>
                      <th className="py-3 px-4 font-semibold">Tax Rate</th>
                      <th className="py-3 px-4 font-semibold">Legal Payment Gateways</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {countries.map((c) => (
                      <tr key={c.id}>
                        <td className="py-3 px-4 font-semibold text-[#09142B]">
                          {c.name} ({c.id})
                        </td>
                        <td className="py-3 px-4 font-mono">{c.defaultCurrency}</td>
                        <td className="py-3 px-4 font-mono tabular-nums">{c.taxRatePct}%</td>
                        <td className="py-3 px-4">{c.supportedPayments.join(', ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* AUDIT LOGS */}
          {section === 'audit' && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-2 text-xs font-mono">
              {auditLogs.length === 0 ? (
                <p className="text-slate-500 font-sans">No security or financial audit logs recorded yet.</p>
              ) : (
                auditLogs.map((log) => (
                  <div key={log.id} className="py-2.5 border-b border-slate-100 last:border-0 flex flex-wrap justify-between gap-4">
                    <span>
                      [{log.severity.toUpperCase()}] {log.action} · {log.targetCollection}/{log.targetId} — {log.details}
                    </span>
                    <span className="text-slate-400 shrink-0">{new Date(log.createdAt).toLocaleString()}</span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      {/* User Profile Detail Modal */}
      {selectedUserProfile && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full overflow-hidden">
            <div className="bg-[#09142B] text-white px-6 py-4 flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold">{selectedUserProfile.fullName}</h3>
                <p className="text-xs text-slate-300">{selectedUserProfile.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedUserProfile(null)}
                className="p-1 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                {[
                  { label: 'Firebase UID', value: selectedUserProfile.uid },
                  { label: 'Assigned Role', value: selectedUserProfile.role },
                  { label: 'Account Status', value: selectedUserProfile.status },
                  { label: 'KYC Status', value: selectedUserProfile.kycStatus },
                  { label: 'Phone', value: selectedUserProfile.phone || 'Not provided' },
                  { label: 'Location', value: `${selectedUserProfile.city || '—'}, ${selectedUserProfile.country}` },
                  { label: 'Language / Currency', value: `${selectedUserProfile.language} / ${selectedUserProfile.currency}` },
                  { label: 'Created At', value: new Date(selectedUserProfile.createdAt).toLocaleDateString() },
                ].map((row) => (
                  <div key={row.label} className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                    <div className="text-[11px] text-slate-500">{row.label}</div>
                    <div className="font-mono font-semibold text-[#09142B] break-all mt-0.5">{row.value}</div>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap justify-between gap-2 pt-2 border-t border-slate-100">
                <div className="text-slate-500">
                  Events organized:{' '}
                  <span className="font-mono font-bold text-[#09142B]">
                    {eventsList.filter((e) => e.organizerId === selectedUserProfile.uid).length}
                  </span>{' '}
                  · Tickets purchased:{' '}
                  <span className="font-mono font-bold text-[#09142B]">
                    {tickets.filter((t) => t.userId === selectedUserProfile.uid).length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedUserProfile(null)}
                  className="px-4 py-1.5 bg-[#09142B] text-white font-semibold rounded-lg cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Organizer Events Modal */}
      {selectedOrganizerForEvents && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full overflow-hidden max-h-[85vh] flex flex-col">
            <div className="bg-[#09142B] text-white px-6 py-4 flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-display text-base font-bold">{selectedOrganizerForEvents.organizationName}</h3>
                <p className="text-xs text-slate-300">
                  Organizer UID {selectedOrganizerForEvents.userId} · Status: {selectedOrganizerForEvents.approvalStatus}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrganizerForEvents(null)}
                className="p-1 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-3 text-xs">
              {eventsList.filter((e) => e.organizerId === selectedOrganizerForEvents.userId).length === 0 ? (
                <p className="text-slate-500">This organizer has not created any events yet.</p>
              ) : (
                eventsList
                  .filter((e) => e.organizerId === selectedOrganizerForEvents.userId)
                  .map((evt) => (
                    <div
                      key={evt.id}
                      className="p-3.5 border border-slate-200 rounded-xl flex flex-wrap items-center justify-between gap-3"
                    >
                      <div>
                        <div className="font-semibold text-[#09142B]">{evt.title}</div>
                        <div className="text-slate-500">
                          {evt.city}, {evt.country} · {evt.eventDate} · Sold {evt.soldQuantity}/{evt.totalQuantity}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`font-mono uppercase font-semibold ${statusToneClass(evt.status)}`}>
                          {evt.status}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedOrganizerForEvents(null);
                            openEventDetail(evt.id);
                          }}
                          className="px-2.5 py-1 bg-[#2563EB] text-white font-semibold rounded cursor-pointer"
                        >
                          View
                        </button>
                      </div>
                    </div>
                  ))
              )}
            </div>
          </div>
        </div>
      )}
      {/* Admin Edit Event Modal */}
      {editingEvent && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveAdminEventEdit}
            className="bg-white border border-slate-200 rounded-2xl max-w-xl w-full overflow-hidden max-h-[90vh] flex flex-col"
          >
            <div className="bg-[#09142B] text-white px-6 py-4 flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-display text-base font-bold">Edit Event Details</h3>
                <p className="text-xs text-slate-300 font-mono">
                  ID: {editingEvent.id} · Owner UID: {editingEvent.organizerId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingEvent(null)}
                className="p-1 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-[#09142B] mb-1">Title</label>
                <input
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#09142B] mb-1">Organizer Display Name</label>
                  <input
                    required
                    value={editOrganizerName}
                    onChange={(e) => setEditOrganizerName(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#09142B] mb-1">Status</label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as EventItem['status'])}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="draft">draft</option>
                    <option value="published">published</option>
                    <option value="paused">paused</option>
                    <option value="completed">completed</option>
                    <option value="rejected">rejected</option>
                    <option value="cancelled">cancelled</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#09142B] mb-1">City</label>
                  <input
                    required
                    value={editCity}
                    onChange={(e) => setEditCity(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#09142B] mb-1">Country</label>
                  <select
                    value={editCountry}
                    onChange={(e) => setEditCountry(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    {countries.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.id})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#09142B] mb-1">Venue</label>
                  <input
                    required
                    value={editVenue}
                    onChange={(e) => setEditVenue(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#09142B] mb-1">Date</label>
                  <input
                    required
                    type="date"
                    value={editDate}
                    onChange={(e) => setEditDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-[#09142B] mb-1">Group</label>
                  <select
                    value={editCategoryGroup}
                    onChange={(e) => setEditCategoryGroup(e.target.value as CategoryGroup)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    {CATEGORY_GROUP_META.map((grp) => (
                      <option key={grp.id} value={grp.id}>
                        {grp.id}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-[#09142B] mb-1">Category</label>
                  <select
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    {EVENT_CATEGORIES.map((cat) => (
                      <option key={cat.id} value={cat.name}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-[#09142B] mb-1">Format</label>
                  <select
                    value={editEventFormat}
                    onChange={(e) => setEditEventFormat(e.target.value as EventFormat)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="standard">standard</option>
                    <option value="tournament">tournament</option>
                    <option value="festival">festival</option>
                  </select>
                </div>
              </div>
              {editEventFormat === 'tournament' && (
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                  <div className="font-bold text-[#09142B]">Tournament Metadata & Participating Lineup</div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-slate-600 mb-1">Tournament Display Name</label>
                      <input
                        value={editTournamentName}
                        onChange={(e) => setEditTournamentName(e.target.value)}
                        placeholder={editTitle}
                        className="w-full px-3 py-1.5 border border-slate-200 rounded-lg bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-600 mb-1">Game / Sport</label>
                      <input
                        value={editTournamentGame}
                        onChange={(e) => setEditTournamentGame(e.target.value)}
                        placeholder={editCategory}
                        className="w-full px-3 py-1.5 border border-slate-200 rounded-lg bg-white"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2.5">
                    <div>
                      <label className="block font-medium text-slate-600 mb-1">Reg. Deadline</label>
                      <input
                        type="date"
                        value={editTournamentRegDeadline}
                        onChange={(e) => setEditTournamentRegDeadline(e.target.value)}
                        className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-600 mb-1">Prize Pool</label>
                      <input
                        value={editTournamentPrizePool}
                        onChange={(e) => setEditTournamentPrizePool(e.target.value)}
                        placeholder="e.g. $25,000"
                        className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-600 mb-1">Entry Fee Note</label>
                      <input
                        value={editTournamentEntryFeeNote}
                        onChange={(e) => setEditTournamentEntryFeeNote(e.target.value)}
                        placeholder="Free for verified squads"
                        className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">
                      Participating Teams (comma separated)
                    </label>
                    <input
                      value={editTeamsInput}
                      onChange={(e) => setEditTeamsInput(e.target.value)}
                      placeholder="Faisalabad Falcons, Lahore Lions, Karachi Kings"
                      className="w-full px-3 py-1.5 border border-slate-200 rounded-lg bg-white"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-slate-600 mb-1">Schedule Summary Notes</label>
                      <textarea
                        rows={2}
                        value={editTournamentMatchSchedule}
                        onChange={(e) => setEditTournamentMatchSchedule(e.target.value)}
                        placeholder="Opening ceremony 17:30, group matches daily"
                        className="w-full px-3 py-1.5 border border-slate-200 rounded-lg bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-600 mb-1">Tournament Rules Summary</label>
                      <textarea
                        rows={2}
                        value={editTournamentRulesSummary}
                        onChange={(e) => setEditTournamentRulesSummary(e.target.value)}
                        placeholder="T20 format, 15-player squads"
                        className="w-full px-3 py-1.5 border border-slate-200 rounded-lg bg-white"
                      />
                    </div>
                  </div>
                </div>
              )}
              <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingEvent(null)}
                  className="px-4 py-2 border border-slate-200 rounded-lg text-slate-600 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEventEdit}
                  className="px-4 py-2 bg-[#2563EB] hover:bg-blue-700 disabled:opacity-50 text-white font-semibold rounded-lg cursor-pointer"
                >
                  {savingEventEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Admin Tournament Teams & Match Schedule Modal */}
      {tournamentOpsEventId && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-slate-50 border border-slate-200 rounded-2xl max-w-5xl w-full overflow-hidden max-h-[92vh] flex flex-col">
            <div className="bg-[#09142B] text-white px-6 py-4 flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-display text-base font-bold">Tournament Teams & Match Schedule</h3>
                <p className="text-xs text-slate-300 font-mono">Event ID: {tournamentOpsEventId}</p>
              </div>
              <button
                type="button"
                onClick={() => setTournamentOpsEventId(null)}
                className="p-1 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-4">
              {errorMsg && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800 font-medium">
                  {errorMsg}
                </div>
              )}
              {msg && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 font-medium">
                  {msg}
                </div>
              )}
              <TournamentOpsPanel
                events={eventsList}
                teams={adminTournamentTeams}
                matches={adminTournamentMatches}
                initialEventId={tournamentOpsEventId}
                onStatusMsg={setMsg}
                onErrorMsg={setErrorMsg}
                onChanged={() => {
                  triggerRefresh();
                  loadAdminData();
                }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
