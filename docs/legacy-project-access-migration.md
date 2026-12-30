# Legacy Project Access Migration (`assignedUserIds`)

**Status:** Documented migration strategy only. No production data or production rules have been modified.

## Why this matters

Projects created before PR #16 do not contain an `assignedUserIds` array.

Under the updated Firestore Security Rules:
- **Verified workspace owners** retain both direct `get` and tenant `list` access to legacy projects, plus full ability to assign active workspace members.
- **Non-owner members and viewers** have **zero** access (`get`, `list`, `update`, subcontractors, analysis summaries, and report metadata) to any project that lacks `assignedUserIds` until an owner explicitly assigns them.
- **Never auto-backfill all workspace members** into legacy projects during migration, because that would silently grant broad access to projects that may be sensitive.

## Safe Migration Procedure

1. **Deploy composite indexes and rules** (only after explicit owner approval and green Firebase Emulator CI).
   - `firestore.indexes.json` already defines:
     - `analysisSummaries`: `(tenantId ASC, createdAt DESC, __name__ DESC)` and `(tenantId ASC, projectId ASC, createdAt DESC, __name__ DESC)`
     - `reportMetadata`: `(tenantId ASC, generatedAt DESC, __name__ DESC)` and `(tenantId ASC, projectId ASC, generatedAt DESC, __name__ DESC)`
2. **Dry-run inventory (read-only)** using a scoped Admin script against a staging clone or export first:
   - Scan `tenants/{tenantId}/projects` for documents where `assignedUserIds` is absent or not an array.
   - Log only `(tenantId, projectId, createdBy)` — never log emails, PDFs, or document content.
3. **Minimal safe backfill (owner/creator only)**:
   - For each legacy project where `createdBy` is a valid active member ID, set:
     ```json
     { "assignedUserIds": ["<createdBy>"] }
     ```
     plus `updatedAt: FieldValue.serverTimestamp()`.
   - If a legacy project's `createdBy` is no longer an active member, keep `createdBy` in `assignedUserIds` only if required by schema validation, or have the workspace owner explicitly review and assign active members through the UI.
4. **Explicit team assignment**:
   - Workspace owners use **Members → Project access** in the workspace dashboard to assign only the specific active members who need access to each project.
5. **Post-migration verification**:
   - Confirm zero legacy projects remain without a valid `assignedUserIds` array of 1–30 IDs containing `createdBy`.
   - Spot-check with an unassigned member account that legacy projects remain inaccessible and assigned projects appear immediately.

## Rollback safety

- Keeping `isTenantOwner(tenantId)` on `projects` `get` and `list` means workspace owners never lose visibility into legacy documents before or during migration.
- Non-owner history queries use per-project equality filters (`tenantId == X && projectId == Y`), so unmigrated projects simply stay invisible rather than crashing owner queries.
