# SubProof — phase 1

Certificate-of-insurance requirement checker. Static site, no backend, no paid services.

## Status
Engine, UI and three test tiers written. **Nothing executed.** No commit, no CI run, no deployment.

## Run
    npm run serve      → http://localhost:4173

## Tests
- A  node tests/unit.mjs            synthetic text
- B  npm run test:parser            real PDF bytes, needs tests/pdfs/*.pdf
- C  open /tests/run.html           browser upload path

## PDF sources
- https://www.insureon.com/-/media/pdf-downloads/sample-acord-certificate-of-liability-insurance.pdf
- https://fittsandgoodwin.com/wp-content/uploads/2021/12/Subcontractor-Insurance-Sample.pdf
- https://moval.org/departments/media/pdf/SampleInsuranceCertsEndorsements.pdf

## Not built
OCR, auth, database, billing, dashboard, report export.
