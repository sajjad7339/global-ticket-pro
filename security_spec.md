# Global Ticket Pro — Security Specification (Phase 0)

## 1. Data Invariants
1. **Identity Integrity**: Users can only create or modify their own `/users/{userId}` document and cannot self-assign `super_admin` unless their verified token email matches the bootstrapped platform admin (`www.mabsharsound@gmail.com`).
2. **PII Isolation**: Private contact fields (`email`, `phone`) live exclusively in `/users/{userId}` (owner/admin readable only), while public display fields live in `/users_public/{userId}`.
3. **Referential Integrity**: Every `TicketType`, `Coupon`, `Player`, `Booking`, and `Ticket` must reference an existing `Event` document via `exists()`.
4. **Atomic Booking & Inventory**: Creating a `Ticket` requires an accompanying `Booking` via `existsAfter()`. Incrementing `sold` on `TicketType` or `soldQuantity` on `Event` is strictly bounded (`<= quantity` / `<= totalQuantity`).
5. **Terminal State Locking**: Once a `Ticket` has `entryStatus == 'used'`, non-admin updates are blocked to prevent duplicate QR entry. Once a `Refund` leaves `'requested'`, organizers cannot alter its state.
6. **Strict Schema & Size Bounds**: Every document enforces `keys().hasAll(...)` and `keys().hasOnly(...)` on create, `affectedKeys().hasOnly(...)` on update, and `.size()` limits on all strings and bounded arrays (`galleryUrls`, `participatingTeams`, `highlights`, `prohibitedItems`).
7. **Immutable Audit Trail**: `audit_logs` are append-only (`update, delete: if false;`) and require `actorUid == request.auth.uid`.
8. **Event Rules Ownership & Checkout Consent**: Only the parent event's verified organizer or a Super Admin can create, edit, or delete `/event_rules/{ruleId}`. Ticket purchases and bookings record `acceptedEventRules` and `acceptedRulesAt` consent metadata.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Role Escalation Create**: User creates `/users/{uid}` with `role: "super_admin"` using a non-admin email.
2. **Role Escalation Update**: Authenticated customer updates `/users/{uid}` changing `role` to `"super_admin"`.
3. **Cross-User PII Read**: Authenticated user A calls `get()` on `/users/{userB}`.
4. **Blanket List Query**: Unauthenticated or non-owner calls `list()` on `/tickets` without filtering to `userId == uid`.
5. **Ghost Field Injection (Shadow Update)**: Organizer updates `/events/{eventId}` adding an undeclared `shadowFlag: true` field.
6. **ID Poisoning**: Client attempts to create `/events/invalid$id*with>128chars...` failing `isValidId()`.
7. **Orphaned Ticket Creation**: Client creates `/tickets/{ticketId}` referencing a non-existent `eventId` or without an atomic `bookingId`.
8. **Duplicate QR Entry Bypass**: Gate staff or user attempts to reset a `Ticket` with `entryStatus: "used"` back to `"valid"`.
9. **Inventory Oversell**: Buyer attempts to update `ticket_types/{id}` setting `sold: 999999` exceeding `quantity`.
10. **Payout Fraud Bypass**: User creates `/payouts/{id}` with `status: "approved"` directly instead of `"pending"`.
11. **Audit Log Tampering**: User or admin attempts to `update()` or `delete()` an existing `/audit_logs/{id}` entry.
12. **Unverified Email Write**: User with `email_verified: false` attempts to create a `Booking` or `Event`.
