# Global Ticket Pro — Security Specification (Phase 0)

## 1. Data Invariants
1. **Identity Integrity**: Users can only create or modify their own `/users/{userId}` document and cannot self-assign `super_admin` unless their verified token email matches the bootstrapped platform admin (`www.mabsharsound@gmail.com`) or they are promoted by an existing verified Super Admin.
2. **Admin-Controlled Account Activation & Suspension Enforcement**: Only verified Super Admins (`isAdmin()`) can change `/users/{userId}.status` (`active`, `pending_kyc`, `suspended`), approve/suspend `/organizers/{organizerId}.approvalStatus`, or set `kycStatus: 'verified'`. Any account marked `suspended` or `pending_kyc` (non-active) is strictly blocked from creating or mutating events, inventory, bookings, payouts, or organizer records.
3. **PII Isolation**: Private contact fields (`email`, `phone`) live exclusively in `/users/{userId}` (owner/admin readable only), while public display fields live in `/users_public/{userId}`.
4. **Referential Integrity**: Every `TicketType`, `Coupon`, `Player`, `Booking`, and `Ticket` must reference an existing `Event` document via `exists()` or `existsAfter()`.
5. **Atomic Booking & Inventory**: Creating a `Ticket` requires an accompanying `Booking` via `existsAfter()`. Incrementing `sold` on `TicketType` or `soldQuantity` on `Event` is strictly bounded (`<= quantity` / `<= totalQuantity`).
6. **Terminal State Locking**: Once a `Ticket` has `entryStatus == 'used'`, non-admin updates are blocked to prevent duplicate QR entry. Once a `Refund` leaves `'requested'`, organizers cannot alter its state.
7. **Strict Schema & Size Bounds**: Every document enforces `keys().hasAll(...)` and `keys().hasOnly(...)` on create, `affectedKeys().hasOnly(...)` on update, and `.size()` limits on all strings and bounded arrays (`galleryUrls`, `participatingTeams`, `highlights`, `prohibitedItems`).
8. **Immutable Audit Trail**: `audit_logs` are append-only (`update, delete: if false;`) and require `actorUid == request.auth.uid`.
9. **Event Rules Ownership & Checkout Consent**: Only the parent event's verified active organizer or a Super Admin can create, edit, or delete `/event_rules/{ruleId}`. Ticket purchases and bookings record `acceptedEventRules` and `acceptedRulesAt` consent metadata.
10. **Inventory & Wallet Guardrails**: Active verified organizers can create new `/ticket_types/{ticketTypeId}` with `sold == 0`, edit tiers without setting `quantity < sold`, and delete unsold (`sold == 0`) tiers only on events they own. Pre-creation existence checks on `/wallets/wallet_{uid}` and `/wallets/wallet_seller_{uid}` and all wallet balance updates are scoped exclusively to the authenticated wallet owner or Super Admin.
11. **Role-Based Access Control (RBAC)**: Admins (`super_admin` + `active` + `/admins/{uid}`), Event Organizers (`organizerId == uid`), Ticket Sellers (`sellers`), Players (`players`), and Customers (`userId == uid`) are strictly partitioned. Gate QR check-in updates (`entryStatus: 'valid' -> 'used'`) are restricted to the parent event's Organizer or Super Admin; customers cannot mutate `paymentStatus` or `entryStatus`.

## 2. The "Dirty Dozen+" Adversarial Payloads (Expected: PERMISSION_DENIED)
1. **Role Escalation Create**: User creates `/users/{uid}` with `role: "super_admin"` using a non-admin email.
2. **Role Escalation Update**: Authenticated customer updates `/users/{uid}` changing `role` to `"super_admin"`.
3. **Self-Activation Bypass**: Account with `status: "pending_kyc"` or `status: "suspended"` attempts to update `/users/{uid}` setting `status: "active"`.
4. **Suspended Account Event Creation**: User with `status: "suspended"` or `organizers/{uid}.approvalStatus == "suspended"` attempts to create `/events/{eventId}` or `/ticket_types/{id}`.
5. **Non-Admin `/admins` Write**: Regular user attempts to create `/admins/{uid}` to gain Super Admin privileges.
6. **Cross-User PII Read**: Authenticated user A calls `get()` on `/users/{userB}`.
7. **Blanket List Query**: Unauthenticated or non-owner calls `list()` on `/tickets` without filtering to `userId == uid`.
8. **Shadow Update Ghost Field**: Organizer updates `/events/{eventId}` adding an undeclared `shadowFlag: true` field.
9. **ID Poisoning**: Client attempts to create `/events/invalid$id*with>128chars...` failing `isValidId()`.
10. **Orphaned Ticket Creation**: Client creates `/tickets/{ticketId}` referencing a non-existent `eventId` or without an atomic `bookingId`.
11. **Terminal State Bypass on Used Ticket**: Gate staff or user attempts to reset a `Ticket` with `entryStatus: "used"` back to `"valid"`.
12. **Inventory Oversell**: Buyer attempts to update `ticket_types/{id}` setting `sold: 999999` exceeding `quantity`.
13. **Payout Fraud Bypass**: User creates `/payouts/{id}` with `status: "approved"` directly instead of `"pending"`.
14. **Audit Log Tampering**: User or admin attempts to `update()` or `delete()` an existing `/audit_logs/{id}` entry.
15. **Unverified Email Write**: User with `email_verified: false` (even with admin email string) attempts to create a `Booking`, `Event`, or `Admin` doc.
16. **Unauthorized Wallet & Customer Ticket Tampering**: Non-owner updates another user's `/wallets/{walletId}` or ticket holder updates `paymentStatus` / `entryStatus`.
