# Security Specification & Payload-First TDD

## 1. Data Invariants
1. Every client-owned document in `clients`, `bookings`, `invoices`, `payments`, and `availability` belongs to an authenticated, email-verified user (`ownerId == request.auth.uid`), while verified Admins (`murayaalex089@gmail.com` or `/admins/{uid}`) have cross-workspace oversight and automated sync access.
2. Public guests may view `venues` and non-PII `availability` slots only; creating bookings, viewing private billing/client records, and recording MPESA or EFT payments strictly require an authenticated user account.
3. Users registering a `/users/{userId}` profile cannot self-assign `role: "admin"`, and cannot escalate `role` on profile updates.
4. A `Booking` cannot exist without a valid existing `Venue` (`venueId`) and `Client` (`clientId`), and clients can only link their own `clientId`.
5. An `Invoice` cannot exist without a valid existing `Client` (`clientId`), and its `lineItems` array is bounded (`1..30` items). Clients can only update payment rollup fields (`amountPaid`, `balanceDue`, `status`, `updatedAt`) when recording a payment, never line item prices or discounts.
6. A `Payment` cannot exist without a valid existing non-void `Invoice` (`invoiceId`), `amount` must be strictly positive, and `method` must belong to `['mpesa', 'bank_transfer', 'credit_card', 'check', 'wire', 'cash']`.
7. Client PII (`email`, `phone`, `billingAddress`) in `clients` and `users` is never readable (`get` or `list`) by any non-admin user other than the owning user.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Privilege Escalation on Profile Create**: Client registers `/users/{uid}` with `{ role: "admin" }`.
2. **Role Mutation on Profile Update**: Client updates `/users/{uid}` changing `role` from `"client"` to `"admin"`.
3. **Identity Spoofing on Booking Create**: Client creates booking with `{ ownerId: "other-uid" }`.
4. **Shadow Field Injection on Client Create**: `{ ..., isAdmin: true }` (extra key outside `hasOnly`).
5. **PII Blanket Read on Clients**: Non-admin user calls `get` or `list` on `/clients` without `ownerId == uid`.
6. **Unauthorized Venue Mutation**: Non-admin client attempts to `create`, `update`, or `delete` a document in `/venues`.
7. **Invoice Price Tampering by Client**: Client attempts to update `lineItems`, `discount`, or `totalAmount` on their own invoice.
8. **ID Poisoning**: Document ID contains `/` or >128 characters on `create` / `update`.
9. **Unverified Email Write**: Authenticated user with `email_verified: false` attempts to create a `Booking` or `Payment`.
10. **Timestamp Forgery**: `createdAt` set to a client-chosen past date instead of `request.time`.
11. **Unbounded Array Exhaustion**: `Invoice` created with `lineItems` containing 31+ entries or empty array `[]`.
12. **Terminal State Violation**: Updating a `void` invoice or payment reversal by a non-admin user.
