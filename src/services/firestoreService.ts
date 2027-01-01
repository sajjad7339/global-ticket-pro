import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  buildDefaultRulesForEvent,
  DEFAULT_COMMISSION_CONFIG,
  DEFAULT_COUNTRIES,
  DEFAULT_CURRENCIES,
  EVENT_CATEGORIES,
  SEED_EVENT_RULES,
  SEED_EVENTS,
  SEED_TICKET_TYPES,
} from '../data/catalog';
import {
  auth,
  BOOTSTRAP_ADMIN_EMAIL,
  db,
  formatPermissionError,
  handleFirestoreError,
  isBootstrapAdminEmail,
  OperationType,
} from '../lib/firebase';
import type {
  AuditLogRecord,
  BookingRecord,
  CommissionConfig,
  ConfirmWinnerAdvancementInput,
  ConfirmWinnerAdvancementResponse,
  CountryConfig,
  CouponRecord,
  CurrencyConfig,
  EventItem,
  EventRule,
  EventRuleCategory,
  FestivalMeta,
  NotificationRecord,
  OrganizerProfile,
  PaymentProviderId,
  PaymentRecord,
  PayoutRecord,
  PlayerRegistration,
  RefundRecord,
  ReverseWinnerAdvancementInput,
  ReverseWinnerAdvancementResponse,
  ReviewRecord,
  SellerProfile,
  TicketRecord,
  TicketType,
  TournamentAdvancementRecord,
  TournamentBracketConfigRecord,
  TournamentMatch,
  TournamentMatchStatus,
  TournamentMeta,
  TournamentSlotClaimRecord,
  TournamentTeamRegistration,
  TournamentTeamStatus,
  UserProfile,
  UserRole,
  WalletRecord,
} from '../types/models';
import {
  buildMatchScoreCreateField,
  buildMatchScoreUpdateField,
  validateMatchScoreSummary,
} from '../utils/matchScore';
import { resolveMatchSlotOnReview } from '../utils/teamSlotStatus';
import {
  confirmWinnerAdvancementViaBackend,
  createTournamentMatchViaBackend,
  deleteTournamentMatchViaBackend,
  reverseWinnerAdvancementViaBackend,
  updateTournamentMatchViaBackend,
  type BackendTransportDeps,
} from './tournamentBackendApi';

export function makeId(prefix: string): string {
  const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 14);
  return `${prefix}_${rand}`;
}

function assertVerifiedAuth(actionLabel: string): string {
  const user = auth.currentUser;
  if (!user?.uid) {
    throw new Error(`Authentication required to ${actionLabel}. Please sign in first.`);
  }
  if (user.emailVerified !== true) {
    throw new Error(
      `Email verification required to ${actionLabel}. Please verify your email or sign in with a verified Google account.`
    );
  }
  return user.uid;
}

async function readDocServerFirst(ref: ReturnType<typeof doc>) {
  try {
    return await getDocFromServer(ref);
  } catch {
    return await getDoc(ref);
  }
}

async function checkCallerIsAdmin(uid: string): Promise<boolean> {
  if (!auth.currentUser || auth.currentUser.uid !== uid || auth.currentUser.emailVerified !== true) {
    return false;
  }
  try {
    const [userSnap, adminSnap] = await Promise.all([
      readDocServerFirst(doc(db, 'users', uid)),
      readDocServerFirst(doc(db, 'admins', uid)),
    ]);
    if (userSnap.exists()) {
      const userData = userSnap.data() as UserProfile;
      if (userData.status !== 'active') return false;
      return userData.role === 'super_admin' || adminSnap.exists();
    }
    return adminSnap.exists();
  } catch {
    return false;
  }
}

export async function ensureUserProfile(firebaseUser: {
  uid: string;
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
  emailVerified?: boolean;
}): Promise<UserProfile> {
  const userRef = doc(db, 'users', firebaseUser.uid);
  try {
    const snap = await getDoc(userRef);
    const isBootstrapAdmin =
      isBootstrapAdminEmail(firebaseUser.email) && firebaseUser.emailVerified === true;
    const now = new Date().toISOString();

    if (snap.exists()) {
      const existing = snap.data() as UserProfile;

      if (isBootstrapAdmin) {
        const needsProfileRepair =
          existing.uid !== firebaseUser.uid ||
          existing.role !== 'super_admin' ||
          existing.status !== 'active' ||
          existing.kycStatus !== 'verified' ||
          !existing.acceptedTerms ||
          !existing.language ||
          !existing.currency;

        const repairedProfile: UserProfile = {
          uid: firebaseUser.uid,
          fullName: (
            existing.fullName ||
            firebaseUser.displayName ||
            firebaseUser.email?.split('@')[0] ||
            'Super Admin'
          )
            .trim()
            .slice(0, 120),
          email: (firebaseUser.email || existing.email || BOOTSTRAP_ADMIN_EMAIL).slice(0, 200),
          phone: typeof existing.phone === 'string' ? existing.phone.slice(0, 32) : '',
          avatarUrl: (
            (typeof existing.avatarUrl === 'string' ? existing.avatarUrl : '') ||
            firebaseUser.photoURL ||
            ''
          ).slice(0, 500),
          country: existing.country || 'US',
          city: typeof existing.city === 'string' ? existing.city.slice(0, 80) : 'New York',
          language: existing.language || 'en',
          currency: existing.currency || 'USD',
          role: 'super_admin',
          status: 'active',
          kycStatus: 'verified',
          acceptedTerms: true,
          createdAt: typeof existing.createdAt === 'string' && existing.createdAt.length >= 10 ? existing.createdAt : now,
          updatedAt: now,
        };

        try {
          const [adminSnap, pubSnap, orgSnap] = await Promise.all([
            getDoc(doc(db, 'admins', firebaseUser.uid)),
            getDoc(doc(db, 'users_public', firebaseUser.uid)),
            getDoc(doc(db, 'organizers', firebaseUser.uid)),
          ]);
          const batch = writeBatch(db);
          let hasWrites = false;

          if (needsProfileRepair) {
            if (existing.uid === firebaseUser.uid && typeof existing.createdAt === 'string' && existing.createdAt.length >= 10) {
              batch.update(userRef, {
                role: 'super_admin',
                status: 'active',
                kycStatus: 'verified',
                acceptedTerms: true,
                language: repairedProfile.language,
                currency: repairedProfile.currency,
                updatedAt: now,
              });
            } else {
              batch.set(userRef, repairedProfile);
            }
            hasWrites = true;
          }
          if (!adminSnap.exists()) {
            batch.set(doc(db, 'admins', firebaseUser.uid), {
              uid: firebaseUser.uid,
              email: repairedProfile.email,
              grantedAt: now,
            });
            hasWrites = true;
          }
          if (!pubSnap.exists() || pubSnap.data().role !== 'super_admin' || pubSnap.data().verifiedBadge !== true) {
            batch.set(doc(db, 'users_public', firebaseUser.uid), {
              uid: firebaseUser.uid,
              displayName: repairedProfile.fullName,
              avatarUrl: repairedProfile.avatarUrl || '',
              country: repairedProfile.country,
              role: 'super_admin',
              verifiedBadge: true,
              updatedAt: now,
            });
            hasWrites = true;
          }
          if (!orgSnap.exists()) {
            batch.set(doc(db, 'organizers', firebaseUser.uid), {
              id: firebaseUser.uid,
              userId: firebaseUser.uid,
              organizationName: `${repairedProfile.fullName} Official`.slice(0, 140),
              country: repairedProfile.country,
              city: repairedProfile.city || 'New York',
              approvalStatus: 'approved',
              subscriptionPlan: 'enterprise',
              eventLimit: 500,
              kycVerified: true,
              createdAt: now,
              updatedAt: now,
            });
            hasWrites = true;
          } else if (orgSnap.data().approvalStatus !== 'approved') {
            batch.update(doc(db, 'organizers', firebaseUser.uid), {
              approvalStatus: 'approved',
              subscriptionPlan: 'enterprise',
              eventLimit: 500,
              kycVerified: true,
              updatedAt: now,
            });
            hasWrites = true;
          }
          if (hasWrites) {
            await batch.commit();
          }
          return needsProfileRepair ? repairedProfile : existing;
        } catch (repairErr) {
          console.error('Bootstrap admin repair failed:', repairErr);
          if (needsProfileRepair) {
            handleFirestoreError(repairErr, OperationType.WRITE, `users/${firebaseUser.uid}`);
          }
          return existing;
        }
      }

      if (existing.role === 'super_admin' && existing.status === 'active' && firebaseUser.emailVerified !== false) {
        try {
          const adminRef = doc(db, 'admins', firebaseUser.uid);
          const adminSnap = await getDoc(adminRef);
          if (!adminSnap.exists()) {
            await setDoc(adminRef, {
              uid: firebaseUser.uid,
              email: existing.email || firebaseUser.email || 'admin@globalticketpro.com',
              grantedAt: now,
            });
          }
        } catch {
          // Non-fatal if admins sync cannot run yet
        }
      }

      return existing;
    }

    if (firebaseUser.emailVerified === false) {
      throw new Error(
        'Your email address is not verified in Firebase Auth. Please verify your email or sign in with a verified Google account.'
      );
    }

    const role: UserRole = isBootstrapAdmin ? 'super_admin' : 'customer';

    const profile: UserProfile = {
      uid: firebaseUser.uid,
      fullName: (firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Global Traveler').slice(0, 120),
      email: (firebaseUser.email || 'user@globalticketpro.com').slice(0, 200),
      phone: '',
      avatarUrl: (firebaseUser.photoURL || '').slice(0, 500),
      country: 'US',
      city: 'New York',
      language: 'en',
      currency: 'USD',
      role,
      status: 'active',
      kycStatus: isBootstrapAdmin ? 'verified' : 'unverified',
      acceptedTerms: true,
      createdAt: now,
      updatedAt: now,
    };

    const batch = writeBatch(db);
    batch.set(userRef, profile);
    batch.set(doc(db, 'users_public', firebaseUser.uid), {
      uid: firebaseUser.uid,
      displayName: profile.fullName,
      avatarUrl: profile.avatarUrl || '',
      country: profile.country,
      role: profile.role,
      verifiedBadge: isBootstrapAdmin,
      updatedAt: now,
    });
    if (isBootstrapAdmin) {
      batch.set(doc(db, 'admins', firebaseUser.uid), {
        uid: firebaseUser.uid,
        email: profile.email,
        grantedAt: now,
      });
      batch.set(doc(db, 'organizers', firebaseUser.uid), {
        id: firebaseUser.uid,
        userId: firebaseUser.uid,
        organizationName: `${profile.fullName} Official`.slice(0, 140),
        country: profile.country,
        city: profile.city || 'New York',
        approvalStatus: 'approved',
        subscriptionPlan: 'enterprise',
        eventLimit: 500,
        kycVerified: true,
        createdAt: now,
        updatedAt: now,
      });
    }
    await batch.commit();
    return profile;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${firebaseUser.uid}`);
  }
}

export async function applyOrEnsureOrganizerProfile(
  uid: string,
  info: { organizationName: string; country: string; city?: string }
): Promise<OrganizerProfile> {
  const verifiedUid = assertVerifiedAuth('submit organizer application');
  if (verifiedUid !== uid) {
    throw new Error('Permission denied: Authenticated UID does not match organizer profile.');
  }
  const now = new Date().toISOString();
  const orgRef = doc(db, 'organizers', uid);
  try {
    const existingSnap = await readDocServerFirst(orgRef);
    const cleanOrgName = (info.organizationName || 'Event Organizer').trim().slice(0, 140);
    const safeOrgName = cleanOrgName.length >= 2 ? cleanOrgName : 'Event Organizer';
    const safeCountry = (info.country || 'US').trim().slice(0, 80) || 'US';
    const safeCity = (info.city || '').trim().slice(0, 80);

    if (existingSnap.exists()) {
      const cur = existingSnap.data() as OrganizerProfile;
      if (cur.approvalStatus === 'pending' || cur.approvalStatus === 'approved') {
        await updateDoc(orgRef, {
          organizationName: safeOrgName,
          country: safeCountry,
          city: safeCity,
          updatedAt: now,
        });
        return { ...cur, organizationName: safeOrgName, country: safeCountry, city: safeCity, updatedAt: now };
      }
      return cur;
    }

    const callerIsAdmin = await checkCallerIsAdmin(uid);
    const newOrg: OrganizerProfile = {
      id: uid,
      userId: uid,
      organizationName: safeOrgName,
      country: safeCountry,
      city: safeCity,
      approvalStatus: callerIsAdmin ? 'approved' : 'pending',
      subscriptionPlan: callerIsAdmin ? 'enterprise' : 'starter',
      eventLimit: callerIsAdmin ? 500 : 25,
      kycVerified: callerIsAdmin,
      createdAt: now,
      updatedAt: now,
    };
    await setDoc(orgRef, newOrg);
    return newOrg;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `organizers/${uid}`);
  }
}

export interface SeedCatalogOptions {
  forceSync?: boolean;
  throwIfNotAdmin?: boolean;
}

export interface SeedCatalogResult {
  skipped: boolean;
  alreadyInitialized: boolean;
  createdEventsCount: number;
  createdTiersCount: number;
  createdRulesCount: number;
}

export async function seedInitialMarketplaceCatalog(
  adminUid: string,
  options: SeedCatalogOptions = {}
): Promise<SeedCatalogResult> {
  const verifiedUid = assertVerifiedAuth('initialize global marketplace catalog');
  const effectiveAdminUid = verifiedUid;
  if (adminUid && effectiveAdminUid !== adminUid) {
    throw new Error('Permission denied: Authenticated UID does not match the Super Admin context.');
  }
  const callerIsAdmin = await checkCallerIsAdmin(effectiveAdminUid);

  if (!callerIsAdmin) {
    if (options.throwIfNotAdmin) {
      throw new Error(
        'Permission denied: Only a verified active Super Admin can initialize or synchronize the global catalog.'
      );
    }
    return {
      skipped: true,
      alreadyInitialized: false,
      createdEventsCount: 0,
      createdTiersCount: 0,
      createdRulesCount: 0,
    };
  }

  const sentinelRef = doc(db, 'system_meta', 'catalog_seed_v1');
  let sentinelExists = false;
  try {
    const sentinelSnap = await getDoc(sentinelRef);
    sentinelExists = sentinelSnap.exists() && sentinelSnap.data()?.initialized === true;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'system_meta/catalog_seed_v1');
  }

  if (sentinelExists && !options.forceSync) {
    return {
      skipped: true,
      alreadyInitialized: true,
      createdEventsCount: 0,
      createdTiersCount: 0,
      createdRulesCount: 0,
    };
  }

  const now = new Date().toISOString();

  let commExists = false;
  try {
    commExists = (await getDoc(doc(db, 'commissions', 'default'))).exists();
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'commissions/default');
  }

  let seedOrgExists = false;
  try {
    seedOrgExists = (await getDoc(doc(db, 'organizers', 'seed_org_global'))).exists();
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'organizers/seed_org_global');
  }

  let seedWalletExists = false;
  try {
    seedWalletExists = (await getDoc(doc(db, 'wallets', 'wallet_seed_org_global'))).exists();
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'wallets/wallet_seed_org_global');
  }

  let couponExists = false;
  try {
    couponExists = (await getDoc(doc(db, 'coupons', 'cpn_welcome100'))).exists();
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'coupons/cpn_welcome100');
  }

  let missingEvents: EventItem[] = [];
  try {
    const evtSnaps = await Promise.all(
      SEED_EVENTS.map((evt) => getDoc(doc(db, 'events', evt.id)))
    );
    missingEvents = SEED_EVENTS.filter((_, idx) => !evtSnaps[idx].exists());
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'events');
  }

  let missingTiers: TicketType[] = [];
  try {
    const tierSnaps = await Promise.all(
      SEED_TICKET_TYPES.map((tt) => getDoc(doc(db, 'ticket_types', tt.id)))
    );
    missingTiers = SEED_TICKET_TYPES.filter((_, idx) => !tierSnaps[idx].exists());
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'ticket_types');
  }

  let missingRules: EventRule[] = [];
  try {
    const rulesSnap = await getDocs(
      query(collection(db, 'event_rules'), where('organizerId', '==', 'seed_org_global'))
    );
    const existingRuleIds = new Set(rulesSnap.docs.map((d) => d.id));
    missingRules = SEED_EVENT_RULES.filter((rule) => !existingRuleIds.has(rule.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'event_rules');
  }

  if (!commExists) {
    try {
      await setDoc(doc(db, 'commissions', 'default'), {
        ...DEFAULT_COMMISSION_CONFIG,
        updatedAt: now,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'commissions/default');
    }

    try {
      for (let i = 0; i < DEFAULT_COUNTRIES.length; i += 5) {
        const chunk = DEFAULT_COUNTRIES.slice(i, i + 5);
        const countryBatch = writeBatch(db);
        for (const c of chunk) {
          countryBatch.set(doc(db, 'countries', c.id), c);
        }
        await countryBatch.commit();
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'countries');
    }

    try {
      for (let i = 0; i < DEFAULT_CURRENCIES.length; i += 5) {
        const chunk = DEFAULT_CURRENCIES.slice(i, i + 5);
        const currencyBatch = writeBatch(db);
        for (const cur of chunk) {
          currencyBatch.set(doc(db, 'currencies', cur.id), cur);
        }
        await currencyBatch.commit();
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'currencies');
    }

    try {
      for (let i = 0; i < EVENT_CATEGORIES.length; i += 5) {
        const chunk = EVENT_CATEGORIES.slice(i, i + 5);
        const catBatch = writeBatch(db);
        for (const cat of chunk) {
          catBatch.set(doc(db, 'event_categories', cat.id), { ...cat, active: true });
        }
        await catBatch.commit();
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'event_categories');
    }
  }

  if (!seedOrgExists) {
    try {
      await setDoc(doc(db, 'organizers', 'seed_org_global'), {
        id: 'seed_org_global',
        userId: effectiveAdminUid,
        organizationName: 'Global Ticket Pro Official Partners',
        country: 'US',
        city: 'New York',
        approvalStatus: 'approved',
        subscriptionPlan: 'enterprise',
        eventLimit: 500,
        ratingAvg: 4.9,
        reviewCount: 181,
        kycVerified: true,
        createdAt: now,
        updatedAt: now,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'organizers/seed_org_global');
    }
  }

  if (!seedWalletExists) {
    try {
      await setDoc(doc(db, 'wallets', 'wallet_seed_org_global'), {
        id: 'wallet_seed_org_global',
        userId: effectiveAdminUid,
        ownerType: 'organizer',
        currency: 'USD',
        totalEarnings: 0,
        availableBalance: 0,
        pendingBalance: 0,
        withdrawnAmount: 0,
        updatedAt: now,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'wallets/wallet_seed_org_global');
    }
  }

  if (missingEvents.length > 0) {
    for (const evt of missingEvents) {
      try {
        await setDoc(doc(db, 'events', evt.id), evt);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `events/${evt.id}`);
      }
    }
  }

  if (missingTiers.length > 0) {
    for (const tt of missingTiers) {
      try {
        await setDoc(doc(db, 'ticket_types', tt.id), tt);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `ticket_types/${tt.id}`);
      }
    }
  }

  if (!couponExists) {
    try {
      await setDoc(doc(db, 'coupons', 'cpn_welcome100'), {
        id: 'cpn_welcome100',
        eventId: 'evt_dubai_cricket_2026',
        organizerId: effectiveAdminUid,
        code: 'GLOBAL100',
        discountPct: 100,
        maxUses: 500,
        usedCount: 0,
        active: true,
        expiresAt: '2027-12-31',
        createdAt: now,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'coupons/cpn_welcome100');
    }
  }

  if (missingRules.length > 0) {
    for (const rule of missingRules) {
      try {
        await setDoc(doc(db, 'event_rules', rule.id), rule);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `event_rules/${rule.id}`);
      }
    }
  }

  try {
    await setDoc(sentinelRef, {
      id: 'catalog_seed_v1',
      initialized: true,
      initializedBy: effectiveAdminUid,
      version: 1,
      seededEventsCount: SEED_EVENTS.length,
      updatedAt: now,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'system_meta/catalog_seed_v1');
  }

  return {
    skipped: false,
    alreadyInitialized: false,
    createdEventsCount: missingEvents.length,
    createdTiersCount: missingTiers.length,
    createdRulesCount: missingRules.length,
  };
}

export function subscribePublicCatalog(callbacks: {
  onEvents: (events: EventItem[]) => void;
  onTicketTypes: (types: TicketType[]) => void;
  onEventRules: (rules: EventRule[]) => void;
  onCountries: (countries: CountryConfig[]) => void;
  onCurrencies: (currencies: CurrencyConfig[]) => void;
  onCommissionConfig: (config: CommissionConfig) => void;
  onReady?: () => void;
  onError?: (err: unknown) => void;
}): Unsubscribe[] {
  const unsubs: Unsubscribe[] = [];

  unsubs.push(
    onSnapshot(
      query(collection(db, 'events'), where('status', 'in', ['published', 'paused', 'completed', 'cancelled'])),
      (snap) => {
        if (!snap.empty) {
          const byId = new Map<string, EventItem>();
          for (const d of snap.docs) {
            const item = d.data() as EventItem;
            byId.set(item.id || d.id, item);
          }
          callbacks.onEvents(Array.from(byId.values()));
        }
        callbacks.onReady?.();
      },
      (err) => {
        callbacks.onReady?.();
        callbacks.onError?.(err);
        handleFirestoreError(err, OperationType.LIST, 'events');
      }
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'ticket_types'), where('quantity', '>=', 0)),
      (snap) => {
        if (!snap.empty) {
          const byId = new Map<string, TicketType>();
          for (const d of snap.docs) {
            const item = d.data() as TicketType;
            byId.set(item.id || d.id, item);
          }
          callbacks.onTicketTypes(Array.from(byId.values()));
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'ticket_types')
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'event_rules'), where('sortOrder', '>=', 0)),
      (snap) => {
        if (!snap.empty) {
          const byId = new Map<string, EventRule>();
          for (const d of snap.docs) {
            const item = d.data() as EventRule;
            byId.set(item.id || d.id, item);
          }
          const sorted = Array.from(byId.values()).sort(
            (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || (a.createdAt || '').localeCompare(b.createdAt || '')
          );
          callbacks.onEventRules(sorted);
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'event_rules')
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'countries'), where('enabled', '==', true)),
      (snap) => {
        if (!snap.empty) {
          callbacks.onCountries(snap.docs.map((d) => d.data() as CountryConfig));
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'countries')
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'currencies'), where('enabled', '==', true)),
      (snap) => {
        if (!snap.empty) {
          callbacks.onCurrencies(snap.docs.map((d) => d.data() as CurrencyConfig));
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'currencies')
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'commissions'), where('type', '==', 'config')),
      (snap) => {
        const first = snap.docs[0]?.data() as CommissionConfig | undefined;
        if (first) {
          callbacks.onCommissionConfig(first);
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'commissions')
    )
  );

  return unsubs;
}

export async function updateUserProfileFields(
  uid: string,
  updates: Partial<Pick<UserProfile, 'fullName' | 'phone' | 'country' | 'city' | 'language' | 'currency' | 'role' | 'kycStatus'>>
): Promise<void> {
  const now = new Date().toISOString();
  const cleanUpdates: Record<string, unknown> = { updatedAt: now };
  if (updates.fullName !== undefined) cleanUpdates.fullName = updates.fullName.trim().slice(0, 120);
  if (updates.phone !== undefined) cleanUpdates.phone = updates.phone.trim().slice(0, 32);
  if (updates.country !== undefined) cleanUpdates.country = updates.country.trim().slice(0, 80);
  if (updates.city !== undefined) cleanUpdates.city = updates.city.trim().slice(0, 80);
  if (updates.language !== undefined) cleanUpdates.language = updates.language;
  if (updates.currency !== undefined) cleanUpdates.currency = updates.currency.trim().slice(0, 6);
  if (updates.role !== undefined) cleanUpdates.role = updates.role;
  if (updates.kycStatus !== undefined) cleanUpdates.kycStatus = updates.kycStatus;

  try {
    await updateDoc(doc(db, 'users', uid), cleanUpdates);
    if (cleanUpdates.fullName || cleanUpdates.country) {
      await updateDoc(doc(db, 'users_public', uid), {
        ...(cleanUpdates.fullName ? { displayName: cleanUpdates.fullName } : {}),
        ...(cleanUpdates.country ? { country: cleanUpdates.country } : {}),
        updatedAt: now,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

function sanitizeTournamentMeta(meta?: TournamentMeta): TournamentMeta | undefined {
  if (!meta) return undefined;
  const out: TournamentMeta = {};
  if (meta.tournamentName?.trim()) out.tournamentName = meta.tournamentName.trim().slice(0, 160);
  if (meta.gameOrSport?.trim()) out.gameOrSport = meta.gameOrSport.trim().slice(0, 80);
  if (meta.registrationDeadline?.trim()) out.registrationDeadline = meta.registrationDeadline.trim().slice(0, 40);
  if (meta.matchSchedule?.trim()) out.matchSchedule = meta.matchSchedule.trim().slice(0, 1000);
  if (meta.tournamentRulesSummary?.trim()) out.tournamentRulesSummary = meta.tournamentRulesSummary.trim().slice(0, 1500);
  if (meta.prizePool?.trim()) out.prizePool = meta.prizePool.trim().slice(0, 120);
  if (meta.entryFeeNote?.trim()) out.entryFeeNote = meta.entryFeeNote.trim().slice(0, 200);
  return Object.keys(out).length > 0 ? out : undefined;
}

function sanitizeFestivalMeta(meta?: FestivalMeta): FestivalMeta | undefined {
  if (!meta) return undefined;
  const out: FestivalMeta = {};
  if (meta.festivalName?.trim()) out.festivalName = meta.festivalName.trim().slice(0, 160);
  if (meta.festivalType?.trim()) out.festivalType = meta.festivalType.trim().slice(0, 80);
  if (Array.isArray(meta.performers)) {
    const cleanPerfs = meta.performers
      .filter((p) => typeof p === 'string' && p.trim().length > 0)
      .map((p) => p.trim().slice(0, 100))
      .slice(0, 30);
    if (cleanPerfs.length > 0) out.performers = cleanPerfs;
  }
  if (meta.scheduleSummary?.trim()) out.scheduleSummary = meta.scheduleSummary.trim().slice(0, 1000);
  return Object.keys(out).length > 0 ? out : undefined;
}

export async function createEventWithTiers(
  eventInput: Omit<EventItem, 'id' | 'soldQuantity' | 'createdAt' | 'updatedAt'>,
  tiers: { name: TicketType['name']; price: number; quantity: number; perks: string }[],
  ruleOptions?: {
    transferAllowed?: boolean;
    prohibitedItems?: string[];
  }
): Promise<string> {
  const uid = assertVerifiedAuth('create or publish an event');

  const cleanTitle = eventInput.title.trim();
  const cleanCity = eventInput.city.trim();
  const cleanVenue = eventInput.venue.trim();
  const cleanDesc = eventInput.description.trim();
  const cleanCountry = eventInput.country.trim();

  if (cleanTitle.length < 3 || cleanTitle.length > 160) {
    throw new Error('Event title must be between 3 and 160 characters.');
  }
  if (cleanCountry.length < 2) {
    throw new Error('Please select a valid event country.');
  }
  if (cleanCity.length < 2 || cleanCity.length > 80) {
    throw new Error('Event city must be at least 2 characters.');
  }
  if (cleanVenue.length < 2 || cleanVenue.length > 160) {
    throw new Error('Event venue must be at least 2 characters.');
  }
  if (cleanDesc.length < 10 || cleanDesc.length > 4000) {
    throw new Error('Full event description must be at least 10 characters.');
  }
  if (!eventInput.eventDate || !eventInput.eventTime) {
    throw new Error('Event date and start time are required.');
  }
  if (!eventInput.saleStartDate || !eventInput.saleEndDate) {
    throw new Error('Ticket sale start and end dates are required.');
  }
  if (eventInput.saleEndDate < eventInput.saleStartDate) {
    throw new Error('Ticket sale end date cannot be earlier than the sale start date.');
  }
  if (!tiers || tiers.length === 0) {
    throw new Error('Add at least one ticket tier with quantity >= 1.');
  }

  for (const tier of tiers) {
    if (!Number.isFinite(tier.price) || tier.price < 0) {
      throw new Error(`Invalid price on tier "${tier.name}". Price must be 0 or higher.`);
    }
    if (!Number.isInteger(tier.quantity) || tier.quantity < 1) {
      throw new Error(`Invalid quantity on tier "${tier.name}". Quantity must be a whole number >= 1.`);
    }
  }

  const totalQuantity = tiers.reduce((acc, t) => acc + t.quantity, 0);
  if (totalQuantity < 1 || totalQuantity > 1000000) {
    throw new Error('Total event ticket inventory must be between 1 and 1,000,000.');
  }

  const now = new Date().toISOString();
  const eventId = makeId('evt');

  try {
    const callerIsAdmin = await checkCallerIsAdmin(uid);
    if (!callerIsAdmin) {
      const [userSnap, orgSnap] = await Promise.all([
        readDocServerFirst(doc(db, 'users', uid)),
        readDocServerFirst(doc(db, 'organizers', uid)),
      ]);
      if (!userSnap.exists()) {
        throw new Error(
          `Profile missing: No user profile found at /users/${uid}. Please complete your registration in Profile first.`
        );
      }
      const userProf = userSnap.data() as UserProfile;
      if (userProf.uid !== uid) {
        throw new Error(
          `Profile UID mismatch: Document /users/${uid} has uid "${userProf.uid}". Contact Super Admin to repair your profile.`
        );
      }
      if (userProf.status === 'suspended') {
        throw new Error(
          `Account suspended: Profile (${uid}) is marked as suspended. Only a verified Super Admin can reactivate your account.`
        );
      }
      if (userProf.status === 'pending_kyc') {
        throw new Error(
          `Account pending activation: Profile (${uid}) is awaiting Super Admin activation before creating events.`
        );
      }
      if (userProf.role !== 'organizer' && userProf.role !== 'super_admin') {
        throw new Error(
          `Organizer role required: Your account role is "${userProf.role}". Switch to Event Organizer in Profile and obtain Super Admin approval before creating events.`
        );
      }
      if (!orgSnap.exists()) {
        throw new Error(
          `Organizer approval required: No organizer application exists at /organizers/${uid}. Submit your Organizer profile in Profile or request approval from a Super Admin.`
        );
      }
      const orgStatus = (orgSnap.data() as OrganizerProfile).approvalStatus;
      if (orgStatus === 'suspended' || orgStatus === 'rejected') {
        throw new Error(
          `Organizer account ${orgStatus}: Your organizer profile (${uid}) is ${orgStatus}. Contact a Super Admin to restore event permissions.`
        );
      }
      if (orgStatus !== 'approved') {
        throw new Error(
          `Organizer approval pending: Your organizer profile (${uid}) currently has approvalStatus "${orgStatus}". Wait for Super Admin approval before creating events.`
        );
      }
    }

    const minPrice = Math.min(...tiers.map((t) => Math.round(t.price * 100) / 100));
    const safeOrganizerName = (eventInput.organizerName || auth.currentUser?.displayName || 'Event Organizer')
      .trim()
      .slice(0, 140);
    const cleanOrganizerName = safeOrganizerName.length >= 2 ? safeOrganizerName : 'Event Organizer';
    const cleanMinAge =
      typeof eventInput.minimumAge === 'number' && Number.isFinite(eventInput.minimumAge)
        ? Math.max(0, Math.min(99, Math.floor(eventInput.minimumAge)))
        : 0;
    const cleanTaxPct =
      typeof eventInput.taxRatePct === 'number' && Number.isFinite(eventInput.taxRatePct)
        ? Math.max(0, Math.min(50, eventInput.taxRatePct))
        : 0;

    const effectiveFormat = eventInput.eventFormat;
    const cleanTournamentMeta =
      effectiveFormat === 'festival' || effectiveFormat === 'standard'
        ? undefined
        : sanitizeTournamentMeta(eventInput.tournamentMeta);
    const cleanFestivalMeta =
      effectiveFormat === 'tournament' || effectiveFormat === 'standard' || cleanTournamentMeta
        ? undefined
        : sanitizeFestivalMeta(eventInput.festivalMeta);
    const {
      tournamentMeta: _rawTm,
      festivalMeta: _rawFm,
      eventFormat: _rawEf,
      ...baseEventInput
    } = eventInput;

    const eventDoc: EventItem = {
      ...baseEventInput,
      id: eventId,
      organizerId: uid,
      organizerName: cleanOrganizerName,
      title: cleanTitle,
      shortDescription: (eventInput.shortDescription || '').trim().slice(0, 320),
      ...(effectiveFormat ? { eventFormat: effectiveFormat } : {}),
      ...(cleanTournamentMeta ? { tournamentMeta: cleanTournamentMeta } : {}),
      ...(cleanFestivalMeta ? { festivalMeta: cleanFestivalMeta } : {}),
      description: cleanDesc,
      country: cleanCountry,
      city: cleanCity,
      venue: cleanVenue,
      doorsOpenTime: (eventInput.doorsOpenTime || '').trim().slice(0, 32),
      posterUrl: (eventInput.posterUrl || '').trim().slice(0, 1000),
      galleryUrls: (eventInput.galleryUrls || []).filter((u) => typeof u === 'string' && u.trim().length > 0).slice(0, 8),
      participatingTeams: (eventInput.participatingTeams || []).filter((t) => typeof t === 'string' && t.trim().length > 0).slice(0, 24),
      highlights: (eventInput.highlights || []).filter((h) => typeof h === 'string' && h.trim().length > 0).slice(0, 16),
      minimumAge: cleanMinAge,
      taxRatePct: cleanTaxPct,
      basePrice: minPrice,
      totalQuantity,
      soldQuantity: 0,
      createdAt: now,
      updatedAt: now,
    };

    const tierDocs: TicketType[] = tiers.map((tier) => ({
      id: makeId('tt'),
      eventId,
      organizerId: uid,
      name: tier.name,
      price: Math.round(tier.price * 100) / 100,
      currency: eventInput.baseCurrency,
      quantity: Math.floor(tier.quantity),
      sold: 0,
      perks: (tier.perks || '').trim().slice(0, 300),
      createdAt: now,
      updatedAt: now,
    }));

    // Batch 1: atomic event + first ticket tier (minimal document-access lookups, safely below Firestore's 20-call cap)
    try {
      const coreBatch = writeBatch(db);
      coreBatch.set(doc(db, 'events', eventId), eventDoc);
      for (const ttDoc of tierDocs.slice(0, 1)) {
        coreBatch.set(doc(db, 'ticket_types', ttDoc.id), ttDoc);
      }
      await coreBatch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `events/${eventId}`);
    }

    // Commit any additional ticket tiers in chunks of 2
    if (tierDocs.length > 1) {
      try {
        for (let i = 1; i < tierDocs.length; i += 2) {
          const extraTierBatch = writeBatch(db);
          for (const ttDoc of tierDocs.slice(i, i + 2)) {
            extraTierBatch.set(doc(db, 'ticket_types', ttDoc.id), ttDoc);
          }
          await extraTierBatch.commit();
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `ticket_types/${eventId}`);
      }
    }

    // Automatically attach 5-category per-event rules in chunks of 2
    const defaultRules = buildDefaultRulesForEvent(eventId, uid, eventInput.refundPolicy, {
      minimumAge: cleanMinAge,
      transferAllowed: ruleOptions?.transferAllowed ?? true,
      prohibitedItems: ruleOptions?.prohibitedItems,
      idPrefix: makeId('rl'),
      nowIso: now,
    });
    try {
      for (let i = 0; i < defaultRules.length; i += 2) {
        const rulesBatch = writeBatch(db);
        for (const rule of defaultRules.slice(i, i + 2)) {
          rulesBatch.set(doc(db, 'event_rules', rule.id), rule);
        }
        await rulesBatch.commit();
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `event_rules/${eventId}`);
    }

    // Ensure organizer wallet & organizer profile in non-blocking follow-up writes
    const walletId = `wallet_${uid}`;
    try {
      const existingWallet = await getDoc(doc(db, 'wallets', walletId));
      if (!existingWallet.exists()) {
        await setDoc(doc(db, 'wallets', walletId), {
          id: walletId,
          userId: uid,
          ownerType: 'organizer',
          currency: 'USD',
          totalEarnings: 0,
          availableBalance: 0,
          pendingBalance: 0,
          withdrawnAmount: 0,
          updatedAt: now,
        });
      }
    } catch {
      // Non-fatal follow-up
    }

    try {
      const orgSnap = await getDoc(doc(db, 'organizers', uid));
      if (!orgSnap.exists()) {
        await setDoc(doc(db, 'organizers', uid), {
          id: uid,
          userId: uid,
          organizationName: cleanOrganizerName,
          country: cleanCountry,
          city: cleanCity,
          approvalStatus: callerIsAdmin ? 'approved' : 'pending',
          subscriptionPlan: callerIsAdmin ? 'enterprise' : 'starter',
          eventLimit: callerIsAdmin ? 500 : 25,
          kycVerified: callerIsAdmin,
          createdAt: now,
          updatedAt: now,
        });
      }
    } catch {
      // Non-fatal follow-up
    }

    return eventId;
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('{')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.CREATE, `events/${eventId}`);
  }
}

export async function updateEventStatus(
  eventId: string,
  status: EventItem['status']
): Promise<void> {
  assertVerifiedAuth('update event status');
  try {
    if (status === 'published') {
      const [evtSnap, tiersSnap] = await Promise.all([
        getDoc(doc(db, 'events', eventId)),
        getDocs(query(collection(db, 'ticket_types'), where('eventId', '==', eventId))),
      ]);
      if (!evtSnap.exists()) {
        throw new Error('Event record not found.');
      }
      const evt = evtSnap.data() as EventItem;
      if (!evt.title?.trim() || !evt.venue?.trim() || !evt.city?.trim() || !evt.eventDate) {
        throw new Error('Event is missing required title, location, or date details.');
      }
      const tiers = tiersSnap.docs.map((d) => d.data() as TicketType);
      const totalCapacity = tiers.reduce((sum, t) => sum + t.quantity, 0);
      if (tiers.length === 0 || totalCapacity < 1) {
        throw new Error('Add at least one ticket tier with capacity >= 1 in Inventory before publishing.');
      }
    }
    await updateDoc(doc(db, 'events', eventId), {
      status,
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `events/${eventId}`);
  }
}

export async function fetchTicketTypesForEvent(eventId: string): Promise<TicketType[]> {
  try {
    const snap = await getDocs(query(collection(db, 'ticket_types'), where('eventId', '==', eventId)));
    return snap.docs
      .map((d) => d.data() as TicketType)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.price - b.price);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `ticket_types/${eventId}`);
  }
}

export async function createTicketTypeInventory(input: {
  eventId: string;
  name: TicketType['name'];
  price: number;
  currency: string;
  quantity: number;
  perks?: string;
}): Promise<TicketType> {
  const uid = assertVerifiedAuth('manage ticket inventory');
  if (!Number.isFinite(input.price) || input.price < 0) {
    throw new Error('Ticket price must be 0 or higher.');
  }
  if (!Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > 1000000) {
    throw new Error('Ticket quantity must be a whole number of at least 1.');
  }

  const now = new Date().toISOString();
  const ttId = makeId('tt');

  try {
    const callerIsAdmin = await checkCallerIsAdmin(uid);
    const existingSnap = await getDocs(query(collection(db, 'ticket_types'), where('eventId', '==', input.eventId)));
    const existingTiers = existingSnap.docs.map((d) => d.data() as TicketType);

    let createdTier!: TicketType;
    await runTransaction(db, async (tx) => {
      const eventRef = doc(db, 'events', input.eventId);
      const eventSnap = await tx.get(eventRef);
      if (!eventSnap.exists()) {
        throw new Error('Parent event not found.');
      }
      const eventData = eventSnap.data() as EventItem;
      if (eventData.organizerId !== uid && !callerIsAdmin) {
        throw new Error('Permission denied: Only the event organizer or Super Admin can add ticket tiers to this event.');
      }

      const cleanPrice = Math.round(input.price * 100) / 100;
      const cleanQty = Math.floor(input.quantity);

      createdTier = {
        id: ttId,
        eventId: input.eventId,
        organizerId: eventData.organizerId || uid,
        name: input.name,
        price: cleanPrice,
        currency: input.currency || eventData.baseCurrency || 'USD',
        quantity: cleanQty,
        sold: 0,
        perks: (input.perks || '').trim().slice(0, 300),
        createdAt: now,
        updatedAt: now,
      };

      const nextTiers = [...existingTiers, createdTier];
      const nextTotalQuantity = nextTiers.reduce((sum, t) => sum + t.quantity, 0);
      if (nextTotalQuantity < eventData.soldQuantity || nextTotalQuantity > 1000000) {
        throw new Error('Total event capacity must stay between sold tickets and 1,000,000.');
      }
      const nextBasePrice = Math.min(...nextTiers.map((t) => t.price));

      tx.set(doc(db, 'ticket_types', ttId), createdTier);
      tx.update(eventRef, {
        totalQuantity: nextTotalQuantity,
        basePrice: nextBasePrice,
        updatedAt: now,
      });
    });

    return createdTier;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `ticket_types/${ttId}`);
  }
}

export async function updateTicketTypeInventory(
  ticketTypeId: string,
  updates: {
    name: TicketType['name'];
    price: number;
    quantity: number;
    perks?: string;
  }
): Promise<void> {
  const uid = assertVerifiedAuth('update ticket inventory');
  if (!Number.isFinite(updates.price) || updates.price < 0) {
    throw new Error('Ticket price must be 0 or higher.');
  }
  if (!Number.isInteger(updates.quantity) || updates.quantity < 1 || updates.quantity > 1000000) {
    throw new Error('Ticket quantity must be a whole number of at least 1.');
  }

  const now = new Date().toISOString();
  try {
    const callerIsAdmin = await checkCallerIsAdmin(uid);
    const tierRef = doc(db, 'ticket_types', ticketTypeId);
    const tierPeek = await getDoc(tierRef);
    if (!tierPeek.exists()) {
      throw new Error('Ticket tier not found.');
    }
    const eventId = (tierPeek.data() as TicketType).eventId;
    const siblingSnap = await getDocs(query(collection(db, 'ticket_types'), where('eventId', '==', eventId)));
    const siblings = siblingSnap.docs.map((d) => d.data() as TicketType);

    await runTransaction(db, async (tx) => {
      const latestTierSnap = await tx.get(tierRef);
      const eventRef = doc(db, 'events', eventId);
      const eventSnap = await tx.get(eventRef);

      if (!latestTierSnap.exists() || !eventSnap.exists()) {
        throw new Error('Ticket tier or parent event no longer exists.');
      }

      const latestTier = latestTierSnap.data() as TicketType;
      const latestEvent = eventSnap.data() as EventItem;
      if (latestEvent.organizerId !== uid && !callerIsAdmin) {
        throw new Error('Permission denied: Only the event organizer or Super Admin can edit ticket tiers for this event.');
      }

      const cleanQty = Math.floor(updates.quantity);
      const cleanPrice = Math.round(updates.price * 100) / 100;

      if (cleanQty < latestTier.sold) {
        throw new Error(
          `Cannot reduce quantity to ${cleanQty} because ${latestTier.sold} ticket(s) are already sold in this tier.`
        );
      }

      const mergedTiers = siblings.map((t) =>
        t.id === ticketTypeId ? { ...latestTier, name: updates.name, price: cleanPrice, quantity: cleanQty } : t
      );
      const nextTotalQuantity = mergedTiers.reduce((sum, t) => sum + t.quantity, 0);
      if (nextTotalQuantity < latestEvent.soldQuantity || nextTotalQuantity > 1000000) {
        throw new Error('Total event capacity cannot fall below total tickets already sold.');
      }
      const nextBasePrice = Math.min(...mergedTiers.map((t) => t.price));

      tx.update(tierRef, {
        name: updates.name,
        price: cleanPrice,
        quantity: cleanQty,
        perks: (updates.perks || '').trim().slice(0, 300),
        updatedAt: now,
      });
      tx.update(eventRef, {
        totalQuantity: nextTotalQuantity,
        basePrice: nextBasePrice,
        updatedAt: now,
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `ticket_types/${ticketTypeId}`);
  }
}

export async function deleteTicketTypeInventory(ticketTypeId: string, eventId: string): Promise<void> {
  const uid = assertVerifiedAuth('delete ticket inventory');
  const now = new Date().toISOString();

  try {
    const callerIsAdmin = await checkCallerIsAdmin(uid);
    const siblingSnap = await getDocs(query(collection(db, 'ticket_types'), where('eventId', '==', eventId)));
    const siblings = siblingSnap.docs.map((d) => d.data() as TicketType);

    await runTransaction(db, async (tx) => {
      const tierRef = doc(db, 'ticket_types', ticketTypeId);
      const eventRef = doc(db, 'events', eventId);
      const [latestTierSnap, eventSnap] = await Promise.all([tx.get(tierRef), tx.get(eventRef)]);

      if (!latestTierSnap.exists() || !eventSnap.exists()) {
        throw new Error('Ticket tier or parent event no longer exists.');
      }
      const latestTier = latestTierSnap.data() as TicketType;
      const latestEvent = eventSnap.data() as EventItem;
      if (latestEvent.organizerId !== uid && !callerIsAdmin) {
        throw new Error('Permission denied: Only the event organizer or Super Admin can delete ticket tiers from this event.');
      }

      if (latestTier.sold > 0) {
        throw new Error(`Cannot delete "${latestTier.name}" because ${latestTier.sold} ticket(s) have already been sold.`);
      }

      const remainingTiers = siblings.filter((t) => t.id !== ticketTypeId);
      if (remainingTiers.length === 0) {
        throw new Error('An event must keep at least one ticket type. Add another tier before deleting this one.');
      }

      const nextTotalQuantity = remainingTiers.reduce((sum, t) => sum + t.quantity, 0);
      if (nextTotalQuantity < 1 || nextTotalQuantity < latestEvent.soldQuantity) {
        throw new Error('Remaining capacity cannot be less than 1 or less than already sold tickets.');
      }
      const nextBasePrice = Math.min(...remainingTiers.map((t) => t.price));

      tx.delete(tierRef);
      tx.update(eventRef, {
        totalQuantity: nextTotalQuantity,
        basePrice: nextBasePrice,
        updatedAt: now,
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `ticket_types/${ticketTypeId}`);
  }
}

export async function updateEventDetails(
  eventId: string,
  updates: Partial<
    Pick<
      EventItem,
      | 'organizerName'
      | 'title'
      | 'shortDescription'
      | 'categoryGroup'
      | 'category'
      | 'eventFormat'
      | 'tournamentMeta'
      | 'festivalMeta'
      | 'description'
      | 'posterUrl'
      | 'galleryUrls'
      | 'participatingTeams'
      | 'highlights'
      | 'country'
      | 'city'
      | 'venue'
      | 'eventDate'
      | 'eventTime'
      | 'doorsOpenTime'
      | 'saleStartDate'
      | 'saleEndDate'
      | 'refundPolicy'
      | 'minimumAge'
      | 'ageRestrictionNote'
      | 'contactEmail'
      | 'contactPhone'
      | 'contactWebsite'
      | 'taxRatePct'
      | 'licenseCode'
      | 'status'
    >
  >
): Promise<void> {
  assertVerifiedAuth('update event details');
  const cleanUpdates: Record<string, unknown> = {
    updatedAt: new Date().toISOString(),
  };

  if (updates.organizerName !== undefined) {
    const cleanOrgName = updates.organizerName.trim();
    if (cleanOrgName.length < 2 || cleanOrgName.length > 140) {
      throw new Error('Organizer name must be between 2 and 140 characters.');
    }
    cleanUpdates.organizerName = cleanOrgName;
  }

  if (updates.title !== undefined) {
    const cleanTitle = updates.title.trim();
    if (cleanTitle.length < 3 || cleanTitle.length > 160) {
      throw new Error('Event title must be between 3 and 160 characters.');
    }
    cleanUpdates.title = cleanTitle;
  }
  if (updates.shortDescription !== undefined) {
    cleanUpdates.shortDescription = updates.shortDescription.trim().slice(0, 320);
  }
  if (updates.categoryGroup !== undefined) cleanUpdates.categoryGroup = updates.categoryGroup;
  if (updates.category !== undefined) cleanUpdates.category = updates.category.trim().slice(0, 64);
  if (updates.eventFormat !== undefined) {
    cleanUpdates.eventFormat = updates.eventFormat;
    if (updates.eventFormat === 'standard') {
      cleanUpdates.tournamentMeta = deleteField();
      cleanUpdates.festivalMeta = deleteField();
    } else if (updates.eventFormat === 'tournament') {
      cleanUpdates.festivalMeta = deleteField();
      if (updates.tournamentMeta !== undefined) {
        const cleanTMeta = sanitizeTournamentMeta(updates.tournamentMeta);
        cleanUpdates.tournamentMeta = cleanTMeta ?? deleteField();
      }
    } else if (updates.eventFormat === 'festival') {
      cleanUpdates.tournamentMeta = deleteField();
      if (updates.festivalMeta !== undefined) {
        const cleanFMeta = sanitizeFestivalMeta(updates.festivalMeta);
        cleanUpdates.festivalMeta = cleanFMeta ?? deleteField();
      }
    }
  } else {
    if (updates.tournamentMeta !== undefined) {
      const cleanTMeta = sanitizeTournamentMeta(updates.tournamentMeta);
      cleanUpdates.tournamentMeta = cleanTMeta ?? deleteField();
      cleanUpdates.festivalMeta = deleteField();
    } else if (updates.festivalMeta !== undefined) {
      const cleanFMeta = sanitizeFestivalMeta(updates.festivalMeta);
      cleanUpdates.festivalMeta = cleanFMeta ?? deleteField();
      cleanUpdates.tournamentMeta = deleteField();
    }
  }
  if (updates.description !== undefined) {
    const cleanDesc = updates.description.trim();
    if (cleanDesc.length < 10 || cleanDesc.length > 4000) {
      throw new Error('Full event description must be between 10 and 4000 characters.');
    }
    cleanUpdates.description = cleanDesc;
  }
  if (updates.posterUrl !== undefined) cleanUpdates.posterUrl = updates.posterUrl.trim().slice(0, 1000);
  if (updates.galleryUrls !== undefined) {
    cleanUpdates.galleryUrls = updates.galleryUrls.filter((u) => typeof u === 'string' && u.trim().length > 0).slice(0, 8);
  }
  if (updates.participatingTeams !== undefined) {
    cleanUpdates.participatingTeams = updates.participatingTeams.filter((t) => typeof t === 'string' && t.trim().length > 0).slice(0, 24);
  }
  if (updates.highlights !== undefined) {
    cleanUpdates.highlights = updates.highlights.filter((h) => typeof h === 'string' && h.trim().length > 0).slice(0, 16);
  }
  if (updates.country !== undefined) {
    const cleanCountry = updates.country.trim().slice(0, 80);
    if (cleanCountry.length < 2) {
      throw new Error('Please select a valid event country.');
    }
    cleanUpdates.country = cleanCountry;
  }
  if (updates.city !== undefined) {
    const cleanCity = updates.city.trim();
    if (cleanCity.length < 2 || cleanCity.length > 80) {
      throw new Error('Event city must be between 2 and 80 characters.');
    }
    cleanUpdates.city = cleanCity;
  }
  if (updates.venue !== undefined) {
    const cleanVenue = updates.venue.trim();
    if (cleanVenue.length < 2 || cleanVenue.length > 160) {
      throw new Error('Event venue must be between 2 and 160 characters.');
    }
    cleanUpdates.venue = cleanVenue;
  }
  if (updates.eventDate !== undefined) cleanUpdates.eventDate = updates.eventDate.trim().slice(0, 32);
  if (updates.eventTime !== undefined) cleanUpdates.eventTime = updates.eventTime.trim().slice(0, 16);
  if (updates.doorsOpenTime !== undefined) cleanUpdates.doorsOpenTime = updates.doorsOpenTime.trim().slice(0, 32);
  if (updates.saleStartDate !== undefined) cleanUpdates.saleStartDate = updates.saleStartDate.trim().slice(0, 32);
  if (updates.saleEndDate !== undefined) cleanUpdates.saleEndDate = updates.saleEndDate.trim().slice(0, 32);
  if (updates.refundPolicy !== undefined) cleanUpdates.refundPolicy = updates.refundPolicy;
  if (updates.minimumAge !== undefined) {
    cleanUpdates.minimumAge = Number.isFinite(updates.minimumAge)
      ? Math.max(0, Math.min(99, Math.floor(updates.minimumAge)))
      : 0;
  }
  if (updates.taxRatePct !== undefined) {
    cleanUpdates.taxRatePct = Number.isFinite(updates.taxRatePct)
      ? Math.max(0, Math.min(50, updates.taxRatePct))
      : 0;
  }
  if (updates.ageRestrictionNote !== undefined) cleanUpdates.ageRestrictionNote = updates.ageRestrictionNote.trim().slice(0, 200);
  if (updates.contactEmail !== undefined) cleanUpdates.contactEmail = updates.contactEmail.trim().slice(0, 200);
  if (updates.contactPhone !== undefined) cleanUpdates.contactPhone = updates.contactPhone.trim().slice(0, 40);
  if (updates.contactWebsite !== undefined) cleanUpdates.contactWebsite = updates.contactWebsite.trim().slice(0, 300);
  if (updates.licenseCode !== undefined) cleanUpdates.licenseCode = updates.licenseCode.trim().slice(0, 64);
  if (updates.status !== undefined) cleanUpdates.status = updates.status;

  try {
    await updateDoc(doc(db, 'events', eventId), cleanUpdates);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `events/${eventId}`);
  }
}

export const LEGACY_FSD_EVENT_ID = 'evt_46762d8fd9f349';

export async function upgradeLegacyFsdEventIfNeeded(options?: {
  quiet?: boolean;
}): Promise<boolean> {
  const quiet = Boolean(options?.quiet);
  let uid: string;

  if (quiet) {
    const user = auth.currentUser;
    if (!user?.uid || user.emailVerified !== true) {
      return false;
    }
    uid = user.uid;
  } else {
    uid = assertVerifiedAuth('upgrade legacy event record');
  }

  if (!quiet && auth.currentUser) {
    await auth.currentUser.getIdToken(true);
  }

  const eventRef = doc(db, 'events', LEGACY_FSD_EVENT_ID);
  try {
    const [snap, callerIsAdmin] = await Promise.all([
      readDocServerFirst(eventRef),
      checkCallerIsAdmin(uid),
    ]);
    if (!snap.exists()) return false;

    const existing = snap.data() as Partial<EventItem>;
    const targetTitle = 'Faisalabad International Cricket Tournament 2027';
    const targetCity = 'Faisalabad';
    const targetCountry = 'PK';
    const targetVenue = 'Faisalabad Cricket Ground';
    const targetDate = '2027-02-15';
    const targetCategory = 'Cricket';
    const targetGroup = 'SPORTS';
    const targetFormat = 'tournament';
    const targetOrganizerName = 'Mubashar Sound & Electronics';
    const targetStatus = 'published';

    const needsUpgrade =
      existing.title !== targetTitle ||
      existing.city !== targetCity ||
      existing.country !== targetCountry ||
      existing.venue !== targetVenue ||
      existing.eventDate !== targetDate ||
      existing.category !== targetCategory ||
      existing.categoryGroup !== targetGroup ||
      existing.eventFormat !== targetFormat ||
      existing.status !== targetStatus ||
      (callerIsAdmin && existing.organizerName !== targetOrganizerName);

    if (!needsUpgrade) return false;

    const isOwner = existing.organizerId === uid;
    if (!callerIsAdmin && !isOwner) {
      if (quiet) return false;
      throw new Error('Permission denied: Only an approved organizer owner or Super Admin can upgrade this event.');
    }

    if (quiet && auth.currentUser) {
      await auth.currentUser.getIdToken(true);
    }

    const updatePayload: Record<string, unknown> = {
      title: targetTitle,
      city: targetCity,
      country: targetCountry,
      venue: targetVenue,
      eventDate: targetDate,
      category: targetCategory,
      categoryGroup: targetGroup,
      eventFormat: targetFormat,
      festivalMeta: deleteField(),
      status: targetStatus,
      updatedAt: new Date().toISOString(),
    };

    // Only Super Admin is permitted by Firestore rules to modify organizerName on existing events
    if (callerIsAdmin) {
      updatePayload.organizerName = targetOrganizerName;
    }

    await updateDoc(eventRef, updatePayload);
    await readDocServerFirst(eventRef);
    return true;
  } catch (err) {
    if (quiet) {
      return false;
    }
    handleFirestoreError(err, OperationType.UPDATE, `events/${LEGACY_FSD_EVENT_ID}`);
  }
}

export async function fetchRulesForEvent(eventId: string): Promise<EventRule[]> {
  try {
    const snap = await getDocs(query(collection(db, 'event_rules'), where('eventId', '==', eventId)));
    return snap.docs
      .map((d) => d.data() as EventRule)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `event_rules/${eventId}`);
  }
}

export async function createEventRule(input: {
  eventId: string;
  organizerId: string;
  category: EventRuleCategory;
  title: string;
  description: string;
  minimumAge?: number;
  transferAllowed?: boolean;
  prohibitedItems?: string[];
  mandatory: boolean;
  sortOrder: number;
  templateKey?: string;
}): Promise<EventRule> {
  const uid = assertVerifiedAuth('create event rules');
  const now = new Date().toISOString();
  const id = makeId('rule');

  const ruleDoc: EventRule = {
    id,
    eventId: input.eventId,
    organizerId: input.organizerId || uid,
    category: input.category,
    ...(input.templateKey ? { templateKey: input.templateKey.slice(0, 64) } : {}),
    title: input.title.trim().slice(0, 140),
    description: input.description.trim().slice(0, 1500),
    ...(typeof input.minimumAge === 'number' ? { minimumAge: Math.max(0, Math.min(99, input.minimumAge)) } : {}),
    ...(typeof input.transferAllowed === 'boolean' ? { transferAllowed: input.transferAllowed } : {}),
    ...(input.prohibitedItems && input.prohibitedItems.length > 0
      ? { prohibitedItems: input.prohibitedItems.slice(0, 20) }
      : {}),
    mandatory: input.mandatory,
    sortOrder: Math.max(0, Math.min(1000, input.sortOrder)),
    createdAt: now,
    updatedAt: now,
  };

  try {
    await setDoc(doc(db, 'event_rules', id), ruleDoc);
    return ruleDoc;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `event_rules/${id}`);
  }
}

export async function updateEventRule(
  ruleId: string,
  updates: Partial<
    Pick<
      EventRule,
      | 'category'
      | 'templateKey'
      | 'title'
      | 'description'
      | 'minimumAge'
      | 'transferAllowed'
      | 'prohibitedItems'
      | 'mandatory'
      | 'sortOrder'
    >
  >
): Promise<void> {
  try {
    assertVerifiedAuth('update event rules');
    const cleanUpdates: Record<string, unknown> = {
      updatedAt: new Date().toISOString(),
    };
    if (updates.category !== undefined) cleanUpdates.category = updates.category;
    if (updates.templateKey !== undefined) cleanUpdates.templateKey = updates.templateKey.slice(0, 64);
    if (updates.title !== undefined) cleanUpdates.title = updates.title.trim().slice(0, 140);
    if (updates.description !== undefined) cleanUpdates.description = updates.description.trim().slice(0, 1500);
    if (updates.minimumAge !== undefined) cleanUpdates.minimumAge = Math.max(0, Math.min(99, updates.minimumAge));
    if (updates.transferAllowed !== undefined) cleanUpdates.transferAllowed = updates.transferAllowed;
    if (updates.prohibitedItems !== undefined) cleanUpdates.prohibitedItems = updates.prohibitedItems.slice(0, 20);
    if (updates.mandatory !== undefined) cleanUpdates.mandatory = updates.mandatory;
    if (updates.sortOrder !== undefined) cleanUpdates.sortOrder = Math.max(0, Math.min(1000, updates.sortOrder));

    await updateDoc(doc(db, 'event_rules', ruleId), cleanUpdates);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `event_rules/${ruleId}`);
  }
}

export async function deleteEventRule(ruleId: string): Promise<void> {
  try {
    assertVerifiedAuth('delete event rules');
    await deleteDoc(doc(db, 'event_rules', ruleId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `event_rules/${ruleId}`);
  }
}

export async function applyDefaultRulesTemplate(
  event: EventItem,
  options?: { minimumAge?: number; transferAllowed?: boolean; prohibitedItems?: string[] }
): Promise<EventRule[]> {
  assertVerifiedAuth('apply default rules');
  const now = new Date().toISOString();
  const rules = buildDefaultRulesForEvent(event.id, event.organizerId, event.refundPolicy, {
    minimumAge: options?.minimumAge ?? event.minimumAge ?? 0,
    transferAllowed: options?.transferAllowed ?? true,
    prohibitedItems: options?.prohibitedItems,
    idPrefix: makeId('rl'),
    nowIso: now,
  });

  try {
    const batch = writeBatch(db);
    for (const r of rules) {
      batch.set(doc(db, 'event_rules', r.id), r);
    }
    await batch.commit();
    return rules;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `event_rules/${event.id}`);
  }
}

export async function validateCouponCode(eventId: string, code: string): Promise<CouponRecord | null> {
  try {
    const clean = code.trim().toUpperCase();
    const q = query(
      collection(db, 'coupons'),
      where('eventId', '==', eventId),
      where('code', '==', clean),
      where('active', '==', true)
    );
    const snap = await getDocs(q);
    if (snap.empty) return null;
    const coupon = snap.docs[0].data() as CouponRecord;
    if (coupon.usedCount >= coupon.maxUses) return null;
    return coupon;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'coupons');
  }
}

export async function completeBookingTransaction(params: {
  event: EventItem;
  ticketType: TicketType;
  quantity: number;
  customer: UserProfile;
  paymentProvider: PaymentProviderId;
  paymentSessionId?: string;
  coupon?: CouponRecord | null;
  sellerId?: string;
  acceptedEventRules: boolean;
  rulesSummary?: string;
  financials: {
    discountAmount: number;
    taxAmount: number;
    platformFee: number;
    sellerCommission: number;
    organizerNet: number;
    totalAmount: number;
  };
}): Promise<{ bookingId: string; tickets: TicketRecord[] }> {
  const uid = assertVerifiedAuth('complete a ticket booking');
  if (!params.acceptedEventRules) {
    throw new Error('Event rules and policies must be accepted before purchasing tickets.');
  }
  if (!Number.isInteger(params.quantity) || params.quantity < 1) {
    throw new Error('Ticket quantity must be at least 1.');
  }

  const now = new Date().toISOString();
  const bookingId = makeId('bk');
  const paymentId = makeId('pay');
  const tickets: TicketRecord[] = [];
  const cleanRulesSummary = (params.rulesSummary || '').slice(0, 2000);

  try {
    // Pre-check inventory before spending QR signing calls
    const [preEvtSnap, preTtSnap] = await Promise.all([
      getDoc(doc(db, 'events', params.event.id)),
      getDoc(doc(db, 'ticket_types', params.ticketType.id)),
    ]);

    if (!preEvtSnap.exists() || !preTtSnap.exists()) {
      throw new Error('Event or ticket tier is no longer available.');
    }

    const preEvt = preEvtSnap.data() as EventItem;
    const preTt = preTtSnap.data() as TicketType;

    if (preEvt.status !== 'published') {
      throw new Error(`Ticket sales are currently ${preEvt.status}.`);
    }
    const preTierLeft = Math.max(0, preTt.quantity - preTt.sold);
    if (params.quantity > preTierLeft) {
      throw new Error(
        preTierLeft === 0
          ? `${preTt.name} is sold out.`
          : `Only ${preTierLeft} ticket(s) remaining in ${preTt.name}.`
      );
    }
    if (preEvt.soldQuantity + params.quantity > preEvt.totalQuantity) {
      throw new Error('Requested quantity exceeds remaining event capacity.');
    }

    // Look up optional active seller before atomic transaction
    let matchedSellerId: string | null = null;
    if (params.sellerId && params.sellerId.trim()) {
      const sellerCodeClean = params.sellerId.trim().toUpperCase();
      const sellerSnap = await getDocs(
        query(collection(db, 'sellers'), where('sellerCode', '==', sellerCodeClean), where('status', '==', 'active'))
      );
      if (!sellerSnap.empty) {
        matchedSellerId = sellerSnap.docs[0].id;
      }
    }

    // Request server-signed cryptographic QR payloads for each ticket
    for (let i = 0; i < params.quantity; i++) {
      const ticketId = makeId('tkt');
      const ticketNumber = `GTP-${Date.now().toString(36).toUpperCase().slice(-5)}-${Math.random()
        .toString(36)
        .substring(2, 6)
        .toUpperCase()}`;

      const signRes = await fetch('/api/tickets/sign-qr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ticketId,
          ticketNumber,
          eventId: params.event.id,
          userId: uid,
          issuedAt: now,
        }),
      });
      if (!signRes.ok) {
        throw new Error('Failed to sign ticket QR payload.');
      }
      const { qrPayload, signature } = (await signRes.json()) as { qrPayload: string; signature: string };

      tickets.push({
        id: ticketId,
        ticketNumber,
        qrPayload,
        qrSignature: signature,
        bookingId,
        eventId: params.event.id,
        organizerId: preEvt.organizerId,
        ticketTypeId: params.ticketType.id,
        ticketTypeName: preTt.name,
        userId: uid,
        customerName: (params.customer.fullName || 'Attendee').trim().slice(0, 120) || 'Attendee',
        eventTitle: preEvt.title.trim().slice(0, 160),
        eventDate: preEvt.eventDate,
        venue: `${preEvt.venue}, ${preEvt.city}`.trim().slice(0, 160),
        price: params.financials.totalAmount / params.quantity,
        currency: preEvt.baseCurrency,
        paymentStatus: params.financials.totalAmount === 0 ? 'free' : 'paid',
        entryStatus: 'valid',
        sellerId: (params.sellerId || '').slice(0, 128),
        acceptedEventRules: true,
        acceptedRulesAt: now,
        rulesSummary: cleanRulesSummary,
        purchasedAt: now,
        updatedAt: now,
      });
    }

    const isCallerAdmin = await checkCallerIsAdmin(uid);
    const orgWalletId =
      preEvt.organizerId === 'seed_org_global'
        ? 'wallet_seed_org_global'
        : `wallet_${preEvt.organizerId}`;
    const shouldCheckOrgWallet =
      params.financials.organizerNet > 0 && (uid === preEvt.organizerId || isCallerAdmin);

    // Atomic Firestore transaction to prevent concurrent overselling
    await runTransaction(db, async (tx) => {
      const eventRef = doc(db, 'events', params.event.id);
      const ttRef = doc(db, 'ticket_types', params.ticketType.id);
      const latestEvtSnap = await tx.get(eventRef);
      const latestTtSnap = await tx.get(ttRef);

      const couponRef = params.coupon ? doc(db, 'coupons', params.coupon.id) : null;
      const couponSnap = couponRef ? await tx.get(couponRef) : null;

      const sellerRef = matchedSellerId ? doc(db, 'sellers', matchedSellerId) : null;
      const sellerSnap = sellerRef ? await tx.get(sellerRef) : null;

      const orgWalletRef = shouldCheckOrgWallet ? doc(db, 'wallets', orgWalletId) : null;
      const orgWalletSnap = orgWalletRef ? await tx.get(orgWalletRef) : null;

      const sellerDataPre = sellerSnap?.exists() ? (sellerSnap.data() as SellerProfile) : null;
      const shouldCheckSellerWallet = Boolean(
        sellerDataPre &&
          params.financials.sellerCommission > 0 &&
          (uid === sellerDataPre.userId || isCallerAdmin)
      );
      const sellerWalletRef =
        shouldCheckSellerWallet && sellerDataPre
          ? doc(db, 'wallets', `wallet_seller_${sellerDataPre.userId}`)
          : null;
      const sellerWalletSnap = sellerWalletRef ? await tx.get(sellerWalletRef) : null;

      if (!latestEvtSnap.exists() || !latestTtSnap.exists()) {
        throw new Error('Event or ticket tier is no longer available.');
      }

      const latestEvt = latestEvtSnap.data() as EventItem;
      const latestTt = latestTtSnap.data() as TicketType;

      if (latestEvt.status !== 'published') {
        throw new Error(`Ticket sales are currently ${latestEvt.status}.`);
      }
      const tierRemaining = Math.max(0, latestTt.quantity - latestTt.sold);
      if (params.quantity > tierRemaining) {
        throw new Error(
          tierRemaining === 0
            ? `${latestTt.name} just sold out.`
            : `Only ${tierRemaining} ticket(s) remaining in ${latestTt.name}.`
        );
      }
      if (latestEvt.soldQuantity + params.quantity > latestEvt.totalQuantity) {
        throw new Error('Requested quantity exceeds remaining event capacity.');
      }

      if (couponRef && couponSnap) {
        if (!couponSnap.exists()) {
          throw new Error('Applied coupon no longer exists.');
        }
        const latestCoupon = couponSnap.data() as CouponRecord;
        if (!latestCoupon.active || latestCoupon.usedCount >= latestCoupon.maxUses) {
          throw new Error('Applied coupon has expired or reached its redemption limit.');
        }
        tx.update(couponRef, {
          usedCount: latestCoupon.usedCount + 1,
        });
      }

      const bookingDoc: BookingRecord = {
        id: bookingId,
        userId: uid,
        eventId: latestEvt.id,
        organizerId: latestEvt.organizerId,
        ticketTypeId: latestTt.id,
        quantity: params.quantity,
        unitPrice: latestTt.price,
        discountAmount: params.financials.discountAmount,
        taxAmount: params.financials.taxAmount,
        platformFee: params.financials.platformFee,
        sellerCommission: params.financials.sellerCommission,
        organizerNet: params.financials.organizerNet,
        totalAmount: params.financials.totalAmount,
        currency: latestEvt.baseCurrency,
        couponCode: params.coupon?.code || '',
        sellerId: params.sellerId || '',
        paymentProvider: params.paymentProvider,
        paymentSessionId: params.paymentSessionId || '',
        acceptedEventRules: true,
        acceptedRulesAt: now,
        status: 'confirmed',
        createdAt: now,
        updatedAt: now,
      };
      tx.set(doc(db, 'bookings', bookingId), bookingDoc);

      const paymentDoc: PaymentRecord = {
        id: paymentId,
        bookingId,
        userId: uid,
        organizerId: latestEvt.organizerId,
        provider: params.paymentProvider,
        providerRef: params.paymentSessionId || (params.financials.totalAmount === 0 ? 'FREE_PASS' : ''),
        amount: params.financials.totalAmount,
        currency: latestEvt.baseCurrency,
        status: 'succeeded',
        verifiedByServer: true,
        createdAt: now,
      };
      tx.set(doc(db, 'payments', paymentId), paymentDoc);

      for (const tkt of tickets) {
        tx.set(doc(db, 'tickets', tkt.id), tkt);
      }

      tx.update(ttRef, {
        sold: latestTt.sold + params.quantity,
        updatedAt: now,
      });
      tx.update(eventRef, {
        soldQuantity: latestEvt.soldQuantity + params.quantity,
        updatedAt: now,
      });

      if (params.financials.platformFee > 0) {
        const commId = makeId('comm');
        tx.set(doc(db, 'commissions', commId), {
          id: commId,
          type: 'ledger',
          percentagePct: 5,
          fixedTicketFeeUsd: 0.5,
          defaultSellerCommissionPct: 4,
          withdrawalFeePct: 1.5,
          bookingId,
          amountUsd: params.financials.platformFee,
          updatedAt: now,
        });
      }

      if (orgWalletRef && orgWalletSnap?.exists()) {
        const w = orgWalletSnap.data() as WalletRecord;
        tx.update(orgWalletRef, {
          totalEarnings: Math.round((w.totalEarnings + params.financials.organizerNet) * 100) / 100,
          availableBalance: Math.round((w.availableBalance + params.financials.organizerNet) * 100) / 100,
          updatedAt: now,
        });
      }

      if (sellerRef && sellerSnap?.exists()) {
        const sellerDoc = sellerSnap.data() as SellerProfile;
        const earned = params.financials.sellerCommission;
        tx.update(sellerRef, {
          totalSalesCount: (sellerDoc.totalSalesCount ?? 0) + params.quantity,
          totalCommissionUsd: Math.round(((sellerDoc.totalCommissionUsd ?? 0) + earned) * 100) / 100,
          updatedAt: now,
        });
        if (sellerWalletRef && sellerWalletSnap?.exists()) {
          const sw = sellerWalletSnap.data() as WalletRecord;
          tx.update(sellerWalletRef, {
            totalEarnings: Math.round((sw.totalEarnings + earned) * 100) / 100,
            availableBalance: Math.round((sw.availableBalance + earned) * 100) / 100,
            updatedAt: now,
          });
        }
      }

      const notifDoc: NotificationRecord = {
        id: makeId('ntf'),
        userId: uid,
        type: 'ticket_purchase',
        title: `Confirmed: ${latestEvt.title}`.slice(0, 120),
        body: `${params.quantity}x ${latestTt.name} ticket(s) issued via ${params.paymentProvider.toUpperCase()}. Download your PDF pass or show QR at the gate.`.slice(0, 500),
        channel: 'email',
        read: false,
        createdAt: now,
      };
      tx.set(doc(db, 'notifications', notifDoc.id), notifDoc);
    });

    return { bookingId, tickets };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `bookings/${bookingId}`);
  }
}

export async function verifyAndCheckInTicket(
  qrPayload: string,
  expectedEventId?: string
): Promise<{
  ok: boolean;
  status: 'admitted' | 'already_used' | 'invalid_signature' | 'wrong_event' | 'unpaid' | 'not_found' | 'permission_denied';
  ticket?: TicketRecord;
  message: string;
}> {
  const uid = assertVerifiedAuth('verify and admit gate tickets');
  const callerIsAdmin = await checkCallerIsAdmin(uid);
  const trimmed = qrPayload.trim();

  // Support direct Ticket Number lookup (GTP-...) if staff enters ticket number manually
  if (/^GTP-[A-Z0-9\-]+$/i.test(trimmed)) {
    try {
      const targetNum = trimmed.toUpperCase();
      let ticket: TicketRecord | undefined;

      if (callerIsAdmin) {
        const snap = await getDocs(query(collection(db, 'tickets'), where('ticketNumber', '==', targetNum)));
        ticket = snap.docs[0]?.data() as TicketRecord | undefined;
      } else {
        const orgSnap = await getDocs(query(collection(db, 'tickets'), where('organizerId', '==', uid)));
        ticket = orgSnap.docs
          .map((d) => d.data() as TicketRecord)
          .find((t) => t.ticketNumber.toUpperCase() === targetNum);

        if (!ticket) {
          const ownSnap = await getDocs(query(collection(db, 'tickets'), where('userId', '==', uid)));
          ticket = ownSnap.docs
            .map((d) => d.data() as TicketRecord)
            .find((t) => t.ticketNumber.toUpperCase() === targetNum);
        }
      }

      if (!ticket) {
        return { ok: false, status: 'not_found', message: `Ticket number ${trimmed} not found in your accessible registry.` };
      }
      if (expectedEventId && ticket.eventId !== expectedEventId) {
        return { ok: false, status: 'wrong_event', ticket, message: 'Ticket belongs to a different event.' };
      }
      if (ticket.entryStatus === 'used') {
        return { ok: false, status: 'already_used', ticket, message: `Duplicate entry blocked. Already scanned at ${ticket.scannedAt || 'gate'}.` };
      }
      if (ticket.entryStatus === 'cancelled') {
        return { ok: false, status: 'unpaid', ticket, message: 'Ticket was cancelled or refunded.' };
      }
      if (ticket.organizerId !== uid && !callerIsAdmin) {
        return {
          ok: false,
          status: 'permission_denied',
          ticket,
          message: 'Valid ticket confirmed, but gate admission check-in is restricted to the Event Organizer or Super Admin.',
        };
      }

      const now = new Date().toISOString();
      await updateDoc(doc(db, 'tickets', ticket.id), {
        entryStatus: 'used',
        scannedAt: now,
        scannedBy: uid,
        updatedAt: now,
      });
      return {
        ok: true,
        status: 'admitted',
        ticket: { ...ticket, entryStatus: 'used', scannedAt: now, scannedBy: uid },
        message: `Entry approved for ${ticket.customerName} (${ticket.ticketTypeName}).`,
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tickets/${trimmed}`);
    }
  }

  // Step 1: Verify cryptographic HMAC signature on server
  const verifyRes = await fetch('/api/tickets/verify-qr', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ qrPayload: trimmed }),
  });
  const verifyData = (await verifyRes.json()) as {
    validSignature: boolean;
    ticketId?: string;
    ticketNumber?: string;
    eventId?: string;
  };

  if (!verifyRes.ok || !verifyData.validSignature || !verifyData.ticketId) {
    return { ok: false, status: 'invalid_signature', message: 'QR signature verification failed. Possible counterfeit ticket.' };
  }

  if (expectedEventId && verifyData.eventId !== expectedEventId) {
    return { ok: false, status: 'wrong_event', message: 'Ticket belongs to a different event.' };
  }

  try {
    const snap = await getDoc(doc(db, 'tickets', verifyData.ticketId));
    if (!snap.exists()) {
      return { ok: false, status: 'not_found', message: 'Ticket record not found in registry.' };
    }
    const ticket = snap.data() as TicketRecord;

    if (ticket.paymentStatus !== 'paid' && ticket.paymentStatus !== 'free') {
      return { ok: false, status: 'unpaid', ticket, message: `Ticket payment status is ${ticket.paymentStatus}.` };
    }
    if (ticket.entryStatus === 'used') {
      return {
        ok: false,
        status: 'already_used',
        ticket,
        message: `Duplicate entry blocked. Scanned previously at ${ticket.scannedAt || 'gate'}.`,
      };
    }
    if (ticket.entryStatus === 'cancelled') {
      return { ok: false, status: 'unpaid', ticket, message: 'Ticket was cancelled or refunded.' };
    }
    if (ticket.organizerId !== uid && !callerIsAdmin) {
      return {
        ok: false,
        status: 'permission_denied',
        ticket,
        message: 'QR signature verified, but gate admission check-in is restricted to the Event Organizer or Super Admin.',
      };
    }

    const now = new Date().toISOString();
    await updateDoc(doc(db, 'tickets', ticket.id), {
      entryStatus: 'used',
      scannedAt: now,
      scannedBy: uid,
      updatedAt: now,
    });

    return {
      ok: true,
      status: 'admitted',
      ticket: { ...ticket, entryStatus: 'used', scannedAt: now, scannedBy: uid },
      message: `Entry approved for ${ticket.customerName} (${ticket.ticketTypeName}).`,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `tickets/${verifyData.ticketId}`);
  }
}

export async function requestBookingRefund(booking: BookingRecord, reason: string): Promise<void> {
  const uid = assertVerifiedAuth('request a refund');
  const cleanReason = reason.trim().slice(0, 500);
  if (cleanReason.length < 5) {
    throw new Error('Refund reason must be at least 5 characters.');
  }
  const now = new Date().toISOString();
  const refundId = makeId('ref');
  const notifId = makeId('ntf');
  try {
    const batch = writeBatch(db);
    const refundDoc: RefundRecord = {
      id: refundId,
      bookingId: booking.id,
      userId: uid,
      organizerId: booking.organizerId,
      eventId: booking.eventId,
      amount: booking.totalAmount,
      currency: booking.currency,
      reason: cleanReason,
      status: 'requested',
      createdAt: now,
      updatedAt: now,
    };
    batch.set(doc(db, 'refunds', refundId), refundDoc);
    batch.update(doc(db, 'bookings', booking.id), {
      status: 'refund_requested',
      updatedAt: now,
    });
    batch.set(doc(db, 'notifications', notifId), {
      id: notifId,
      userId: uid,
      type: 'refund',
      title: 'Refund Request Submitted',
      body: `Refund request for booking ${booking.id} is under review.`.slice(0, 500),
      channel: 'email',
      read: false,
      createdAt: now,
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `refunds/${refundId}`);
  }
}

export async function registerPlayerForTournament(input: {
  eventId: string;
  gamerOrPlayerTag: string;
  teamName?: string;
  division?: string;
  country: string;
  entryFeePaid?: boolean;
  ticketId?: string;
}): Promise<void> {
  const uid = assertVerifiedAuth('register as a tournament player');
  const tag = input.gamerOrPlayerTag.trim().slice(0, 64);
  if (tag.length < 2) {
    throw new Error('Player / Gamer Tag must be at least 2 characters.');
  }
  const now = new Date().toISOString();
  const playerId = makeId('plr');
  try {
    const [eventSnap, existingSnap, callerIsAdmin] = await Promise.all([
      readDocServerFirst(doc(db, 'events', input.eventId)),
      getDocs(query(collection(db, 'players'), where('userId', '==', uid), where('eventId', '==', input.eventId))),
      checkCallerIsAdmin(uid),
    ]);
    if (!eventSnap.exists()) {
      throw new Error('Selected tournament was not found.');
    }
    const evt = eventSnap.data() as EventItem;
    if (evt.status !== 'published' && !callerIsAdmin) {
      throw new Error(`Registrations are currently closed (${evt.status}).`);
    }
    const duplicate = existingSnap.docs.some(
      (d) => (d.data() as PlayerRegistration).gamerOrPlayerTag.trim().toLowerCase() === tag.toLowerCase()
    );
    if (duplicate) {
      throw new Error(`Player tag "${tag}" is already registered for this tournament.`);
    }

    const isAdminPaid = callerIsAdmin && Boolean(input.entryFeePaid);
    const playerDoc: PlayerRegistration = {
      id: playerId,
      userId: uid,
      eventId: input.eventId,
      gamerOrPlayerTag: tag,
      teamName: (input.teamName || '').trim().slice(0, 80),
      division: (input.division || 'Open Qualifier').trim().slice(0, 60),
      country: input.country,
      entryFeePaid: isAdminPaid,
      ticketId: (input.ticketId || '').trim().slice(0, 128),
      status: isAdminPaid ? 'confirmed' : 'pending',
      matchSlot: 'Bracket Pending Assignment',
      createdAt: now,
      updatedAt: now,
    };
    await setDoc(doc(db, 'players', playerId), playerDoc);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `players/${playerId}`);
  }
}

export async function inviteSellerAccount(input: {
  userId: string;
  displayName: string;
  commissionPct: number;
}): Promise<SellerProfile> {
  const organizerId = assertVerifiedAuth('invite a ticket seller');
  const now = new Date().toISOString();
  const id = makeId('slr');
  const sellerCode = `SLR-${Math.random().toString(36).substring(2, 7).toUpperCase()}`;
  const docData: SellerProfile = {
    id,
    userId: input.userId.trim() || organizerId,
    organizerId,
    sellerCode,
    displayName: input.displayName.slice(0, 120),
    commissionPct: input.commissionPct,
    status: 'active',
    totalSalesCount: 0,
    totalCommissionUsd: 0,
    createdAt: now,
    updatedAt: now,
  };
  try {
    await setDoc(doc(db, 'sellers', id), docData);
    return docData;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `sellers/${id}`);
  }
}

export async function createEventCoupon(input: {
  eventId: string;
  code: string;
  discountPct: number;
  maxUses: number;
}): Promise<void> {
  const organizerId = assertVerifiedAuth('create a coupon code');
  const now = new Date().toISOString();
  const id = makeId('cpn');
  try {
    await setDoc(doc(db, 'coupons', id), {
      id,
      eventId: input.eventId,
      organizerId,
      code: input.code.trim().toUpperCase().slice(0, 40),
      discountPct: input.discountPct,
      maxUses: input.maxUses,
      usedCount: 0,
      active: true,
      expiresAt: '2027-12-31',
      createdAt: now,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `coupons/${id}`);
  }
}

export async function submitVerifiedReview(input: {
  eventId: string;
  organizerId: string;
  authorName: string;
  rating: number;
  comment: string;
  verifiedPurchase: boolean;
}): Promise<void> {
  const uid = assertVerifiedAuth('submit a review');
  const id = makeId('rev');
  const now = new Date().toISOString();
  try {
    await setDoc(doc(db, 'reviews', id), {
      id,
      eventId: input.eventId,
      organizerId: input.organizerId,
      userId: uid,
      authorName: input.authorName.slice(0, 120),
      rating: input.rating,
      comment: input.comment.slice(0, 1000),
      verifiedPurchase: input.verifiedPurchase,
      reported: false,
      createdAt: now,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `reviews/${id}`);
  }
}

export async function reportReview(reviewId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'reviews', reviewId), { reported: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `reviews/${reviewId}`);
  }
}

export async function submitPayoutRequest(input: {
  wallet: WalletRecord;
  amount: number;
  withdrawalFeePct: number;
  method: PayoutRecord['method'];
  destinationMask: string;
  kycVerified: boolean;
}): Promise<void> {
  const uid = assertVerifiedAuth('request a payout');
  if (!input.kycVerified) {
    throw new Error('Identity verification (KYC) must be completed before requesting a payout.');
  }
  if (input.amount <= 0 || input.amount > input.wallet.availableBalance) {
    throw new Error('Requested payout exceeds available balance.');
  }
  const now = new Date().toISOString();
  const payoutId = makeId('pyt');
  const feeAmount = Math.round(input.amount * (input.withdrawalFeePct / 100) * 100) / 100;
  const netAmount = Math.round((input.amount - feeAmount) * 100) / 100;

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'payouts', payoutId), {
      id: payoutId,
      userId: uid,
      walletId: input.wallet.id,
      amount: input.amount,
      feeAmount,
      netAmount,
      currency: input.wallet.currency,
      method: input.method,
      destinationMask: input.destinationMask.slice(0, 80),
      kycVerified: input.kycVerified,
      fraudCheckPassed: true,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    });
    batch.update(doc(db, 'wallets', input.wallet.id), {
      availableBalance: Math.round((input.wallet.availableBalance - input.amount) * 100) / 100,
      pendingBalance: Math.round((input.wallet.pendingBalance + input.amount) * 100) / 100,
      updatedAt: now,
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `payouts/${payoutId}`);
  }
}

export async function logSecurityAudit(
  action: string,
  targetCollection: string,
  targetId: string,
  severity: AuditLogRecord['severity'] = 'info',
  details?: string
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const id = makeId('aud');
  try {
    await setDoc(doc(db, 'audit_logs', id), {
      id,
      actorUid: uid,
      action: action.slice(0, 80),
      targetCollection: targetCollection.slice(0, 64),
      targetId: targetId.slice(0, 128),
      severity,
      details: (details || '').slice(0, 500),
      createdAt: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `audit_logs/${id}`);
  }
}

export async function selfActivateSellerAccount(displayName: string, commissionPct = 5): Promise<SellerProfile> {
  const uid = assertVerifiedAuth('activate a seller account');
  const now = new Date().toISOString();
  const id = `slr_${uid.slice(0, 12)}`;
  const sellerCode = `SLR-${uid.slice(0, 5).toUpperCase()}`;
  const sellerDoc: SellerProfile = {
    id,
    userId: uid,
    organizerId: uid,
    sellerCode,
    displayName: displayName.slice(0, 120),
    commissionPct,
    status: 'active',
    totalSalesCount: 0,
    totalCommissionUsd: 0,
    createdAt: now,
    updatedAt: now,
  };
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'sellers', id), sellerDoc);
    const walletId = `wallet_seller_${uid}`;
    const existingW = await getDoc(doc(db, 'wallets', walletId));
    if (!existingW.exists()) {
      batch.set(doc(db, 'wallets', walletId), {
        id: walletId,
        userId: uid,
        ownerType: 'seller',
        currency: 'USD',
        totalEarnings: 0,
        availableBalance: 0,
        pendingBalance: 0,
        withdrawnAmount: 0,
        updatedAt: now,
      });
    }
    await batch.commit();
    return sellerDoc;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `sellers/${id}`);
  }
}

export async function fetchUserDashboardData(uid: string) {
  try {
    const [ticketsSnap, bookingsSnap, notificationsSnap, playersSnap, walletsSnap, payoutsSnap, sellersSnap] =
      await Promise.all([
        getDocs(query(collection(db, 'tickets'), where('userId', '==', uid))),
        getDocs(query(collection(db, 'bookings'), where('userId', '==', uid))),
        getDocs(query(collection(db, 'notifications'), where('userId', '==', uid))),
        getDocs(query(collection(db, 'players'), where('userId', '==', uid))),
        getDocs(query(collection(db, 'wallets'), where('userId', '==', uid))),
        getDocs(query(collection(db, 'payouts'), where('userId', '==', uid))),
        getDocs(query(collection(db, 'sellers'), where('userId', '==', uid))),
      ]);

    const notifications = notificationsSnap.docs
      .map((d) => d.data() as NotificationRecord)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    return {
      tickets: ticketsSnap.docs.map((d) => d.data() as TicketRecord).sort((a, b) => b.purchasedAt.localeCompare(a.purchasedAt)),
      bookings: bookingsSnap.docs.map((d) => d.data() as BookingRecord).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      notifications,
      players: playersSnap.docs.map((d) => d.data() as PlayerRegistration),
      wallets: walletsSnap.docs.map((d) => d.data() as WalletRecord),
      payouts: payoutsSnap.docs.map((d) => d.data() as PayoutRecord),
      sellerProfiles: sellersSnap.docs.map((d) => d.data() as SellerProfile),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'user_dashboard');
  }
}

export async function fetchOrganizerDashboardData(uid: string) {
  try {
    const [eventsSnap, bookingsSnap, sellersSnap, refundsSnap, couponsSnap] = await Promise.all([
      getDocs(query(collection(db, 'events'), where('organizerId', '==', uid))),
      getDocs(query(collection(db, 'bookings'), where('organizerId', '==', uid))),
      getDocs(query(collection(db, 'sellers'), where('organizerId', '==', uid))),
      getDocs(query(collection(db, 'refunds'), where('organizerId', '==', uid))),
      getDocs(query(collection(db, 'coupons'), where('organizerId', '==', uid))),
    ]);

    return {
      events: eventsSnap.docs.map((d) => d.data() as EventItem),
      bookings: bookingsSnap.docs.map((d) => d.data() as BookingRecord),
      sellers: sellersSnap.docs.map((d) => d.data() as SellerProfile),
      refunds: refundsSnap.docs.map((d) => d.data() as RefundRecord),
      coupons: couponsSnap.docs.map((d) => d.data() as CouponRecord),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'organizer_dashboard');
  }
}

export async function sendTicketEmailReceiptRecord(ticket: TicketRecord, recipientEmail: string): Promise<void> {
  const uid = assertVerifiedAuth('send a ticket receipt');
  const now = new Date().toISOString();
  const id = makeId('ntf');
  try {
    await setDoc(doc(db, 'notifications', id), {
      id,
      userId: uid,
      type: 'ticket_purchase',
      title: `Ticket Copy Sent: ${ticket.ticketNumber}`.slice(0, 120),
      body: `PDF & QR pass copy for ${ticket.eventTitle} (${ticket.ticketTypeName}) dispatched to ${recipientEmail}.`.slice(0, 500),
      channel: 'email',
      read: false,
      createdAt: now,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `notifications/${id}`);
  }
}

export async function reconcileOrganizerWallet(
  uid: string,
  bookings: BookingRecord[],
  payouts: PayoutRecord[]
): Promise<WalletRecord | null> {
  const confirmedNet = Math.round(
    bookings
      .filter((b) => b.status === 'confirmed')
      .reduce((sum, b) => sum + (b.organizerNet ?? 0), 0) * 100
  ) / 100;
  const pendingOut = Math.round(
    payouts
      .filter((p) => p.walletId === `wallet_${uid}` && (p.status === 'pending' || p.status === 'approved'))
      .reduce((sum, p) => sum + p.amount, 0) * 100
  ) / 100;
  const paidOut = Math.round(
    payouts
      .filter((p) => p.walletId === `wallet_${uid}` && p.status === 'paid')
      .reduce((sum, p) => sum + p.amount, 0) * 100
  ) / 100;

  const walletId = `wallet_${uid}`;
  const now = new Date().toISOString();
  try {
    const snap = await getDoc(doc(db, 'wallets', walletId));
    const available = Math.max(0, Math.round((confirmedNet - pendingOut - paidOut) * 100) / 100);
    if (!snap.exists()) {
      if (confirmedNet <= 0) return null;
      const newWallet: WalletRecord = {
        id: walletId,
        userId: uid,
        ownerType: 'organizer',
        currency: 'USD',
        totalEarnings: confirmedNet,
        availableBalance: available,
        pendingBalance: pendingOut,
        withdrawnAmount: paidOut,
        updatedAt: now,
      };
      await setDoc(doc(db, 'wallets', walletId), newWallet);
      return newWallet;
    }
    const cur = snap.data() as WalletRecord;
    const nextTotal = Math.max(cur.totalEarnings, confirmedNet);
    const nextAvail = Math.max(0, Math.round((nextTotal - pendingOut - paidOut) * 100) / 100);
    if (
      Math.abs(nextTotal - cur.totalEarnings) > 0.005 ||
      Math.abs(nextAvail - cur.availableBalance) > 0.005
    ) {
      await updateDoc(doc(db, 'wallets', walletId), {
        totalEarnings: nextTotal,
        availableBalance: nextAvail,
        pendingBalance: pendingOut,
        withdrawnAmount: paidOut,
        updatedAt: now,
      });
      return {
        ...cur,
        totalEarnings: nextTotal,
        availableBalance: nextAvail,
        pendingBalance: pendingOut,
        withdrawnAmount: paidOut,
        updatedAt: now,
      };
    }
    return cur;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `wallets/${walletId}`);
  }
}

export async function fetchOrganizerPlayers(eventIds: string[]): Promise<PlayerRegistration[]> {
  if (eventIds.length === 0) return [];
  try {
    const snaps = await Promise.all(
      eventIds.map((evtId) =>
        getDocs(query(collection(db, 'players'), where('eventId', '==', evtId)))
      )
    );
    const results = snaps.flatMap((s) => s.docs.map((d) => d.data() as PlayerRegistration));
    return results.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'players');
  }
}

export async function fetchMyPlayerRegistrations(uid: string): Promise<PlayerRegistration[]> {
  try {
    const snap = await getDocs(query(collection(db, 'players'), where('userId', '==', uid)));
    return snap.docs
      .map((d) => d.data() as PlayerRegistration)
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'players');
  }
}

export async function updatePlayerRegistrationStatus(
  playerId: string,
  status: PlayerRegistration['status'],
  matchSlot: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'players', playerId), {
      status,
      matchSlot: matchSlot.slice(0, 120),
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `players/${playerId}`);
  }
}

export function normalizeTeamKey(teamName: string): string {
  const raw = teamName.trim().toLowerCase();
  const slug = raw
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  if (slug.length >= 2) return slug;
  let hash = 0;
  for (let i = 0; i < raw.length; i++) {
    hash = (hash * 31 + raw.charCodeAt(i)) >>> 0;
  }
  return `team_${hash.toString(36)}`;
}

export function buildDeterministicTeamId(eventId: string, teamName: string): string {
  const safeEvt = eventId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
  const key = normalizeTeamKey(teamName).slice(0, 60);
  return `tm_${safeEvt}_${key}`.slice(0, 120);
}

export function isValidCalendarDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isValidTime24(timeStr: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(timeStr);
}

export async function registerTournamentTeam(input: {
  eventId: string;
  teamName: string;
  captainName: string;
  captainTag: string;
  contactEmail: string;
  contactPhone: string;
  division: string;
  country: string;
  players: string[];
  notes?: string;
}): Promise<TournamentTeamRegistration> {
  const uid = assertVerifiedAuth('register a tournament team');
  const teamName = input.teamName.trim();
  const captainName = input.captainName.trim();
  const captainTag = input.captainTag.trim();
  const contactEmail = input.contactEmail.trim();
  const contactPhone = input.contactPhone.trim();
  const division = (input.division || 'Open Bracket').trim().slice(0, 60);
  const country = input.country.trim();
  const cleanPlayers = Array.from(
    new Set(
      input.players
        .map((p) => p.trim())
        .filter((p) => p.length > 0)
        .map((p) => p.slice(0, 80))
    )
  ).slice(0, 25);

  if (teamName.length < 2 || teamName.length > 80) {
    throw new Error('Team name must be between 2 and 80 characters.');
  }
  if (captainName.length < 2 || captainName.length > 120) {
    throw new Error('Captain full name must be between 2 and 120 characters.');
  }
  if (captainTag.length < 2 || captainTag.length > 64) {
    throw new Error('Captain player tag must be between 2 and 64 characters.');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(contactEmail) || contactEmail.length > 200) {
    throw new Error('Enter a valid captain contact email address.');
  }
  const digits = contactPhone.replace(/\D/g, '').length;
  if (contactPhone.length < 7 || contactPhone.length > 32 || digits < 7 || digits > 15) {
    throw new Error('Enter a valid captain contact phone number (7–15 digits).');
  }
  if (cleanPlayers.length < 1) {
    throw new Error('Add at least 1 player to the team roster.');
  }

  const teamKey = normalizeTeamKey(teamName);
  const teamId = buildDeterministicTeamId(input.eventId, teamName);
  const now = new Date().toISOString();

  try {
    const [eventSnap, myTeamsSnap, userSnap] = await Promise.all([
      readDocServerFirst(doc(db, 'events', input.eventId)),
      getDocs(query(collection(db, 'tournament_teams'), where('userId', '==', uid))),
      readDocServerFirst(doc(db, 'users', uid)),
    ]);

    if (userSnap.exists()) {
      const uProf = userSnap.data() as UserProfile;
      if (uProf.status === 'suspended') {
        throw new Error('Your account is suspended and cannot register a tournament team.');
      }
      if (uProf.status === 'pending_kyc') {
        throw new Error('Your account is pending activation before registering a tournament team.');
      }
    }

    if (!eventSnap.exists()) {
      throw new Error('Selected tournament could not be found.');
    }
    const evt = eventSnap.data() as EventItem;
    const isTournament =
      evt.eventFormat === 'tournament' ||
      (!evt.eventFormat && (evt.categoryGroup === 'SPORTS' || evt.categoryGroup === 'GAMING'));
    if (!isTournament) {
      throw new Error('Team registration is only available for tournament events.');
    }
    if (evt.status !== 'published') {
      throw new Error(`Team registration is closed while event status is "${evt.status}".`);
    }

    const myDuplicate = myTeamsSnap.docs.some((d) => {
      const t = d.data() as TournamentTeamRegistration;
      return t.eventId === input.eventId && (t.teamKey === teamKey || t.id === teamId) && t.status !== 'rejected';
    });
    if (myDuplicate) {
      throw new Error(`Team "${teamName}" is already registered by your account for this tournament.`);
    }

    const rejectedDoc = myTeamsSnap.docs.find((d) => {
      const t = d.data() as TournamentTeamRegistration;
      return d.id === teamId && t.status === 'rejected';
    });

    const lineupDuplicate = (evt.participatingTeams || []).some(
      (existingName) => normalizeTeamKey(existingName) === teamKey
    );
    if (lineupDuplicate) {
      throw new Error(`Team "${teamName}" is already registered in this tournament.`);
    }

    const teamDoc: TournamentTeamRegistration = {
      id: teamId,
      userId: uid,
      eventId: input.eventId,
      organizerId: evt.organizerId,
      teamName,
      teamKey,
      captainName,
      captainTag,
      contactEmail,
      contactPhone,
      division,
      country: country || 'PK',
      players: cleanPlayers,
      ...(input.notes?.trim() ? { notes: input.notes.trim().slice(0, 300) } : {}),
      status: 'pending',
      matchSlot: 'Pending Approval',
      createdAt: now,
      updatedAt: now,
    };

    if (rejectedDoc) {
      await deleteDoc(doc(db, 'tournament_teams', teamId));
    }

    try {
      await setDoc(doc(db, 'tournament_teams', teamId), teamDoc);
    } catch (writeErr: unknown) {
      const code = (writeErr as { code?: string })?.code;
      if (code === 'permission-denied' || code === 'already-exists') {
        throw new Error(`Team "${teamName}" is already registered for this tournament.`);
      }
      throw writeErr;
    }

    return teamDoc;
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('already registered') ||
        err.message.includes('suspended') ||
        err.message.includes('pending activation') ||
        err.message.includes('Team registration is'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.CREATE, `tournament_teams/${teamId}`);
  }
}

export async function reviewTournamentTeam(input: {
  team: TournamentTeamRegistration;
  status: TournamentTeamStatus;
  matchSlot?: string;
  reviewNote?: string;
}): Promise<void> {
  assertVerifiedAuth('review tournament team registration');
  const now = new Date().toISOString();
  const nextSlot = resolveMatchSlotOnReview(input.matchSlot ?? input.team.matchSlot, input.status);
  const nextNote = (input.reviewNote ?? input.team.reviewNote ?? '').trim().slice(0, 240);

  try {
    await updateDoc(doc(db, 'tournament_teams', input.team.id), {
      status: input.status,
      matchSlot: nextSlot,
      ...(nextNote ? { reviewNote: nextNote } : {}),
      updatedAt: now,
    });

    if (input.status === 'approved') {
      const eventRef = doc(db, 'events', input.team.eventId);
      const evtSnap = await readDocServerFirst(eventRef);
      if (evtSnap.exists()) {
        const evt = evtSnap.data() as EventItem;
        const currentTeams = Array.isArray(evt.participatingTeams) ? evt.participatingTeams : [];
        const existsInList = currentTeams.some(
          (name) => normalizeTeamKey(name) === normalizeTeamKey(input.team.teamName)
        );
        if (!existsInList && currentTeams.length < 24) {
          await updateDoc(eventRef, {
            participatingTeams: [...currentTeams, input.team.teamName],
            updatedAt: now,
          });
        }
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `tournament_teams/${input.team.id}`);
  }
}

export async function deleteTournamentTeam(teamId: string): Promise<void> {
  assertVerifiedAuth('remove tournament team registration');
  try {
    await deleteDoc(doc(db, 'tournament_teams', teamId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `tournament_teams/${teamId}`);
  }
}

export function subscribeMyTournamentTeams(
  uid: string,
  onTeams: (teams: TournamentTeamRegistration[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'tournament_teams'), where('userId', '==', uid)),
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as TournamentTeamRegistration)
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      onTeams(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'tournament_teams');
      } catch (wrapped) {
        if (onError) onError(wrapped);
        else console.error(wrapped);
      }
    }
  );
}

export function subscribeOrganizerTournamentTeams(
  organizerId: string,
  onTeams: (teams: TournamentTeamRegistration[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'tournament_teams'), where('organizerId', '==', organizerId)),
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as TournamentTeamRegistration)
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      onTeams(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'tournament_teams');
      } catch (wrapped) {
        if (onError) onError(wrapped);
        else console.error(wrapped);
      }
    }
  );
}

export function subscribeAllTournamentTeams(
  onTeams: (teams: TournamentTeamRegistration[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'tournament_teams'),
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as TournamentTeamRegistration)
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      onTeams(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'tournament_teams');
      } catch (wrapped) {
        if (onError) onError(wrapped);
        else console.error(wrapped);
      }
    }
  );
}

function validateAndCheckMatchConflicts(
  candidate: {
    matchId?: string;
    roundName: string;
    matchNumber: number;
    teamAName: string;
    teamBName: string;
    matchDate: string;
    matchTime: string;
    venue: string;
    status: TournamentMatchStatus;
  },
  existingMatches: TournamentMatch[]
): void {
  const round = candidate.roundName.trim();
  const teamA = candidate.teamAName.trim();
  const teamB = candidate.teamBName.trim();
  const venue = candidate.venue.trim();
  if (round.length < 2 || round.length > 64) {
    throw new Error('Round / stage name must be between 2 and 64 characters.');
  }
  if (!Number.isInteger(candidate.matchNumber) || candidate.matchNumber < 1 || candidate.matchNumber > 500) {
    throw new Error('Match number must be a whole number between 1 and 500.');
  }
  if (teamA.length < 2 || teamA.length > 80 || teamB.length < 2 || teamB.length > 80) {
    throw new Error('Both competing teams must be between 2 and 80 characters.');
  }
  if (teamA.toLowerCase() === teamB.toLowerCase()) {
    throw new Error('Team A and Team B cannot be the same team.');
  }
  if (!isValidCalendarDate(candidate.matchDate)) {
    throw new Error('Enter a valid match calendar date (YYYY-MM-DD).');
  }
  if (!isValidTime24(candidate.matchTime)) {
    throw new Error('Enter a valid 24-hour match time (HH:MM).');
  }
  const todayIso = new Date().toISOString().slice(0, 10);
  if (
    (candidate.status === 'scheduled' || candidate.status === 'live' || candidate.status === 'postponed') &&
    candidate.matchDate < todayIso
  ) {
    throw new Error(`Match date (${candidate.matchDate}) cannot be in the past.`);
  }
  if (venue.length < 2 || venue.length > 160) {
    throw new Error('Match venue must be between 2 and 160 characters.');
  }

  if (candidate.status === 'cancelled') return;

  const keyA = normalizeTeamKey(teamA);
  const keyB = normalizeTeamKey(teamB);
  const venueKey = venue.toLowerCase();

  for (const m of existingMatches) {
    if (candidate.matchId && m.id === candidate.matchId) continue;
    if (m.status === 'cancelled') continue;

    const mKeyA = normalizeTeamKey(m.teamAName);
    const mKeyB = normalizeTeamKey(m.teamBName);
    const samePair = (mKeyA === keyA && mKeyB === keyB) || (mKeyA === keyB && mKeyB === keyA);

    if (samePair && m.roundName.trim().toLowerCase() === round.toLowerCase()) {
      throw new Error(`Duplicate match: "${teamA} vs ${teamB}" is already scheduled in ${round}.`);
    }

    if (m.matchDate === candidate.matchDate && m.matchTime === candidate.matchTime) {
      if (mKeyA === keyA || mKeyB === keyA) {
        throw new Error(`Schedule conflict: "${teamA}" already has a match at ${candidate.matchDate} ${candidate.matchTime}.`);
      }
      if (mKeyA === keyB || mKeyB === keyB) {
        throw new Error(`Schedule conflict: "${teamB}" already has a match at ${candidate.matchDate} ${candidate.matchTime}.`);
      }
      if (m.venue.trim().toLowerCase() === venueKey) {
        throw new Error(`Venue conflict: "${venue}" is already booked at ${candidate.matchDate} ${candidate.matchTime}.`);
      }
    }
  }
}

export async function createTournamentMatch(
  input: {
    eventId: string;
    roundName: string;
    matchNumber: number;
    teamAId?: string;
    teamAName: string;
    teamBId?: string;
    teamBName: string;
    matchDate: string;
    matchTime: string;
    venue: string;
    status?: TournamentMatchStatus;
    scoreSummary?: string;
    notes?: string;
    bracketSlotId?: string;
  },
  transportDeps?: BackendTransportDeps
): Promise<TournamentMatch> {
  if (!transportDeps?.getIdToken) {
    assertVerifiedAuth('create a tournament match');
  }
  const status: TournamentMatchStatus = input.status || 'scheduled';

  const existingSnap = await getDocs(
    query(collection(db, 'tournament_matches'), where('eventId', '==', input.eventId))
  ).catch(() => null);
  if (existingSnap) {
    const existingMatches = existingSnap.docs.map((d) => d.data() as TournamentMatch);
    validateAndCheckMatchConflicts(
      {
        roundName: input.roundName,
        matchNumber: input.matchNumber,
        teamAName: input.teamAName,
        teamBName: input.teamBName,
        matchDate: input.matchDate,
        matchTime: input.matchTime,
        venue: input.venue,
        status,
      },
      existingMatches
    );
  }

  const scoreValidationError = validateMatchScoreSummary(input.scoreSummary);
  if (scoreValidationError) {
    throw new Error(scoreValidationError);
  }
  const scoreCreateField = buildMatchScoreCreateField(input.scoreSummary);

  return createTournamentMatchViaBackend(
    {
      eventId: input.eventId,
      roundName: input.roundName.trim().slice(0, 64),
      matchNumber: Math.floor(input.matchNumber),
      teamAId: (input.teamAId || normalizeTeamKey(input.teamAName)).slice(0, 128),
      teamAName: input.teamAName.trim().slice(0, 80),
      teamBId: (input.teamBId || normalizeTeamKey(input.teamBName)).slice(0, 128),
      teamBName: input.teamBName.trim().slice(0, 80),
      matchDate: input.matchDate.trim(),
      matchTime: input.matchTime.trim(),
      venue: input.venue.trim().slice(0, 160),
      status,
      ...(scoreCreateField.scoreSummary ? { scoreSummary: scoreCreateField.scoreSummary } : {}),
      ...(input.notes?.trim() ? { notes: input.notes.trim().slice(0, 300) } : {}),
      ...(input.bracketSlotId?.trim() ? { bracketSlotId: input.bracketSlotId.trim() } : {}),
    },
    transportDeps
  );
}

export async function updateTournamentMatch(
  match: TournamentMatch,
  updates: Partial<
    Pick<
      TournamentMatch,
      'roundName' | 'matchNumber' | 'teamAId' | 'teamAName' | 'teamBId' | 'teamBName' | 'matchDate' | 'matchTime' | 'venue' | 'status' | 'scoreSummary' | 'notes'
    >
  >,
  transportDeps?: BackendTransportDeps
): Promise<TournamentMatch> {
  if (!transportDeps?.getIdToken) {
    assertVerifiedAuth('update a tournament match');
  }
  const next = {
    roundName: (updates.roundName ?? match.roundName).trim().slice(0, 64),
    matchNumber: Math.floor(updates.matchNumber ?? match.matchNumber),
    teamAId: (updates.teamAId ?? match.teamAId).slice(0, 128),
    teamAName: (updates.teamAName ?? match.teamAName).trim().slice(0, 80),
    teamBId: (updates.teamBId ?? match.teamBId).slice(0, 128),
    teamBName: (updates.teamBName ?? match.teamBName).trim().slice(0, 80),
    matchDate: (updates.matchDate ?? match.matchDate).trim(),
    matchTime: (updates.matchTime ?? match.matchTime).trim(),
    venue: (updates.venue ?? match.venue).trim().slice(0, 160),
    status: updates.status ?? match.status,
  };

  const scoreValidationError =
    updates.scoreSummary !== undefined ? validateMatchScoreSummary(updates.scoreSummary) : null;
  if (scoreValidationError) {
    throw new Error(scoreValidationError);
  }
  const scoreUpdateField = buildMatchScoreUpdateField(updates.scoreSummary, deleteField());

  const existingSnap = await getDocs(
    query(collection(db, 'tournament_matches'), where('eventId', '==', match.eventId))
  ).catch(() => null);
  if (existingSnap) {
    const existingMatches = existingSnap.docs.map((d) => d.data() as TournamentMatch);
    validateAndCheckMatchConflicts({ ...next, matchId: match.id }, existingMatches);
  }

  return updateTournamentMatchViaBackend(
    match.eventId,
    match.id,
    {
      ...next,
      ...('scoreSummary' in scoreUpdateField
        ? {
            scoreSummary:
              typeof scoreUpdateField.scoreSummary === 'string'
                ? scoreUpdateField.scoreSummary
                : '',
          }
        : {}),
      ...(updates.notes !== undefined ? { notes: updates.notes.trim().slice(0, 300) } : {}),
    },
    transportDeps
  );
}

export async function deleteTournamentMatch(
  matchIdOrMatch: string | Pick<TournamentMatch, 'id' | 'eventId'>,
  eventIdArg?: string,
  transportDeps?: BackendTransportDeps
): Promise<{ deleted: boolean; matchId: string }> {
  if (!transportDeps?.getIdToken) {
    assertVerifiedAuth('delete a tournament match');
  }
  const matchId = typeof matchIdOrMatch === 'string' ? matchIdOrMatch : matchIdOrMatch.id;
  const eventId =
    typeof matchIdOrMatch === 'string' ? (eventIdArg || '').trim() : matchIdOrMatch.eventId;

  if (!eventId) {
    throw new Error('Event ID is required to delete a tournament match via the dedicated backend.');
  }

  return deleteTournamentMatchViaBackend(eventId, matchId, transportDeps);
}

export async function confirmTournamentWinnerAdvancement(
  input: ConfirmWinnerAdvancementInput,
  transportDeps?: BackendTransportDeps
): Promise<ConfirmWinnerAdvancementResponse> {
  if (!transportDeps?.getIdToken) {
    assertVerifiedAuth('confirm tournament winner advancement');
  }
  return confirmWinnerAdvancementViaBackend(input, transportDeps);
}

export async function reverseTournamentWinnerAdvancement(
  input: ReverseWinnerAdvancementInput,
  transportDeps?: BackendTransportDeps
): Promise<ReverseWinnerAdvancementResponse> {
  if (!transportDeps?.getIdToken) {
    assertVerifiedAuth('reverse tournament winner advancement');
  }
  return reverseWinnerAdvancementViaBackend(input, transportDeps);
}

export function subscribeTournamentMatches(
  eventId: string,
  onMatches: (matches: TournamentMatch[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'tournament_matches'), where('eventId', '==', eventId)),
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as TournamentMatch)
        .sort(
          (a, b) =>
            (a.matchDate || '').localeCompare(b.matchDate || '') ||
            (a.matchTime || '').localeCompare(b.matchTime || '') ||
            (a.matchNumber ?? 0) - (b.matchNumber ?? 0)
        );
      onMatches(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'tournament_matches');
      } catch (wrapped) {
        if (onError) onError(wrapped);
        else console.error(wrapped);
      }
    }
  );
}

export function subscribeOrganizerTournamentMatches(
  organizerId: string,
  onMatches: (matches: TournamentMatch[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'tournament_matches'), where('organizerId', '==', organizerId)),
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as TournamentMatch)
        .sort(
          (a, b) =>
            (a.matchDate || '').localeCompare(b.matchDate || '') ||
            (a.matchTime || '').localeCompare(b.matchTime || '') ||
            (a.matchNumber ?? 0) - (b.matchNumber ?? 0)
        );
      onMatches(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'tournament_matches');
      } catch (wrapped) {
        if (onError) onError(wrapped);
        else console.error(wrapped);
      }
    }
  );
}

export function subscribeAllTournamentMatches(
  onMatches: (matches: TournamentMatch[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'tournament_matches'),
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as TournamentMatch)
        .sort(
          (a, b) =>
            (a.matchDate || '').localeCompare(b.matchDate || '') ||
            (a.matchTime || '').localeCompare(b.matchTime || '') ||
            (a.matchNumber ?? 0) - (b.matchNumber ?? 0)
        );
      onMatches(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'tournament_matches');
      } catch (wrapped) {
        if (onError) onError(wrapped);
        else console.error(wrapped);
      }
    }
  );
}

export function subscribeTournamentAdvancements(
  eventId: string,
  onAdvancements: (advancements: TournamentAdvancementRecord[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (!eventId) {
    onAdvancements([]);
    return () => {};
  }
  return onSnapshot(
    query(collection(db, 'tournament_advancements'), where('eventId', '==', eventId)),
    (snap) => {
      onAdvancements(snap.docs.map((d) => d.data() as TournamentAdvancementRecord));
    },
    (err) => {
      if (onError) onError(err);
      else onAdvancements([]);
    }
  );
}

export function subscribeTournamentSlotClaims(
  eventId: string,
  onClaims: (claims: TournamentSlotClaimRecord[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (!eventId) {
    onClaims([]);
    return () => {};
  }
  return onSnapshot(
    query(collection(db, 'tournament_slot_claims'), where('eventId', '==', eventId)),
    (snap) => {
      onClaims(snap.docs.map((d) => d.data() as TournamentSlotClaimRecord));
    },
    (err) => {
      if (onError) onError(err);
      else onClaims([]);
    }
  );
}

export function subscribeTournamentBracketConfig(
  eventId: string,
  onConfig: (config: TournamentBracketConfigRecord | null) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (!eventId) {
    onConfig(null);
    return () => {};
  }
  return onSnapshot(
    doc(db, 'tournament_bracket_configs', eventId),
    (snap) => {
      onConfig(snap.exists() ? (snap.data() as TournamentBracketConfigRecord) : null);
    },
    (err) => {
      if (onError) onError(err);
      else onConfig(null);
    }
  );
}

export async function toggleCouponActive(couponId: string, active: boolean): Promise<void> {
  try {
    await updateDoc(doc(db, 'coupons', couponId), { active });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `coupons/${couponId}`);
  }
}

export async function approveOrRejectRefundWithBookingSync(
  refund: RefundRecord,
  nextStatus: 'approved' | 'rejected'
): Promise<void> {
  const now = new Date().toISOString();
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'refunds', refund.id), {
      status: nextStatus,
      updatedAt: now,
    });
    batch.update(doc(db, 'bookings', refund.bookingId), {
      status: nextStatus === 'approved' ? 'refunded' : 'confirmed',
      updatedAt: now,
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `refunds/${refund.id}`);
  }
}

export async function adminUpdateEventFlags(
  eventId: string,
  updates: Partial<Pick<EventItem, 'featured' | 'trending' | 'status'>>
): Promise<void> {
  try {
    await updateDoc(doc(db, 'events', eventId), {
      ...updates,
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `events/${eventId}`);
  }
}

export async function adminSaveCountry(country: CountryConfig): Promise<void> {
  try {
    await setDoc(doc(db, 'countries', country.id.toUpperCase()), {
      ...country,
      id: country.id.toUpperCase(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `countries/${country.id}`);
  }
}

export async function adminSaveCurrency(currency: CurrencyConfig): Promise<void> {
  try {
    await setDoc(doc(db, 'currencies', currency.id.toUpperCase()), {
      ...currency,
      id: currency.id.toUpperCase(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `currencies/${currency.id}`);
  }
}

export async function adminUpdatePayoutStatusAndWallet(
  payout: PayoutRecord,
  nextStatus: PayoutRecord['status']
): Promise<void> {
  const now = new Date().toISOString();
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'payouts', payout.id), { status: nextStatus, updatedAt: now });
    const walletSnap = await getDoc(doc(db, 'wallets', payout.walletId));
    if (walletSnap.exists()) {
      const w = walletSnap.data() as WalletRecord;
      if (nextStatus === 'paid') {
        batch.update(doc(db, 'wallets', payout.walletId), {
          pendingBalance: Math.max(0, Math.round((w.pendingBalance - payout.amount) * 100) / 100),
          withdrawnAmount: Math.round((w.withdrawnAmount + payout.amount) * 100) / 100,
          updatedAt: now,
        });
      } else if (nextStatus === 'rejected') {
        batch.update(doc(db, 'wallets', payout.walletId), {
          pendingBalance: Math.max(0, Math.round((w.pendingBalance - payout.amount) * 100) / 100),
          availableBalance: Math.round((w.availableBalance + payout.amount) * 100) / 100,
          updatedAt: now,
        });
      }
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `payouts/${payout.id}`);
  }
}

export async function adminModerateReview(reviewId: string, action: 'clear' | 'delete'): Promise<void> {
  try {
    if (action === 'delete') {
      await deleteDoc(doc(db, 'reviews', reviewId));
    } else {
      await updateDoc(doc(db, 'reviews', reviewId), { reported: false });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `reviews/${reviewId}`);
  }
}

export interface ServerAdminVerificationResult {
  authorized: boolean;
  uid?: string;
  email?: string;
  emailVerified?: boolean;
  role?: string;
  status?: string;
  hasAdminDoc?: boolean;
  isBootstrapOwner?: boolean;
  verifiedAt?: string;
  error?: string;
  message?: string;
}

export async function verifyAdminSessionWithServer(): Promise<ServerAdminVerificationResult> {
  const user = auth.currentUser;
  if (!user) {
    return {
      authorized: false,
      error: 'NOT_SIGNED_IN',
      message: 'Please sign in with Firebase Authentication before verifying Admin access.',
    };
  }
  const idToken = await user.getIdToken(true);
  const res = await fetch('/api/admin/verify-session', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
  });
  const payload = (await res.json()) as ServerAdminVerificationResult;
  return payload;
}

export async function adminUpdateOrganizerStatus(
  org: OrganizerProfile,
  approvalStatus: OrganizerProfile['approvalStatus']
): Promise<void> {
  const actorUid = assertVerifiedAuth('manage organizer status');
  const callerIsAdmin = await checkCallerIsAdmin(actorUid);
  if (!callerIsAdmin) {
    throw new Error('Permission denied: Only a verified Super Admin can approve, reject, activate, or suspend organizers.');
  }
  const now = new Date().toISOString();
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'organizers', org.id), {
      approvalStatus,
      kycVerified: approvalStatus === 'approved' ? true : org.kycVerified,
      updatedAt: now,
    });
    const auditId = makeId('aud');
    batch.set(doc(db, 'audit_logs', auditId), {
      id: auditId,
      actorUid,
      action: 'ORGANIZER_APPROVAL',
      targetCollection: 'organizers',
      targetId: org.id,
      severity: approvalStatus === 'suspended' || approvalStatus === 'rejected' ? 'warning' : 'info',
      details: `${org.organizationName} set to ${approvalStatus}`,
      createdAt: now,
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `organizers/${org.id}`);
  }
}

export async function fetchAdminDashboardData() {
  const failedCollections: string[] = [];
  const safeGetDocs = async (name: string) => {
    try {
      return await getDocs(collection(db, name));
    } catch (err) {
      console.warn(`Admin dashboard read failed for ${name}:`, err);
      failedCollections.push(name);
      return { docs: [] as never[] };
    }
  };

  try {
    const [
      usersSnap,
      organizersSnap,
      eventsSnap,
      bookingsSnap,
      paymentsSnap,
      refundsSnap,
      payoutsSnap,
      reviewsSnap,
      auditsSnap,
      ticketsSnap,
    ] = await Promise.all([
      safeGetDocs('users'),
      safeGetDocs('organizers'),
      safeGetDocs('events'),
      safeGetDocs('bookings'),
      safeGetDocs('payments'),
      safeGetDocs('refunds'),
      safeGetDocs('payouts'),
      safeGetDocs('reviews'),
      safeGetDocs('audit_logs'),
      safeGetDocs('tickets'),
    ]);

    return {
      users: usersSnap.docs.map((d) => d.data() as UserProfile),
      organizers: organizersSnap.docs.map((d) => d.data() as OrganizerProfile),
      events: eventsSnap.docs
        .map((d) => d.data() as EventItem)
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
      bookings: bookingsSnap.docs
        .map((d) => d.data() as BookingRecord)
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
      payments: paymentsSnap.docs
        .map((d) => d.data() as PaymentRecord)
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
      refunds: refundsSnap.docs.map((d) => d.data() as RefundRecord),
      payouts: payoutsSnap.docs.map((d) => d.data() as PayoutRecord),
      reviews: reviewsSnap.docs.map((d) => d.data() as ReviewRecord),
      auditLogs: auditsSnap.docs
        .map((d) => d.data() as AuditLogRecord)
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
      tickets: ticketsSnap.docs
        .map((d) => d.data() as TicketRecord)
        .sort((a, b) => (b.purchasedAt || '').localeCompare(a.purchasedAt || '')),
      failedCollections,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'admin_dashboard');
  }
}

export interface AccountDiagnostics {
  signedIn: boolean;
  uid: string | null;
  email: string | null;
  emailVerified: boolean;
  providers: string[];
  isBootstrapEmail: boolean;
  profileExists: boolean;
  profile: UserProfile | null;
  assignedRole: UserRole | 'none';
  accountStatus: UserProfile['status'] | 'missing';
  kycStatus: UserProfile['kycStatus'] | 'missing';
  isSuspended: boolean;
  hasAdminDoc: boolean;
  organizerExists: boolean;
  organizerApprovalStatus: OrganizerProfile['approvalStatus'] | 'none';
  effectiveIsAdmin: boolean;
  canCreateEvents: boolean;
  canManageInventory: boolean;
  blockers: string[];
  checkedAt: string;
}

export async function inspectCurrentAccountDiagnostics(): Promise<AccountDiagnostics> {
  const user = auth.currentUser;
  const checkedAt = new Date().toISOString();

  if (!user) {
    return {
      signedIn: false,
      uid: null,
      email: null,
      emailVerified: false,
      providers: [],
      isBootstrapEmail: false,
      profileExists: false,
      profile: null,
      assignedRole: 'none',
      accountStatus: 'missing',
      kycStatus: 'missing',
      isSuspended: false,
      hasAdminDoc: false,
      organizerExists: false,
      organizerApprovalStatus: 'none',
      effectiveIsAdmin: false,
      canCreateEvents: false,
      canManageInventory: false,
      blockers: ['Not signed in to Firebase Auth. Sign in with Google to initialize your UID and Firestore profile.'],
      checkedAt,
    };
  }

  const uid = user.uid;
  const isBootstrapEmail = isBootstrapAdminEmail(user.email);
  const emailVerified = user.emailVerified === true;
  const providers = user.providerData?.map((p) => p.providerId).filter(Boolean) || [];

  const readLiveOrCached = async (ref: ReturnType<typeof doc>) => {
    try {
      return await getDocFromServer(ref);
    } catch {
      return await getDoc(ref);
    }
  };

  let profile: UserProfile | null = null;
  let profileExists = false;
  let hasAdminDoc = false;
  let organizerExists = false;
  let organizerApprovalStatus: OrganizerProfile['approvalStatus'] | 'none' = 'none';
  const blockers: string[] = [];

  try {
    const userSnap = await readLiveOrCached(doc(db, 'users', uid));
    profileExists = userSnap.exists();
    if (profileExists) {
      profile = userSnap.data() as UserProfile;
    }
  } catch (err) {
    blockers.push(
      `Unable to read /users/${uid}: ${err instanceof Error ? err.message : 'Permission denied'}.`
    );
  }

  try {
    const adminSnap = await readLiveOrCached(doc(db, 'admins', uid));
    hasAdminDoc = adminSnap.exists();
  } catch {
    hasAdminDoc = false;
  }

  try {
    const orgSnap = await readLiveOrCached(doc(db, 'organizers', uid));
    organizerExists = orgSnap.exists();
    if (organizerExists) {
      organizerApprovalStatus = (orgSnap.data() as OrganizerProfile).approvalStatus;
    }
  } catch {
    organizerExists = false;
  }

  const assignedRole: UserRole | 'none' = profile?.role ?? 'none';
  const accountStatus: UserProfile['status'] | 'missing' = profile?.status ?? 'missing';
  const kycStatus: UserProfile['kycStatus'] | 'missing' = profile?.kycStatus ?? 'missing';
  const isSuspended = accountStatus === 'suspended' || organizerApprovalStatus === 'suspended';

  if (!emailVerified) {
    blockers.push('Firebase Auth email_verified is false. Firestore rules reject writes until email is verified.');
  }
  if (!profileExists) {
    blockers.push(`No Firestore user document exists at /users/${uid}.`);
  }
  if (accountStatus === 'suspended') {
    blockers.push(`User profile /users/${uid} is marked status: "suspended". Admin reactivation is required.`);
  } else if (accountStatus === 'pending_kyc') {
    blockers.push(`User profile /users/${uid} has status: "pending_kyc" awaiting Super Admin activation.`);
  }
  if (organizerApprovalStatus === 'suspended') {
    blockers.push(`Organizer profile /organizers/${uid} is marked approvalStatus: "suspended".`);
  } else if (organizerApprovalStatus === 'rejected') {
    blockers.push(`Organizer profile /organizers/${uid} is marked approvalStatus: "rejected".`);
  } else if (organizerApprovalStatus === 'pending') {
    blockers.push(`Organizer profile /organizers/${uid} is awaiting Super Admin approval (approvalStatus: "pending").`);
  }
  if (isBootstrapEmail && (!profileExists || assignedRole !== 'super_admin' || !hasAdminDoc || accountStatus !== 'active')) {
    blockers.push(
      'Bootstrap Super Admin record is incomplete or out of sync (/users role/status or /admins doc). Run Super Admin Initialization.'
    );
  }
  if (!isBootstrapEmail && assignedRole !== 'super_admin' && !hasAdminDoc) {
    if (assignedRole !== 'organizer') {
      blockers.push(
        `Signed-in account (${user.email || uid}) has role "${assignedRole}". Switch to Event Organizer in Profile and get Super Admin approval to create events.`
      );
    } else if (!organizerExists) {
      blockers.push(
        `No organizer record exists at /organizers/${uid}. Save your Organizer role in Profile to submit for Super Admin approval.`
      );
    }
  }

  const effectiveIsAdmin =
    emailVerified &&
    profileExists &&
    accountStatus === 'active' &&
    (hasAdminDoc || assignedRole === 'super_admin');

  const canCreateEvents =
    emailVerified &&
    (effectiveIsAdmin ||
      (profileExists &&
        accountStatus === 'active' &&
        (assignedRole === 'organizer' || assignedRole === 'super_admin') &&
        organizerExists &&
        organizerApprovalStatus === 'approved'));

  return {
    signedIn: true,
    uid,
    email: user.email,
    emailVerified,
    providers,
    isBootstrapEmail,
    profileExists,
    profile,
    assignedRole,
    accountStatus,
    kycStatus,
    isSuspended,
    hasAdminDoc,
    organizerExists,
    organizerApprovalStatus,
    effectiveIsAdmin,
    canCreateEvents,
    canManageInventory: canCreateEvents,
    blockers,
    checkedAt,
  };
}

export async function initializeBootstrapSuperAdmin(): Promise<{
  profile: UserProfile;
  diagnostics: AccountDiagnostics;
}> {
  const uid = assertVerifiedAuth('initialize Super Admin');
  const user = auth.currentUser!;
  if (!isBootstrapAdminEmail(user.email)) {
    throw new Error(
      `Super Admin bootstrap initialization is restricted strictly to the verified owner email (${BOOTSTRAP_ADMIN_EMAIL}). Current account is ${user.email || uid}.`
    );
  }

  const now = new Date().toISOString();
  const userRef = doc(db, 'users', uid);

  try {
    const existingSnap = await getDoc(userRef);
    const existing = existingSnap.exists() ? (existingSnap.data() as Partial<UserProfile>) : null;
    const orgSnap = await getDoc(doc(db, 'organizers', uid));

    const superProfile: UserProfile = {
      uid,
      fullName: (existing?.fullName || user.displayName || 'Super Admin').trim().slice(0, 120),
      email: (user.email || BOOTSTRAP_ADMIN_EMAIL).slice(0, 200),
      phone: typeof existing?.phone === 'string' ? existing.phone.slice(0, 32) : '',
      avatarUrl: (
        (typeof existing?.avatarUrl === 'string' ? existing.avatarUrl : '') ||
        user.photoURL ||
        ''
      ).slice(0, 500),
      country: existing?.country || 'US',
      city: typeof existing?.city === 'string' ? existing.city.slice(0, 80) : 'New York',
      language: existing?.language || 'en',
      currency: existing?.currency || 'USD',
      role: 'super_admin',
      status: 'active',
      kycStatus: 'verified',
      acceptedTerms: true,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    const batch = writeBatch(db);
    batch.set(userRef, superProfile);
    batch.set(doc(db, 'users_public', uid), {
      uid,
      displayName: superProfile.fullName,
      avatarUrl: superProfile.avatarUrl || '',
      country: superProfile.country,
      role: 'super_admin',
      verifiedBadge: true,
      updatedAt: now,
    });
    batch.set(doc(db, 'admins', uid), {
      uid,
      email: superProfile.email,
      grantedAt: now,
    });
    if (!orgSnap.exists()) {
      batch.set(doc(db, 'organizers', uid), {
        id: uid,
        userId: uid,
        organizationName: `${superProfile.fullName} Official`.slice(0, 140),
        country: superProfile.country,
        city: superProfile.city || '',
        approvalStatus: 'approved',
        subscriptionPlan: 'enterprise',
        eventLimit: 500,
        kycVerified: true,
        createdAt: now,
        updatedAt: now,
      });
    } else {
      batch.update(doc(db, 'organizers', uid), {
        approvalStatus: 'approved',
        subscriptionPlan: 'enterprise',
        eventLimit: 500,
        kycVerified: true,
        updatedAt: now,
      });
    }
    const auditId = makeId('aud');
    batch.set(doc(db, 'audit_logs', auditId), {
      id: auditId,
      actorUid: uid,
      action: 'SUPER_ADMIN_INITIALIZED',
      targetCollection: 'admins',
      targetId: uid,
      severity: 'info',
      details: `Verified bootstrap Super Admin initialized for ${superProfile.email}`,
      createdAt: now,
    });

    await batch.commit();
    await seedInitialMarketplaceCatalog(uid, { forceSync: true, throwIfNotAdmin: true });
    const diagnostics = await inspectCurrentAccountDiagnostics();
    return { profile: superProfile, diagnostics };
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('{')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `admins/${uid}`);
  }
}

export async function adminUpdateUserAccountControl(
  targetUser: UserProfile,
  changes: {
    status?: UserProfile['status'];
    role?: UserRole;
    kycStatus?: UserProfile['kycStatus'];
  }
): Promise<void> {
  const actorUid = assertVerifiedAuth('manage user account activation');
  const callerIsAdmin = await checkCallerIsAdmin(actorUid);
  if (!callerIsAdmin) {
    throw new Error('Permission denied: Only a verified Super Admin can activate, suspend, or assign roles.');
  }

  const nextStatus = changes.status ?? targetUser.status;
  const nextRole = changes.role ?? targetUser.role;
  const nextKyc = changes.kycStatus ?? targetUser.kycStatus;

  if (isBootstrapAdminEmail(targetUser.email) && (nextStatus !== 'active' || nextRole !== 'super_admin')) {
    throw new Error('Safety guard: The primary bootstrap Super Admin account cannot be demoted or suspended.');
  }

  const now = new Date().toISOString();
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', targetUser.uid), {
      status: nextStatus,
      role: nextRole,
      kycStatus: nextKyc,
      updatedAt: now,
    });
    batch.set(doc(db, 'users_public', targetUser.uid), {
      uid: targetUser.uid,
      displayName: (targetUser.fullName || 'User').slice(0, 120),
      avatarUrl: (targetUser.avatarUrl || '').slice(0, 500),
      country: targetUser.country || 'US',
      role: nextRole,
      verifiedBadge: nextKyc === 'verified' || nextRole === 'super_admin',
      updatedAt: now,
    });

    if (nextRole === 'super_admin' && nextStatus === 'active') {
      batch.set(doc(db, 'admins', targetUser.uid), {
        uid: targetUser.uid,
        email: targetUser.email,
        grantedAt: now,
      });
    } else if (targetUser.role === 'super_admin' || nextRole !== 'super_admin' || nextStatus !== 'active') {
      batch.delete(doc(db, 'admins', targetUser.uid));
    }

    const orgSnap = await getDoc(doc(db, 'organizers', targetUser.uid));
    if (orgSnap.exists()) {
      batch.update(doc(db, 'organizers', targetUser.uid), {
        approvalStatus: nextStatus === 'suspended' ? 'suspended' : nextStatus === 'active' ? 'approved' : 'pending',
        kycVerified: nextKyc === 'verified',
        updatedAt: now,
      });
    } else if (nextRole === 'organizer' && nextStatus === 'active') {
      batch.set(doc(db, 'organizers', targetUser.uid), {
        id: targetUser.uid,
        userId: targetUser.uid,
        organizationName: (targetUser.fullName || 'Event Organizer').trim().slice(0, 140),
        country: targetUser.country || 'US',
        city: targetUser.city || '',
        approvalStatus: 'approved',
        subscriptionPlan: 'starter',
        eventLimit: 25,
        kycVerified: nextKyc === 'verified',
        createdAt: now,
        updatedAt: now,
      });
    }

    const auditId = makeId('aud');
    batch.set(doc(db, 'audit_logs', auditId), {
      id: auditId,
      actorUid,
      action: 'ADMIN_ACCOUNT_CONTROL',
      targetCollection: 'users',
      targetId: targetUser.uid,
      severity: nextStatus === 'suspended' || nextRole === 'super_admin' ? 'warning' : 'info',
      details: `role=${nextRole}, status=${nextStatus}, kyc=${nextKyc}`,
      createdAt: now,
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${targetUser.uid}`);
  }
}

export interface AdminPermissionTestResult {
  name: string;
  passed: boolean;
  detail: string;
}

export async function runAdminPermissionsSelfTest(): Promise<AdminPermissionTestResult[]> {
  const results: AdminPermissionTestResult[] = [];
  const user = auth.currentUser;

  if (!user || user.emailVerified === false) {
    return [
      {
        name: '1. Firebase Auth & Verification',
        passed: false,
        detail: !user ? 'No signed-in user detected.' : 'Signed-in user email is not verified.',
      },
    ];
  }

  await user.getIdToken(true);
  results.push({
    name: '1. Firebase Auth & Verification',
    passed: true,
    detail: `UID ${user.uid} (${user.email || 'no-email'}) verified (fresh ID token)`,
  });

  const diag = await inspectCurrentAccountDiagnostics();
  results.push({
    name: '2. Super Admin Profile & /admins Registry',
    passed: diag.effectiveIsAdmin && diag.profileExists && diag.hasAdminDoc && !diag.isSuspended,
    detail: `role=${diag.assignedRole}, status=${diag.accountStatus}, adminDoc=${diag.hasAdminDoc ? 'present' : 'missing'}`,
  });

  const runReadCheck = async (label: string, fn: () => Promise<number>) => {
    try {
      const count = await fn();
      results.push({ name: label, passed: true, detail: `Read succeeded (${count} records)` });
    } catch (err) {
      results.push({
        name: label,
        passed: false,
        detail: err instanceof Error ? err.message : 'Permission denied',
      });
    }
  };

  await runReadCheck('3. Admin Users Directory Read', async () => (await getDocs(collection(db, 'users'))).size);
  await runReadCheck('4. Admin Organizers Directory Read', async () => (await getDocs(collection(db, 'organizers'))).size);
  await runReadCheck('5. Admin Audit Logs Read', async () => (await getDocs(collection(db, 'audit_logs'))).size);

  try {
    const seedRes = await seedInitialMarketplaceCatalog(user.uid, {
      forceSync: false,
      throwIfNotAdmin: true,
    });
    const sentinelSnap = await getDoc(doc(db, 'system_meta', 'catalog_seed_v1'));
    results.push({
      name: '5b. Catalog Sentinel & Seed Initialization',
      passed: sentinelSnap.exists() && sentinelSnap.data()?.initialized === true,
      detail: seedRes.alreadyInitialized
        ? 'Catalog already initialized (system_meta/catalog_seed_v1 verified, skipped redundant writes)'
        : `Seeded ${seedRes.createdEventsCount} events, ${seedRes.createdTiersCount} tiers, ${seedRes.createdRulesCount} rules`,
    });
  } catch (err) {
    results.push({
      name: '5b. Catalog Sentinel & Seed Initialization',
      passed: false,
      detail: err instanceof Error ? err.message : 'Catalog initialization denied',
    });
  }

  // Live workflow verification using real production functions + try/finally cleanup
  let createdEventId: string | null = null;
  try {
    createdEventId = await createEventWithTiers(
      {
        organizerId: user.uid,
        organizerName: diag.profile?.fullName || user.displayName || 'Super Admin',
        title: 'Admin Workflow Verification Event',
        shortDescription: 'End-to-end Firebase event creation and inventory verification',
        categoryGroup: 'OTHER',
        category: 'Conferences',
        description: 'Automated verification event created, updated, published, inventoried, and cleaned up cleanly.',
        posterUrl: '/src/assets/images/poster_tech_conference_1795959373362.jpg',
        galleryUrls: [],
        participatingTeams: [],
        highlights: ['Verified Event Workflow'],
        country: 'US',
        city: 'New York',
        venue: 'Verification Hall',
        eventDate: '2027-06-01',
        eventTime: '10:00',
        doorsOpenTime: '09:00',
        saleStartDate: '2026-12-01',
        saleEndDate: '2027-06-01',
        baseCurrency: 'USD',
        basePrice: 10,
        totalQuantity: 10,
        status: 'draft',
        featured: false,
        trending: false,
        refundPolicy: 'flexible',
        minimumAge: 0,
        contactEmail: user.email || BOOTSTRAP_ADMIN_EMAIL,
        taxRatePct: 0,
      },
      [{ name: 'General Admission', price: 10, quantity: 10, perks: 'Diagnostic pass' }]
    );
    results.push({
      name: '6. Create Event + Initial Tier & Rules',
      passed: true,
      detail: `Created ${createdEventId} cleanly`,
    });

    await updateEventDetails(createdEventId, {
      title: 'Admin Workflow Verification Event (Edited)',
      venue: 'Verification Arena Main Hall',
      organizerName: `${diag.profile?.fullName || 'Super Admin'} Official`.slice(0, 140),
    });
    await updateEventStatus(createdEventId, 'published');
    results.push({
      name: '7. Save Event Details & Publish Event',
      passed: true,
      detail: `Updated details and published ${createdEventId}`,
    });

    const addedTier = await createTicketTypeInventory({
      eventId: createdEventId,
      name: 'VIP',
      price: 50,
      currency: 'USD',
      quantity: 25,
      perks: 'VIP verification pass',
    });
    await updateTicketTypeInventory(addedTier.id, {
      name: 'VIP',
      price: 60,
      quantity: 30,
      perks: 'Updated VIP verification pass',
    });
    await deleteTicketTypeInventory(addedTier.id, createdEventId);
    results.push({
      name: '8. Add, Edit & Delete Ticket Inventory',
      passed: true,
      detail: `Verified inventory transaction lifecycle on ${createdEventId}`,
    });
  } catch (err) {
    results.push({
      name: '6-8. Event / Publish / Inventory Workflow Test',
      passed: false,
      detail: formatPermissionError(err, 'Write permission denied'),
    });
  } finally {
    if (createdEventId) {
      try {
        const [tiersSnap, rulesSnap] = await Promise.all([
          getDocs(query(collection(db, 'ticket_types'), where('eventId', '==', createdEventId))),
          getDocs(query(collection(db, 'event_rules'), where('eventId', '==', createdEventId))),
        ]);
        const cleanupBatch = writeBatch(db);
        rulesSnap.docs.forEach((d) => cleanupBatch.delete(d.ref));
        tiersSnap.docs.forEach((d) => cleanupBatch.delete(d.ref));
        cleanupBatch.delete(doc(db, 'events', createdEventId));
        await cleanupBatch.commit();
        results.push({
          name: '9. Admin Delete Cleanup & Audit Log',
          passed: true,
          detail: 'Cleaned up temporary test event, tiers, and rules cleanly',
        });
      } catch (cleanupErr) {
        results.push({
          name: '9. Admin Delete Cleanup & Audit Log',
          passed: false,
          detail: formatPermissionError(cleanupErr, 'Failed cleaning up temporary test event'),
        });
      }
    }
  }

  // 10. Faithful Legacy Schema + 11-Field Edit Modal Test (does NOT touch evt_46762d8fd9f349)
  const legacyCloneId = makeId('evt');
  const legacyCloneRef = doc(db, 'events', legacyCloneId);
  const legacyCloneDoc = {
    id: legacyCloneId,
    organizerId: user.uid,
    organizerName: "Mubshar sound' Technical",
    title: 'fsd',
    shortDescription: '',
    categoryGroup: 'SPORTS',
    category: 'Cricket',
    description:
      "Get ready for an exciting cricket tournament featuring talented teams, thrilling matches, and unforgettable moments! Join us for an action-packed competition where teams compete for victory, glory, and the championship title.\n\nEnjoy exciting cricket action, outstanding performances, sportsmanship, and a fantastic atmosphere. Register your team, book your tickets, and be part of this amazing cricket event!\n\n**Highlights:**\n- Competitive cricket matches\n- Multiple participating teams\n- Exciting championship final\n- Trophies and prizes for winners\n- Family-friendly sports atmosphere\n\nDon't miss the action. Be there and support your favorite team!",
    posterUrl: '/src/assets/images/poster_cricket_clash_1795959371627.jpg',
    galleryUrls: [
      '/src/assets/images/poster_cricket_clash_1795959371627.jpg',
      '/src/assets/images/hero_stadium_night_1795959371862.jpg',
    ],
    participatingTeams: [],
    highlights: [],
    country: 'US',
    city: 'New York',
    venue: 'hall',
    eventDate: '2027-02-15',
    eventTime: '19:00',
    doorsOpenTime: '17:30',
    saleStartDate: '2026-11-29',
    saleEndDate: '2027-02-15',
    baseCurrency: 'USD',
    basePrice: 0,
    totalQuantity: 600,
    soldQuantity: 0,
    status: 'published',
    featured: false,
    trending: true,
    refundPolicy: 'flexible',
    minimumAge: 0,
    ageRestrictionNote: '',
    contactEmail: 'www.mabsharsound@gmail.com',
    contactPhone: '',
    contactWebsite: '',
    taxRatePct: 8.25,
    licenseCode: 'US-ORG-859',
    ratingAvg: 5,
    reviewCount: 0,
    createdAt: '2026-12-06T16:06:16.631Z',
    updatedAt: '2026-12-06T16:06:16.631Z',
  };

  let legacyCloneCreated = false;
  try {
    await setDoc(legacyCloneRef, legacyCloneDoc);
    legacyCloneCreated = true;

    await updateEventDetails(legacyCloneId, {
      title: 'Faisalabad International Cricket Tournament 2027',
      city: 'Faisalabad',
      country: 'PK',
      venue: 'Faisalabad Cricket Ground',
      eventDate: '2027-02-15',
      categoryGroup: 'SPORTS',
      category: 'Cricket',
      eventFormat: 'tournament',
      organizerName: 'Mubashar Sound & Electronics',
      status: 'published',
    });

    const updatedSnap = await getDocFromServer(legacyCloneRef);
    const updatedData = updatedSnap.data() as Partial<EventItem> | undefined;
    const verified =
      updatedSnap.exists() &&
      updatedData?.title === 'Faisalabad International Cricket Tournament 2027' &&
      updatedData?.city === 'Faisalabad' &&
      updatedData?.country === 'PK' &&
      updatedData?.venue === 'Faisalabad Cricket Ground' &&
      updatedData?.eventFormat === 'tournament' &&
      updatedData?.organizerName === 'Mubashar Sound & Electronics' &&
      updatedData?.status === 'published';

    results.push({
      name: '10. Faithful Legacy Schema + 11-Field Edit Modal Update',
      passed: Boolean(verified),
      detail: verified
        ? `Created exact legacy clone ${legacyCloneId} and verified 11-field Edit modal update on server`
        : `Update did not persist expected fields on ${legacyCloneId}`,
    });
  } catch (err) {
    const baseDetail = formatPermissionError(err, 'Faithful legacy schema test failed');
    let isolationNote = '';
    if (legacyCloneCreated) {
      const probes: [string, Record<string, unknown>][] = [
        ['title-only', { title: 'Faisalabad International Cricket Tournament 2027', updatedAt: new Date().toISOString() }],
        ['eventFormat-only', { eventFormat: 'tournament', updatedAt: new Date().toISOString() }],
        ['organizerName-only', { organizerName: 'Mubashar Sound & Electronics', updatedAt: new Date().toISOString() }],
      ];
      const probeResults: string[] = [];
      for (const [label, payload] of probes) {
        try {
          await updateDoc(legacyCloneRef, payload);
          probeResults.push(`${label}=OK`);
        } catch (probeErr) {
          probeResults.push(`${label}=FAIL(${formatPermissionError(probeErr, 'err')})`);
        }
      }
      isolationNote = ` | Field probes: ${probeResults.join('; ')}`;
    }
    results.push({
      name: '10. Faithful Legacy Schema + 11-Field Edit Modal Update',
      passed: false,
      detail: `${legacyCloneCreated ? 'Created clone OK, 11-field update failed' : 'Create legacy clone failed'}: ${baseDetail}${isolationNote}`,
    });
  } finally {
    if (legacyCloneCreated) {
      try {
        await deleteDoc(legacyCloneRef);
      } catch (cleanupErr) {
        console.warn(`Cleanup warning for ${legacyCloneId}:`, cleanupErr);
      }
    }
  }

  // 10b. Single-Optional-Removal & Smallest-Set Threshold Proof from tri_age+phone+rating (temporary docs only, never touches evt_46762d8fd9f349)
  const cloneFreshEventFields = (src: Record<string, unknown>): Record<string, unknown> =>
    JSON.parse(JSON.stringify(src)) as Record<string, unknown>;

  const omitKeys = (src: Record<string, unknown>, keys: string[]): Record<string, unknown> => {
    const copy = cloneFreshEventFields(src);
    keys.forEach((k) => delete copy[k]);
    return copy;
  };

  const legacyNoExtraBase: Record<string, unknown> = {
    ...omitKeys(legacyCloneDoc, [
      'ageRestrictionNote',
      'contactPhone',
      'contactWebsite',
      'licenseCode',
      'ratingAvg',
      'reviewCount',
    ]),
    taxRatePct: 0,
  };

  const triAgePhoneRating: Record<string, unknown> = {
    ...cloneFreshEventFields(legacyNoExtraBase),
    ageRestrictionNote: '',
    contactPhone: '',
    ratingAvg: 5,
  };

  const quadAgePhoneWebRating: Record<string, unknown> = {
    ...cloneFreshEventFields(legacyNoExtraBase),
    ageRestrictionNote: '',
    contactPhone: '',
    contactWebsite: '',
    ratingAvg: 5,
  };

  const legacy10OptionalFields = [
    'shortDescription',
    'posterUrl',
    'galleryUrls',
    'participatingTeams',
    'highlights',
    'doorsOpenTime',
    'featured',
    'trending',
    'minimumAge',
    'contactEmail',
  ] as const;

  const controlledProbes: { label: string; docFields: Record<string, unknown> }[] = [
    // Exact failing baseline
    { label: '00_fail_tri_age+phone+rating', docFields: cloneFreshEventFields(triAgePhoneRating) },

    // Remove each of the 10 legacy optional baseline fields individually (one at a time)
    ...legacy10OptionalFields.map((field) => ({
      label: `tri_drop_${field}`,
      docFields: omitKeys(triAgePhoneRating, [field]),
    })),

    // Combinations of removed fields on tri_age+phone+rating
    { label: 'tri_drop_featured+trending', docFields: omitKeys(triAgePhoneRating, ['featured', 'trending']) },
    { label: 'tri_drop_doors+featured', docFields: omitKeys(triAgePhoneRating, ['doorsOpenTime', 'featured']) },
    { label: 'tri_drop_poster+shortDesc', docFields: omitKeys(triAgePhoneRating, ['posterUrl', 'shortDescription']) },

    // Threshold check on heavier 4-field quad (+22 ops) to verify smallest multi-field removal set
    { label: 'quad_baseline_age+phone+web+rating', docFields: cloneFreshEventFields(quadAgePhoneWebRating) },
    { label: 'quad_drop_featured', docFields: omitKeys(quadAgePhoneWebRating, ['featured']) },
    { label: 'quad_drop_featured+trending', docFields: omitKeys(quadAgePhoneWebRating, ['featured', 'trending']) },
    { label: 'quad_drop_doors+featured', docFields: omitKeys(quadAgePhoneWebRating, ['doorsOpenTime', 'featured']) },
    { label: 'quad_drop_galleryUrls', docFields: omitKeys(quadAgePhoneWebRating, ['galleryUrls']) },
    { label: 'quad_drop_highlights', docFields: omitKeys(quadAgePhoneWebRating, ['highlights']) },

    // Data-type & value checks on tri_age+phone+rating (double vs int, non-empty vs empty strings)
    { label: 'tri_doubleRating_4_5', docFields: { ...cloneFreshEventFields(triAgePhoneRating), ratingAvg: 4.5 } },
    {
      label: 'tri_nonEmptyAgePhone',
      docFields: {
        ...cloneFreshEventFields(triAgePhoneRating),
        ageRestrictionNote: '18+ ID required',
        contactPhone: '+923001234567',
      },
    },
  ];

  const describeFieldTypes = (obj: Record<string, unknown>) =>
    Object.fromEntries(
      Object.entries(obj).map(([k, v]) => {
        if (v === null) return [k, 'null'];
        if (Array.isArray(v)) return [k, `array(${v.length})`];
        if (typeof v === 'number') return [k, Number.isInteger(v) ? `int(${v})` : `double(${v})`];
        if (typeof v === 'string') return [k, `string(len=${v.length})`];
        return [k, `${typeof v}(${String(v)})`];
      })
    );

  const runProbeBatch = async (
    batch: { label: string; docFields: Record<string, unknown> }[]
  ): Promise<string[]> =>
    Promise.all(
      batch.map(async (tc) => {
        const probeId = makeId('evt');
        const probeRef = doc(db, 'events', probeId);
        const resourceData = { ...cloneFreshEventFields(tc.docFields), id: probeId };
        const keyCount = Object.keys(resourceData).length;
        const updatePayload = {
          title: 'Faisalabad International Cricket Tournament 2027',
          updatedAt: new Date().toISOString(),
        };
        const requestResourceData = { ...resourceData, ...updatePayload };
        const typesSummary = describeFieldTypes(requestResourceData);
        let created = false;
        try {
          await setDoc(probeRef, resourceData);
          created = true;
          await updateDoc(probeRef, updatePayload);
          const line = `${tc.label}[k=${keyCount}]=PASS`;
          console.info(`[10b Removal] ${line}`, {
            probeId,
            resourceData,
            updatePayload,
            requestResourceData,
            typesSummary,
          });
          return line;
        } catch (probeErr) {
          const errCode =
            typeof probeErr === 'object' && probeErr !== null && 'code' in probeErr
              ? String((probeErr as { code?: unknown }).code)
              : 'err';
          const errMsg = probeErr instanceof Error ? probeErr.message : String(probeErr);
          const line = `${tc.label}[k=${keyCount}]=${created ? 'UPD_FAIL' : 'CRT_FAIL'}(${errCode})`;
          console.warn(`[10b Removal] ${line}: ${errMsg}`, {
            probeId,
            resourceData,
            updatePayload,
            requestResourceData,
            typesSummary,
          });
          return line;
        } finally {
          if (created) {
            try {
              await deleteDoc(probeRef);
            } catch {
              // ignore cleanup warning
            }
          }
        }
      })
    );

  const bisectionOutcomes: string[] = [];
  for (let idx = 0; idx < controlledProbes.length; idx += 10) {
    const chunk = controlledProbes.slice(idx, idx + 10);
    const chunkRes = await runProbeBatch(chunk);
    bisectionOutcomes.push(...chunkRes);
  }

  const allBisectionPassed = bisectionOutcomes.every((o) => o.endsWith('=PASS'));
  results.push({
    name: '10b. Legacy Update Isolation Bisection',
    passed: allBisectionPassed,
    detail: bisectionOutcomes.join('\n'),
  });

  try {
    await logSecurityAudit(
      'ADMIN_PERMISSION_SELF_TEST',
      'admins',
      user.uid,
      'info',
      `Completed ${results.filter((r) => r.passed).length}/${results.length} Super Admin permission checks.`
    );
  } catch {
    // Non-fatal audit write
  }

  return results;
}
