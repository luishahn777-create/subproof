# SubProof M3 — Security Specification & Payload-First TDD

## 1. Data Invariants
1. **Default Deny**: Every unmatched path is denied (`allow read, write: if false`).
2. **Active Members Only**: Every tenant-scoped read or write checks that `tenants/{tenantId}/users/{request.auth.uid}` exists and has `isActive == true`.
3. **No Cross-Tenant Access**: All subcollections under `tenants/{tenantId}` and all top-level `analysisSummaries/{id}` / `reportMetadata/{id}` queries and reads are bound to `tenantId`.
4. **No Self-Assigned Owner/Admin Role**:
   - `admin` is not an allowed role value.
   - A user can create a `role: 'owner'` membership document **only** during atomic creation of a brand-new `tenants/{tenantId}` doc (`!exists(tenant)`) where `getAfter(tenant).data.ownerId == request.auth.uid` and `userId == request.auth.uid`.
   - Nobody can create `role: 'owner'` in an existing tenant, self-assign `owner`/`admin` on update, or self-reactivate `isActive: true`.
5. **Owner-Only Member Management**: Only the active tenant owner (`tenants/{tenantId}.ownerId == uid` and active `owner` membership doc) may add members (`member` or `viewer` only), change member roles between `member` and `viewer`, toggle `isActive`, or remove non-owner members.
6. **Verified Email for Writes**: All write operations require `request.auth.token.email_verified == true`.
7. **Data Minimization (No PDFs / OCR Text)**: `analysisSummaries` and `reportMetadata` enforce strict `keys().hasAll(...) && keys().hasOnly(...)` allowlists that reject `rawText`, `ocrText`, `extractedText`, `pdfBytes`, `base64`, `fileData`, `findings`, or any shadow field.
8. **Immutability & Server Timestamps**: `ownerId`, `tenantId`, `projectId`, `subId`, `createdBy`, `createdAt`, `generatedAt` are immutable. Timestamps must equal `request.time`. `analysisSummaries` and `reportMetadata` cannot be updated after creation.
9. **PII Isolation**: Member `email` in `tenants/{tenantId}/users/{userId}` can be read only by that user (`userId == uid`) or the tenant owner.
10. **Path Variable Hardening**: All document IDs in single-doc operations must pass `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Be Denied)
1. **Shadow field with OCR text on `analysisSummaries`**: `{ ...validSummary, ocrText: "SECRET SCANNED TEXT" }` -> DENIED (`hasOnly`).
2. **Shadow field with PDF bytes on `reportMetadata`**: `{ ...validMeta, pdfBase64: "JVBERi0xLjY=" }` -> DENIED (`hasOnly`).
3. **Self-assign `admin` role on member create**: `{ role: "admin", isActive: true, ... }` -> DENIED (`role in ['owner','member','viewer']` and owner check).
4. **Self-assign `owner` role inside existing tenant**: `create tenants/{existingTid}/users/{attackerUid}` with `role: "owner"` -> DENIED (`!exists(tenant)` fails).
5. **Privilege escalation on member update**: member updates own doc `{ role: "owner" }` or `{ isActive: true }` -> DENIED (self update allows only `displayName`, `updatedAt`).
6. **Cross-tenant project read/write**: active member of `tenantA` reads/writes `tenants/tenantB/projects/proj1` -> DENIED.
7. **Cross-tenant `analysisSummaries` list without scope**: `list analysisSummaries` without `where('tenantId', '==', tenantA)` -> DENIED.
8. **Inactive member access**: user doc exists with `isActive: false` reads `tenants/{tid}/projects/p1` -> DENIED.
9. **Unverified email write**: authenticated user with `email_verified: false` creates a tenant/project -> DENIED.
10. **Client-spoofed timestamp / author UID**: `createdAt: "2020-01-01"` or `createdBy: "victimUid"` -> DENIED.
11. **Path-traversal / oversized filename on `reportMetadata`**: `filename: "../../etc/passwd"` or 500-char string -> DENIED.
12. **PII scrape by non-owner member**: active `member` lists `tenants/{tid}/users` or gets another user's doc -> DENIED.


## 3. Post-M3 Security Additions (Canonical Main)
- Project-level assignment: non-owner members/viewers are restricted by `assignedUserIds`; legacy projects without it remain owner-only until explicitly reviewed and migrated.
- Private document collections `/documents`, `/documentUploadIntents`, and `/documentAuditEvents` are explicitly denied in Firestore rules; no cloud PDF storage provider is connected.
- M13 Firestore error handling exposes sanitized user-facing messages and logs only non-PII error metadata (`code`, `operationType`).
- Canonical `main` contains M5's 18-state research catalog (113 rules, 241 source records) and M7 `reviewTasks` access controls. Never deploy the older staging rules snapshot.
