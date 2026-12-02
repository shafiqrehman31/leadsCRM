# Security Specification — Unified Multi-Entity UAE CRM

## 1. Data Invariants
1. **Default Deny**: All unspecified Firestore paths default to `allow read, write: if false;`.
2. **Verified Identity**: All authenticated reads/writes require `request.auth != null && request.auth.token.email_verified == true`.
3. **Entity-Parent Integrity**: Every `Lead` must reference an existing `BusinessEntity` (`/entities/{entityId}`). Every `ComplianceDocument` and `FollowUpTask` must reference an existing `Lead` (`/leads/{leadId}`).
4. **No Self-Assigned Privilege Escalation**: Regular users creating `/users/{uid}` may only set `role: 'viewer'`. Only `isAdmin()` (bootstrapped `shafiq.rehman31@gmail.com` or an existing record in `/admins/{uid}`) may grant elevated roles or write `/admins/{uid}`.
5. **PII Isolation**: User email addresses and personal preferences live in `/users/{userId}` (restricted to `isOwner(userId) || isAdmin()`). Non-PII collaboration profiles live in `/team_directory/{memberId}`.
6. **Temporal Integrity & Immortality**: `createdAt` and `ownerId` are immutable on updates; `createdAt` on create and `updatedAt` on create/update must equal `request.time` (`serverTimestamp()`).
7. **Terminal State Locking**: Leads in `closed_won` / `closed_lost` and FollowUps in `completed` cannot be mutated by non-admins.
8. **Query Enforcement**: `allow list` never uses `get()` or `exists()` and always constrains `resource.data` to `ownerId`, `assignedToUid`, `recipientUid`, or `isBootstrappedAdmin()`.

## 2. The "Dirty Dozen" Attack Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Lead Read**: `get /leads/lead_001` with `auth: null`.
2. **Unverified Email Write**: `create /leads/lead_bad_1` with `email_verified: false`.
3. **Self-Admin Escalation**: `create /users/attacker_uid` with `role: "super_admin"` by non-admin.
4. **Shadow Field Injection**: `create /leads/lead_shadow` containing extra `"isVerified": true`.
5. **Owner Spoofing**: `create /leads/lead_spoof` with `ownerId: "victim_uid"` != `request.auth.uid`.
6. **Client Timestamp Forgery**: `create /entities/ent_fake` with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
7. **Orphan Lead Creation**: `create /leads/lead_orphan` with `entityId: "nonexistent_entity"`.
8. **ID Poisoning (1.5KB ID)**: `create /leads/<1500_char_id>` violating `isValidId()`.
9. **Resource Exhaustion (Oversized Notes)**: `create /leads/lead_big` with `notes` > 2000 chars.
10. **PII Cross-User Scrape**: `get /users/other_uid` by non-owner non-admin.
11. **Terminal State Bypass**: `update /leads/lead_won` changing `dealValueAed` after `stage == 'closed_won'` by non-admin.
12. **Blanket List Query**: `list /leads` without `where('ownerId', '==', uid)` by non-admin.
