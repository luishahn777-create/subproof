# M7.1 — Project-scoped manual review queue

**Purpose:** Give a contractor team a small, auditable workflow for human follow-up after reviewing a certificate. This is a task tracker, not a coverage or legal decision engine.

## Task fields

Each task lives at:

`/tenants/{tenantId}/projects/{projectId}/reviewTasks/{taskId}`

Stored fields are limited to:
- `tenantId`, `projectId`, `subId`
- `category`: `missing_document`, `endorsement_review`, `policy_dates`, `limits`, `workers_compensation`, `other`
- `title`: required, trimmed, maximum 120 characters
- `status`: `open`, `in_review`, `blocked`, `resolved`
- `priority`: `low`, `normal`, `high`
- `createdBy`, `updatedBy`, `createdAt`, `updatedAt`

No description, comments, attachment, PDF, OCR text, policy text, extracted document contents, or legal conclusion is stored in this v1 task record.

## Permissions and audit trail

- Workspace owner and active project-assigned members can create and update tasks.
- Active project-assigned viewers can read tasks but cannot create or update them.
- Users without access to the project cannot read or list its tasks.
- A task must reference an existing subcontractor under the same project.
- Tenant, project, subcontractor, creator and creation timestamp are immutable after creation.
- Status, priority, category and short title may be updated by an authorized project editor.
- Deletion is disabled; users resolve tasks instead, preserving the task history.
- The Firestore rules validate the exact field set and reject extra fields such as `ocrText`.

## UI behavior

- Tasks are listed for the selected project and subcontractor.
- Users can add a short task title, choose a fixed category and priority, and change status.
- The UI warns users not to enter policy text, personal data, PDFs or OCR text.
- The feature works in Firebase mode and Local Demo Mode.

## Boundaries

- Tasks are created manually; there is no automatic conversion of analysis findings into tasks in v1.
- A task does not mean coverage is verified, an endorsement exists, or a legal requirement is satisfied.
- The feature does not activate or apply the legal research catalog.
- No live Firebase rules are deployed by this source change.
- No original PDFs or OCR text are uploaded or stored.
