# M6.2 — Nationwide project location metadata

This document records the M6.2 implementation and its boundaries.  
**Project location codes:** all 50 U.S. states plus District of Columbia (51 codes).  
**Legal research catalog (current, after later research milestones):** 18 states — TX, FL, CA, NY, NC, GA, IL, OH, PA, WA, NJ, VA, TN, CO, AZ, MI, MA and MD. M6.2 itself changed project-location metadata only; it did not add legal research or activate rules.

## What this milestone changes

- Project state selection now offers every U.S. state and DC by full name and postal abbreviation.
- The stored value remains the two-letter postal code.
- Shared client schema validation, Firebase blueprint and both Firestore state allowlists use the same 51-code list.
- Unit tests verify every code is accepted and an unsupported value (XX) is rejected.
- Firebase emulator tests verify that a non-researched state (AZ) is valid project metadata, a researched state (VA) is valid analysis-summary metadata, and unsupported code XX is rejected.
- The UI explains that state is location metadata only. The current research catalog covers 18 states, but remains research-only and is not connected to the decision engine.

## What this milestone does not change

- A state selection does **not** load or apply that state's legal rules.
- No automatic statutory compliance verdict, insurance coverage determination or legal PASS/FAIL is generated.
- The legal catalog and source registry remain research-only and human-review-only; the current catalog covers 18 states (TX, FL, CA, NY, NC, GA, IL, OH, PA, WA, NJ, VA, TN, CO, AZ, MI, MA and MD).
- No live Firebase rules are deployed by this change.
- No Cloudflare, R2, billing, customer document storage or production configuration is changed.

## Future update checklist

When adding a state or jurisdiction code:
1. Update `ALLOWED_STATES` in `js/cloud/schema.js`.
2. Update the project state enum in `firebase-blueprint.json`.
3. Update both project and analysis-summary state allowlists in `firestore.rules`.
4. Update the selector in `index.html`.
5. Update unit/schema and Firebase emulator tests.
6. Add legal research sources/rules separately and only after official-source review.

A state appearing in the project selector means only that the application can record that project location. It does not mean SubProof has complete or activated legal rules for that jurisdiction.
