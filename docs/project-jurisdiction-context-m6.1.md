# M6.1 — Project jurisdiction context

**Status:** Implemented in the canonical repository; legal rule activation remains disabled.  
**Initial M6.1 project state codes:** TX, FL, CA, NY, NC, GA, IL, OH, PA, WA, NJ, VA.

**Current location metadata:** M6.2 expands project location codes to all 50 U.S. states plus DC. Subsequent research milestones expanded the research-only catalog to 18 states (TX, FL, CA, NY, NC, GA, IL, OH, PA, WA, NJ, VA, TN, CO, AZ, MI, MA and MD). This later catalog expansion did not activate state rules in the decision engine.

## What this milestone changes

- At M6.1, project creation/editing could select the twelve research-state codes above. M6.2 expands project location selection to all 50 states plus DC.
- Shared client schema validation uses the same allowlist.
- Firebase blueprint project schema uses the same enum.
- Firestore project and analysis-summary rules accept the same state codes.
- Emulator tests verify that a researched state such as VA is accepted and an unsupported state such as AZ is rejected.
- The UI displays an explicit note: project state is location metadata only.

## What this milestone does not change

- Selecting a state does **not** load or apply that state's legal rules.
- No automatic statutory compliance verdict, insurance coverage determination or legal PASS/FAIL is generated.
- The legal catalog and source registry remain research-only and human-review-only; the current catalog covers 18 states (TX, FL, CA, NY, NC, GA, IL, OH, PA, WA, NJ, VA, TN, CO, AZ, MI, MA and MD).
- No live Firebase rules are deployed by this change.
- No Cloudflare, R2, billing, customer document storage or production configuration is changed.

## Adding another state later

Update all of these together and test them:
1. `ALLOWED_STATES` in `js/cloud/schema.js`.
2. The project state enum in `firebase-blueprint.json`.
3. Both project and analysis-summary state allowlists in `firestore.rules`.
4. The state selector in `index.html`.
5. Unit/schema tests and Firebase emulator tests.
6. Legal source registry and research catalog only after the state's official sources have been reviewed.

A state appearing in the project selector means only that the application can record that project location. It does not mean SubProof has complete or activated legal rules for that state.
