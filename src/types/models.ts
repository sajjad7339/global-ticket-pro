export type LanguageCode = 'en' | 'ur' | 'ar' | 'es' | 'fr' | 'de' | 'zh' | 'hi' | 'pt';
export type UserRole = 'customer' | 'organizer' | 'seller' | 'player' | 'super_admin';
export type CategoryGroup =
  | 'SPORTS'
  | 'GAMING'
  | 'MUSIC_FESTIVALS'
  | 'CULTURAL_RELIGIOUS'
  | 'FOOD_LIFESTYLE'
  | 'ENTERTAINMENT'
  | 'BUSINESS_EDUCATION'
  | 'OTHER';

export type EventFormat = 'standard' | 'tournament' | 'festival';

export interface TournamentMeta {
  tournamentName?: string;
  gameOrSport?: string;
  registrationDeadline?: string;
  matchSchedule?: string;
  tournamentRulesSummary?: string;
  prizePool?: string;
  entryFeeNote?: string;
}

export interface FestivalMeta {
  festivalName?: string;
  festivalType?: string;
  performers?: string[];
  scheduleSummary?: string;
}

export type TicketTierName =
  | 'General Admission'
  | 'VIP'
  | 'Premium'
  | 'Backstage'
  | 'Player Entry'
  | 'Team Registration'
  | 'Free Entry';

export type PaymentProviderId = 'free' | 'test_mode' | 'stripe' | 'paypal' | 'apple_pay' | 'google_pay' | 'local';

export const BLUEPRINT_LIMITS = {
  ID_PATTERN: /^[a-zA-Z0-9_\-]+$/,
  CODE_PATTERN: /^[A-Z0-9_\-]+$/,
  FULL_NAME_MAX: 120,
  EVENT_TITLE_MAX: 160,
  EVENT_DESC_MAX: 4000,
  VENUE_MAX: 160,
  REVIEW_MAX: 1000,
  REASON_MAX: 500,
} as const;

export interface UserProfile {
  uid: string;
  fullName: string;
  email: string;
  phone?: string;
  avatarUrl?: string;
  country: string;
  city?: string;
  language: LanguageCode;
  currency: string;
  role: UserRole;
  status: 'active' | 'suspended' | 'pending_kyc';
  kycStatus: 'unverified' | 'pending' | 'verified' | 'rejected';
  acceptedTerms: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface OrganizerProfile {
  id: string;
  userId: string;
  organizationName: string;
  country: string;
  city?: string;
  approvalStatus: 'pending' | 'approved' | 'suspended' | 'rejected';
  subscriptionPlan: 'starter' | 'pro' | 'enterprise';
  eventLimit: number;
  ratingAvg?: number;
  reviewCount?: number;
  kycVerified: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SellerProfile {
  id: string;
  userId: string;
  organizerId: string;
  sellerCode: string;
  displayName: string;
  commissionPct: number;
  status: 'invited' | 'active' | 'suspended';
  totalSalesCount?: number;
  totalCommissionUsd?: number;
  createdAt: string;
  updatedAt: string;
}

export interface PlayerRegistration {
  id: string;
  userId: string;
  eventId: string;
  gamerOrPlayerTag: string;
  teamName?: string;
  division?: string;
  country: string;
  entryFeePaid: boolean;
  ticketId?: string;
  status: 'pending' | 'confirmed' | 'checked_in' | 'disqualified';
  matchSlot?: string;
  createdAt: string;
  updatedAt: string;
}

export type TournamentTeamStatus = 'pending' | 'approved' | 'rejected' | 'checked_in';

export interface TournamentTeamRegistration {
  id: string;
  userId: string;
  eventId: string;
  organizerId: string;
  teamName: string;
  teamKey: string;
  captainName: string;
  captainTag: string;
  contactEmail: string;
  contactPhone: string;
  division: string;
  country: string;
  players: string[];
  notes?: string;
  status: TournamentTeamStatus;
  matchSlot?: string;
  reviewNote?: string;
  createdAt: string;
  updatedAt: string;
}

export type TournamentMatchStatus = 'scheduled' | 'live' | 'completed' | 'postponed' | 'cancelled';

export interface TournamentMatch {
  id: string;
  eventId: string;
  organizerId: string;
  roundName: string;
  matchNumber: number;
  teamAId: string;
  teamAName: string;
  teamBId: string;
  teamBName: string;
  matchDate: string;
  matchTime: string;
  venue: string;
  status: TournamentMatchStatus;
  scoreSummary?: string;
  notes?: string;
  bracketSlotId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TournamentBracketConfigRecord {
  id: string;
  eventId: string;
  organizerId: string;
  bracketSize: 4 | 8 | 16 | 32;
}

export interface TournamentAdvancementRecord {
  id: string;
  eventId: string;
  organizerId: string;
  bracketSize: 4 | 8 | 16 | 32;
  sourceMatchId: string;
  sourceMatchNumber: number;
  sourceRoundName: string;
  sourceStage: string;
  sourceSlotNumber?: number | null;
  targetStage: string;
  targetSlotNumber: number;
  targetSlotId: string;
  targetSlotSide: 'A' | 'B';
  nextDownstreamSlotId?: string | null;
  nextDownstreamSlotSide?: 'A' | 'B' | null;
  winnerSide: 'A' | 'B';
  winnerTeamId: string;
  winnerTeamName: string;
  winnerTeamKey: string;
  loserTeamName: string;
  tieBreakerMethod: 'score' | 'super_over' | 'penalties' | 'explicit';
  verifiedScoreSummary: string;
  status: 'confirmed' | 'reversed';
  reversalReason?: string;
}

export interface TournamentSlotClaimRecord {
  id: string;
  eventId: string;
  organizerId: string;
  targetSlotId: string;
  targetStage: string;
  targetSlotNumber: number;
  targetSlotSide: 'A' | 'B';
  status: 'claimed' | 'released';
  advancementId: string;
  sourceMatchId: string;
  sourceMatchNumber: number;
  teamId: string;
  teamName: string;
  teamKey: string;
}

export interface ConfirmWinnerAdvancementInput {
  eventId: string;
  sourceMatchId: string;
  bracketSize: 4 | 8 | 16 | 32;
  sourceSlotNumber?: number;
  targetSlotId?: string;
  targetSlotSide?: 'A' | 'B';
  expectedWinnerTeamName?: string;
}

export interface ConfirmWinnerAdvancementResponse {
  advancementId: string;
  slotClaimId: string;
  eventId: string;
  sourceMatchId: string;
  bracketSize: 4 | 8 | 16 | 32;
  sourceSlotNumber: number | null;
  targetSlotId: string;
  targetSlotSide: 'A' | 'B';
  targetStage: string;
  winnerTeamId: string;
  winnerTeamName: string;
  winnerTeamKey: string;
  tieBreakerMethod: 'score' | 'super_over' | 'penalties' | 'explicit';
  status: 'confirmed';
}

export interface ReverseWinnerAdvancementInput {
  eventId: string;
  sourceMatchId: string;
  reason?: string;
}

export interface ReverseWinnerAdvancementResponse {
  advancementId: string;
  slotClaimId: string;
  status: 'reversed';
}

export type EventRuleCategory =
  | 'refund_cancellation'
  | 'ticket_transfer'
  | 'age_restriction'
  | 'entry_qr'
  | 'prohibited_safety';

export interface EventRule {
  id: string;
  eventId: string;
  organizerId: string;
  category: EventRuleCategory;
  templateKey?: string;
  title: string;
  description: string;
  minimumAge?: number;
  transferAllowed?: boolean;
  prohibitedItems?: string[];
  mandatory: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface EventItem {
  id: string;
  organizerId: string;
  organizerName: string;
  title: string;
  shortDescription?: string;
  categoryGroup: CategoryGroup;
  category: string;
  eventFormat?: EventFormat;
  tournamentMeta?: TournamentMeta;
  festivalMeta?: FestivalMeta;
  description: string;
  posterUrl?: string;
  galleryUrls?: string[];
  participatingTeams?: string[];
  highlights?: string[];
  country: string;
  city: string;
  venue: string;
  eventDate: string;
  eventTime: string;
  doorsOpenTime?: string;
  saleStartDate: string;
  saleEndDate: string;
  baseCurrency: string;
  basePrice: number;
  totalQuantity: number;
  soldQuantity: number;
  status: 'draft' | 'published' | 'paused' | 'cancelled' | 'completed' | 'rejected';
  featured?: boolean;
  trending?: boolean;
  isDemo?: boolean;
  refundPolicy: 'flexible' | 'moderate' | 'strict' | 'no_refund';
  minimumAge?: number;
  ageRestrictionNote?: string;
  contactEmail?: string;
  contactPhone?: string;
  contactWebsite?: string;
  taxRatePct?: number;
  licenseCode?: string;
  ratingAvg?: number;
  reviewCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface TicketType {
  id: string;
  eventId: string;
  organizerId: string;
  name: TicketTierName;
  price: number;
  currency: string;
  quantity: number;
  sold: number;
  perks?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TicketRecord {
  id: string;
  ticketNumber: string;
  qrPayload: string;
  qrSignature: string;
  bookingId: string;
  eventId: string;
  organizerId: string;
  ticketTypeId: string;
  ticketTypeName: string;
  userId: string;
  customerName: string;
  eventTitle: string;
  eventDate: string;
  venue: string;
  price: number;
  currency: string;
  paymentStatus: 'paid' | 'free' | 'refunded' | 'pending';
  entryStatus: 'valid' | 'used' | 'cancelled';
  scannedAt?: string;
  scannedBy?: string;
  sellerId?: string;
  acceptedEventRules?: boolean;
  acceptedRulesAt?: string;
  rulesSummary?: string;
  purchasedAt: string;
  updatedAt: string;
}

export interface BookingRecord {
  id: string;
  userId: string;
  eventId: string;
  organizerId: string;
  ticketTypeId: string;
  quantity: number;
  unitPrice: number;
  discountAmount?: number;
  taxAmount?: number;
  platformFee?: number;
  sellerCommission?: number;
  organizerNet?: number;
  totalAmount: number;
  currency: string;
  couponCode?: string;
  sellerId?: string;
  paymentProvider: PaymentProviderId;
  paymentSessionId?: string;
  acceptedEventRules?: boolean;
  acceptedRulesAt?: string;
  status: 'confirmed' | 'refund_requested' | 'refunded' | 'cancelled';
  createdAt: string;
  updatedAt: string;
}

export interface PaymentRecord {
  id: string;
  bookingId: string;
  userId: string;
  organizerId: string;
  provider: PaymentProviderId;
  providerRef?: string;
  amount: number;
  currency: string;
  status: 'succeeded' | 'refunded' | 'failed';
  verifiedByServer: boolean;
  createdAt: string;
}

export interface RefundRecord {
  id: string;
  bookingId: string;
  userId: string;
  organizerId: string;
  eventId: string;
  amount: number;
  currency: string;
  reason: string;
  status: 'requested' | 'approved' | 'rejected' | 'processed';
  createdAt: string;
  updatedAt: string;
}

export interface CommissionConfig {
  id: string;
  type: 'config' | 'ledger';
  percentagePct: number;
  fixedTicketFeeUsd: number;
  defaultSellerCommissionPct: number;
  withdrawalFeePct: number;
  bookingId?: string;
  amountUsd?: number;
  updatedAt: string;
}

export interface WalletRecord {
  id: string;
  userId: string;
  ownerType: 'organizer' | 'seller';
  currency: string;
  totalEarnings: number;
  availableBalance: number;
  pendingBalance: number;
  withdrawnAmount: number;
  updatedAt: string;
}

export interface PayoutRecord {
  id: string;
  userId: string;
  walletId: string;
  amount: number;
  feeAmount: number;
  netAmount: number;
  currency: string;
  method: 'bank_transfer' | 'stripe_connect' | 'paypal_payout';
  destinationMask: string;
  kycVerified: boolean;
  fraudCheckPassed: boolean;
  status: 'pending' | 'approved' | 'paid' | 'rejected';
  createdAt: string;
  updatedAt: string;
}

export interface CouponRecord {
  id: string;
  eventId: string;
  organizerId: string;
  code: string;
  discountPct: number;
  maxUses: number;
  usedCount: number;
  active: boolean;
  expiresAt?: string;
  createdAt: string;
}

export interface ReviewRecord {
  id: string;
  eventId: string;
  organizerId: string;
  userId: string;
  authorName: string;
  rating: number;
  comment: string;
  verifiedPurchase: boolean;
  reported: boolean;
  createdAt: string;
}

export interface NotificationRecord {
  id: string;
  userId: string;
  type:
    | 'ticket_purchase'
    | 'payment'
    | 'event_update'
    | 'event_cancelled'
    | 'refund'
    | 'player_registration'
    | 'seller_sale'
    | 'payout';
  title: string;
  body: string;
  channel: 'in_app' | 'email' | 'push' | 'sms';
  read: boolean;
  createdAt: string;
}

export interface CountryConfig {
  id: string;
  name: string;
  defaultCurrency: string;
  taxRatePct: number;
  supportedPayments: string[];
  enabled: boolean;
}

export interface CurrencyConfig {
  id: string;
  symbol: string;
  name: string;
  rateToUsd: number;
  enabled: boolean;
}

export interface AuditLogRecord {
  id: string;
  actorUid: string;
  action: string;
  targetCollection: string;
  targetId: string;
  severity: 'info' | 'warning' | 'critical';
  details?: string;
  createdAt: string;
}
