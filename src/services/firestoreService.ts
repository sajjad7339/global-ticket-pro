import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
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
import { auth, BOOTSTRAP_ADMIN_EMAIL, db, handleFirestoreError, OperationType } from '../lib/firebase';
import type {
  AuditLogRecord,
  BookingRecord,
  CommissionConfig,
  CountryConfig,
  CouponRecord,
  CurrencyConfig,
  EventItem,
  EventRule,
  EventRuleCategory,
  NotificationRecord,
  OrganizerProfile,
  PaymentProviderId,
  PaymentRecord,
  PayoutRecord,
  PlayerRegistration,
  RefundRecord,
  ReviewRecord,
  SellerProfile,
  TicketRecord,
  TicketType,
  UserProfile,
  UserRole,
  WalletRecord,
} from '../types/models';

export function makeId(prefix: string): string {
  const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 14);
  return `${prefix}_${rand}`;
}

export async function ensureUserProfile(firebaseUser: {
  uid: string;
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
}): Promise<UserProfile> {
  const userRef = doc(db, 'users', firebaseUser.uid);
  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }

    const now = new Date().toISOString();
    const isBootstrapAdmin = firebaseUser.email === BOOTSTRAP_ADMIN_EMAIL;
    const role: UserRole = isBootstrapAdmin ? 'super_admin' : 'customer';

    const profile: UserProfile = {
      uid: firebaseUser.uid,
      fullName: (firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Global Traveler').slice(0, 120),
      email: firebaseUser.email || 'user@globalticketpro.com',
      phone: '',
      avatarUrl: firebaseUser.photoURL || '',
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
    }
    await batch.commit();
    return profile;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${firebaseUser.uid}`);
  }
}

export async function seedInitialMarketplaceCatalog(adminUid: string): Promise<void> {
  const now = new Date().toISOString();
  try {
    const [existingComm, existingEvts, existingRules] = await Promise.all([
      getDoc(doc(db, 'commissions', 'default')),
      getDocs(query(collection(db, 'events'), where('status', '==', 'published'))),
      getDocs(query(collection(db, 'event_rules'), where('eventId', '>=', ''))),
    ]);

    if (existingComm.exists() && !existingEvts.empty && !existingRules.empty) {
      return;
    }

    const batch = writeBatch(db);

    if (!existingComm.exists() || existingEvts.empty) {
      batch.set(doc(db, 'commissions', 'default'), {
        ...DEFAULT_COMMISSION_CONFIG,
        updatedAt: now,
      });

      for (const c of DEFAULT_COUNTRIES) {
        batch.set(doc(db, 'countries', c.id), c);
      }
      for (const cur of DEFAULT_CURRENCIES) {
        batch.set(doc(db, 'currencies', cur.id), cur);
      }
      for (const cat of EVENT_CATEGORIES) {
        batch.set(doc(db, 'event_categories', cat.id), { ...cat, active: true });
      }
      batch.set(doc(db, 'organizers', 'seed_org_global'), {
        id: 'seed_org_global',
        userId: adminUid,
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
      batch.set(doc(db, 'wallets', 'wallet_seed_org_global'), {
        id: 'wallet_seed_org_global',
        userId: adminUid,
        ownerType: 'organizer',
        currency: 'USD',
        totalEarnings: 0,
        availableBalance: 0,
        pendingBalance: 0,
        withdrawnAmount: 0,
        updatedAt: now,
      });

      for (const evt of SEED_EVENTS) {
        batch.set(doc(db, 'events', evt.id), evt);
      }
      for (const tt of SEED_TICKET_TYPES) {
        batch.set(doc(db, 'ticket_types', tt.id), tt);
      }

      batch.set(doc(db, 'coupons', 'cpn_welcome100'), {
        id: 'cpn_welcome100',
        eventId: 'evt_dubai_cricket_2026',
        organizerId: adminUid,
        code: 'GLOBAL100',
        discountPct: 100,
        maxUses: 500,
        usedCount: 0,
        active: true,
        expiresAt: '2027-12-31',
        createdAt: now,
      });
    } else {
      // Upgrade existing seeded events with full description metadata
      for (const evt of SEED_EVENTS) {
        batch.set(doc(db, 'events', evt.id), evt, { merge: true });
      }
    }

    if (existingRules.empty) {
      for (const rule of SEED_EVENT_RULES) {
        batch.set(doc(db, 'event_rules', rule.id), rule);
      }
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'seed_catalog');
  }
}

export function subscribePublicCatalog(callbacks: {
  onEvents: (events: EventItem[]) => void;
  onTicketTypes: (types: TicketType[]) => void;
  onEventRules: (rules: EventRule[]) => void;
  onCountries: (countries: CountryConfig[]) => void;
  onCurrencies: (currencies: CurrencyConfig[]) => void;
  onCommissionConfig: (config: CommissionConfig) => void;
}): Unsubscribe[] {
  const unsubs: Unsubscribe[] = [];

  unsubs.push(
    onSnapshot(
      query(collection(db, 'events'), where('status', 'in', ['published', 'paused', 'completed', 'cancelled'])),
      (snap) => {
        if (!snap.empty) {
          callbacks.onEvents(snap.docs.map((d) => d.data() as EventItem));
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'events')
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'ticket_types'), where('quantity', '>=', 0)),
      (snap) => {
        if (!snap.empty) {
          callbacks.onTicketTypes(snap.docs.map((d) => d.data() as TicketType));
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'ticket_types')
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'event_rules'), where('eventId', '>=', '')),
      (snap) => {
        if (!snap.empty) {
          const sorted = snap.docs
            .map((d) => d.data() as EventRule)
            .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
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
  try {
    await updateDoc(doc(db, 'users', uid), {
      ...updates,
      updatedAt: now,
    });
    if (updates.fullName || updates.country) {
      await updateDoc(doc(db, 'users_public', uid), {
        ...(updates.fullName ? { displayName: updates.fullName.slice(0, 120) } : {}),
        ...(updates.country ? { country: updates.country } : {}),
        updatedAt: now,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function createEventWithTiers(
  eventInput: Omit<EventItem, 'id' | 'soldQuantity' | 'createdAt' | 'updatedAt'>,
  tiers: { name: TicketType['name']; price: number; quantity: number; perks: string }[],
  ruleOptions?: {
    transferAllowed?: boolean;
    prohibitedItems?: string[];
  }
): Promise<string> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Authentication required');
  const now = new Date().toISOString();
  const eventId = makeId('evt');

  try {
    const batch = writeBatch(db);
    const totalQuantity = tiers.reduce((acc, t) => acc + t.quantity, 0) || eventInput.totalQuantity;
    const minPrice = tiers.length > 0 ? Math.min(...tiers.map((t) => t.price)) : eventInput.basePrice;

    const eventDoc: EventItem = {
      ...eventInput,
      id: eventId,
      organizerId: uid,
      basePrice: minPrice,
      totalQuantity,
      soldQuantity: 0,
      createdAt: now,
      updatedAt: now,
    };
    batch.set(doc(db, 'events', eventId), eventDoc);

    for (const tier of tiers) {
      const ttId = makeId('tt');
      const ttDoc: TicketType = {
        id: ttId,
        eventId,
        organizerId: uid,
        name: tier.name,
        price: tier.price,
        currency: eventInput.baseCurrency,
        quantity: tier.quantity,
        sold: 0,
        perks: tier.perks.slice(0, 300),
        createdAt: now,
        updatedAt: now,
      };
      batch.set(doc(db, 'ticket_types', ttId), ttDoc);
    }

    // Automatically attach 5-category per-event rules & policies
    const defaultRules = buildDefaultRulesForEvent(eventId, uid, eventInput.refundPolicy, {
      minimumAge: eventInput.minimumAge ?? 0,
      transferAllowed: ruleOptions?.transferAllowed ?? true,
      prohibitedItems: ruleOptions?.prohibitedItems,
      idPrefix: makeId('rl'),
      nowIso: now,
    });
    for (const rule of defaultRules) {
      batch.set(doc(db, 'event_rules', rule.id), rule);
    }

    const walletId = `wallet_${uid}`;
    const existingWallet = await getDoc(doc(db, 'wallets', walletId));
    if (!existingWallet.exists()) {
      batch.set(doc(db, 'wallets', walletId), {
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

    await batch.commit();
    return eventId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `events/${eventId}`);
  }
}

export async function updateEventStatus(
  eventId: string,
  status: EventItem['status']
): Promise<void> {
  try {
    await updateDoc(doc(db, 'events', eventId), {
      status,
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `events/${eventId}`);
  }
}

export async function updateEventDetails(
  eventId: string,
  updates: Partial<
    Pick<
      EventItem,
      | 'title'
      | 'shortDescription'
      | 'categoryGroup'
      | 'category'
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
      | 'status'
    >
  >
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
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Authentication required');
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
    await deleteDoc(doc(db, 'event_rules', ruleId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `event_rules/${ruleId}`);
  }
}

export async function applyDefaultRulesTemplate(
  event: EventItem,
  options?: { minimumAge?: number; transferAllowed?: boolean; prohibitedItems?: string[] }
): Promise<EventRule[]> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Authentication required');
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
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Authentication required');
  if (!params.acceptedEventRules) {
    throw new Error('Event rules and policies must be accepted before purchasing tickets.');
  }

  const now = new Date().toISOString();
  const bookingId = makeId('bk');
  const paymentId = makeId('pay');
  const tickets: TicketRecord[] = [];
  const cleanRulesSummary = (params.rulesSummary || '').slice(0, 2000);

  try {
    // Re-read latest inventory before batch write
    const [latestEvtSnap, latestTtSnap] = await Promise.all([
      getDoc(doc(db, 'events', params.event.id)),
      getDoc(doc(db, 'ticket_types', params.ticketType.id)),
    ]);

    if (!latestEvtSnap.exists() || !latestTtSnap.exists()) {
      throw new Error('Event or ticket tier is no longer available.');
    }

    const latestEvt = latestEvtSnap.data() as EventItem;
    const latestTt = latestTtSnap.data() as TicketType;

    if (latestEvt.status !== 'published') {
      throw new Error(`Ticket sales are currently ${latestEvt.status}.`);
    }
    if (latestTt.sold + params.quantity > latestTt.quantity) {
      throw new Error('Insufficient ticket inventory remaining for this tier.');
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
        organizerId: params.event.organizerId,
        ticketTypeId: params.ticketType.id,
        ticketTypeName: params.ticketType.name,
        userId: uid,
        customerName: params.customer.fullName,
        eventTitle: params.event.title,
        eventDate: params.event.eventDate,
        venue: `${params.event.venue}, ${params.event.city}`,
        price: params.financials.totalAmount / params.quantity,
        currency: params.event.baseCurrency,
        paymentStatus: params.financials.totalAmount === 0 ? 'free' : 'paid',
        entryStatus: 'valid',
        sellerId: params.sellerId || '',
        acceptedEventRules: true,
        acceptedRulesAt: now,
        rulesSummary: cleanRulesSummary,
        purchasedAt: now,
        updatedAt: now,
      });
    }

    const batch = writeBatch(db);

    const bookingDoc: BookingRecord = {
      id: bookingId,
      userId: uid,
      eventId: params.event.id,
      organizerId: params.event.organizerId,
      ticketTypeId: params.ticketType.id,
      quantity: params.quantity,
      unitPrice: params.ticketType.price,
      discountAmount: params.financials.discountAmount,
      taxAmount: params.financials.taxAmount,
      platformFee: params.financials.platformFee,
      sellerCommission: params.financials.sellerCommission,
      organizerNet: params.financials.organizerNet,
      totalAmount: params.financials.totalAmount,
      currency: params.event.baseCurrency,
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
    batch.set(doc(db, 'bookings', bookingId), bookingDoc);

    const paymentDoc: PaymentRecord = {
      id: paymentId,
      bookingId,
      userId: uid,
      organizerId: params.event.organizerId,
      provider: params.paymentProvider,
      providerRef: params.paymentSessionId || (params.financials.totalAmount === 0 ? 'FREE_PASS' : ''),
      amount: params.financials.totalAmount,
      currency: params.event.baseCurrency,
      status: 'succeeded',
      verifiedByServer: true,
      createdAt: now,
    };
    batch.set(doc(db, 'payments', paymentId), paymentDoc);

    for (const tkt of tickets) {
      batch.set(doc(db, 'tickets', tkt.id), tkt);
    }

    batch.update(doc(db, 'ticket_types', params.ticketType.id), {
      sold: latestTt.sold + params.quantity,
      updatedAt: now,
    });
    batch.update(doc(db, 'events', params.event.id), {
      soldQuantity: latestEvt.soldQuantity + params.quantity,
      updatedAt: now,
    });

    if (params.coupon) {
      batch.update(doc(db, 'coupons', params.coupon.id), {
        usedCount: params.coupon.usedCount + 1,
      });
    }

    if (params.financials.platformFee > 0) {
      const commId = makeId('comm');
      batch.set(doc(db, 'commissions', commId), {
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

    // Credit Organizer Wallet when caller is owner or admin (otherwise reconciled on organizer load)
    const isCallerAdmin = auth.currentUser?.email === BOOTSTRAP_ADMIN_EMAIL;
    if (params.financials.organizerNet > 0 && (uid === params.event.organizerId || isCallerAdmin)) {
      const orgWalletId =
        params.event.organizerId === 'seed_org_global'
          ? 'wallet_seed_org_global'
          : `wallet_${params.event.organizerId}`;
      try {
        const orgWalletSnap = await getDoc(doc(db, 'wallets', orgWalletId));
        if (orgWalletSnap.exists()) {
          const w = orgWalletSnap.data() as WalletRecord;
          batch.update(doc(db, 'wallets', orgWalletId), {
            totalEarnings: Math.round((w.totalEarnings + params.financials.organizerNet) * 100) / 100,
            availableBalance: Math.round((w.availableBalance + params.financials.organizerNet) * 100) / 100,
            updatedAt: now,
          });
        }
      } catch {
        // Reconciled automatically when organizer opens Studio Wallet
      }
    }

    // Credit Active Ticket Seller stats (public active seller update allowed by rules) & wallet if owner
    if (params.sellerId && params.sellerId.trim()) {
      const sellerCodeClean = params.sellerId.trim().toUpperCase();
      const sellerSnap = await getDocs(
        query(collection(db, 'sellers'), where('sellerCode', '==', sellerCodeClean), where('status', '==', 'active'))
      );
      if (!sellerSnap.empty) {
        const sellerDoc = sellerSnap.docs[0].data() as SellerProfile;
        const earned = params.financials.sellerCommission;
        batch.update(doc(db, 'sellers', sellerDoc.id), {
          totalSalesCount: (sellerDoc.totalSalesCount ?? 0) + params.quantity,
          totalCommissionUsd: Math.round(((sellerDoc.totalCommissionUsd ?? 0) + earned) * 100) / 100,
          updatedAt: now,
        });
        if (earned > 0 && (uid === sellerDoc.userId || isCallerAdmin)) {
          try {
            const sellerWalletSnap = await getDoc(doc(db, 'wallets', `wallet_seller_${sellerDoc.userId}`));
            if (sellerWalletSnap.exists()) {
              const sw = sellerWalletSnap.data() as WalletRecord;
              batch.update(doc(db, 'wallets', sw.id), {
                totalEarnings: Math.round((sw.totalEarnings + earned) * 100) / 100,
                availableBalance: Math.round((sw.availableBalance + earned) * 100) / 100,
                updatedAt: now,
              });
            }
          } catch {
            // Reconciled automatically when seller opens Seller Desk
          }
        }
      }
    }

    const notifDoc: NotificationRecord = {
      id: makeId('ntf'),
      userId: uid,
      type: 'ticket_purchase',
      title: `Confirmed: ${params.event.title}`,
      body: `${params.quantity}x ${params.ticketType.name} ticket(s) issued via ${params.paymentProvider.toUpperCase()}. Download your PDF pass or show QR at the gate.`,
      channel: 'email',
      read: false,
      createdAt: now,
    };
    batch.set(doc(db, 'notifications', notifDoc.id), notifDoc);

    await batch.commit();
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
  status: 'admitted' | 'already_used' | 'invalid_signature' | 'wrong_event' | 'unpaid' | 'not_found';
  ticket?: TicketRecord;
  message: string;
}> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Staff authentication required');

  const trimmed = qrPayload.trim();

  // Support direct Ticket Number lookup (GTP-...) if staff enters ticket number manually
  if (/^GTP-[A-Z0-9\-]+$/i.test(trimmed)) {
    try {
      const q = query(collection(db, 'tickets'), where('ticketNumber', '==', trimmed.toUpperCase()));
      const snap = await getDocs(q);
      if (snap.empty) {
        return { ok: false, status: 'not_found', message: `Ticket number ${trimmed} not found.` };
      }
      const ticket = snap.docs[0].data() as TicketRecord;
      if (expectedEventId && ticket.eventId !== expectedEventId) {
        return { ok: false, status: 'wrong_event', ticket, message: 'Ticket belongs to a different event.' };
      }
      if (ticket.entryStatus === 'used') {
        return { ok: false, status: 'already_used', ticket, message: `Duplicate entry blocked. Already scanned at ${ticket.scannedAt || 'gate'}.` };
      }
      if (ticket.entryStatus === 'cancelled') {
        return { ok: false, status: 'unpaid', ticket, message: 'Ticket was cancelled or refunded.' };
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
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Authentication required');
  const now = new Date().toISOString();
  const refundId = makeId('ref');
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
      reason: reason.slice(0, 500),
      status: 'requested',
      createdAt: now,
      updatedAt: now,
    };
    batch.set(doc(db, 'refunds', refundId), refundDoc);
    batch.update(doc(db, 'bookings', booking.id), {
      status: 'refund_requested',
      updatedAt: now,
    });
    batch.set(doc(db, 'notifications', makeId('ntf')), {
      id: makeId('ntf'),
      userId: uid,
      type: 'refund',
      title: 'Refund Request Submitted',
      body: `Refund request for booking ${booking.id} is under review.`,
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
  entryFeePaid: boolean;
  ticketId?: string;
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Authentication required');
  const now = new Date().toISOString();
  const playerId = makeId('plr');
  try {
    const playerDoc: PlayerRegistration = {
      id: playerId,
      userId: uid,
      eventId: input.eventId,
      gamerOrPlayerTag: input.gamerOrPlayerTag.slice(0, 64),
      teamName: (input.teamName || '').slice(0, 80),
      division: (input.division || 'Open Qualifier').slice(0, 60),
      country: input.country,
      entryFeePaid: input.entryFeePaid,
      ticketId: input.ticketId || '',
      status: input.entryFeePaid ? 'confirmed' : 'pending',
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
  const organizerId = auth.currentUser?.uid;
  if (!organizerId) throw new Error('Authentication required');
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
  const organizerId = auth.currentUser?.uid;
  if (!organizerId) throw new Error('Authentication required');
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
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Authentication required');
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
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Authentication required');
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
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Authentication required');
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
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Authentication required');
  const now = new Date().toISOString();
  const id = makeId('ntf');
  try {
    await setDoc(doc(db, 'notifications', id), {
      id,
      userId: uid,
      type: 'ticket_purchase',
      title: `Ticket Copy Sent: ${ticket.ticketNumber}`,
      body: `PDF & QR pass copy for ${ticket.eventTitle} (${ticket.ticketTypeName}) dispatched to ${recipientEmail}.`,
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
    const results: PlayerRegistration[] = [];
    for (let i = 0; i < eventIds.length; i += 10) {
      const chunk = eventIds.slice(i, i + 10);
      const snap = await getDocs(
        query(
          collection(db, 'players'),
          where('eventId', 'in', chunk),
          where('status', 'in', ['confirmed', 'checked_in'])
        )
      );
      results.push(...snap.docs.map((d) => d.data() as PlayerRegistration));
    }
    return results.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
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

export async function fetchAdminDashboardData() {
  try {
    const [usersSnap, organizersSnap, bookingsSnap, paymentsSnap, refundsSnap, payoutsSnap, reviewsSnap, auditsSnap, ticketsSnap] =
      await Promise.all([
        getDocs(collection(db, 'users')),
        getDocs(collection(db, 'organizers')),
        getDocs(collection(db, 'bookings')),
        getDocs(collection(db, 'payments')),
        getDocs(collection(db, 'refunds')),
        getDocs(collection(db, 'payouts')),
        getDocs(collection(db, 'reviews')),
        getDocs(collection(db, 'audit_logs')),
        getDocs(collection(db, 'tickets')),
      ]);

    return {
      users: usersSnap.docs.map((d) => d.data() as UserProfile),
      organizers: organizersSnap.docs.map((d) => d.data() as OrganizerProfile),
      bookings: bookingsSnap.docs.map((d) => d.data() as BookingRecord).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      payments: paymentsSnap.docs.map((d) => d.data() as PaymentRecord).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      refunds: refundsSnap.docs.map((d) => d.data() as RefundRecord),
      payouts: payoutsSnap.docs.map((d) => d.data() as PayoutRecord),
      reviews: reviewsSnap.docs.map((d) => d.data() as ReviewRecord),
      auditLogs: auditsSnap.docs.map((d) => d.data() as AuditLogRecord).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      tickets: ticketsSnap.docs.map((d) => d.data() as TicketRecord).sort((a, b) => b.purchasedAt.localeCompare(a.purchasedAt)),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'admin_dashboard');
  }
}
