Local
  npm run serve
  npm run test:unit
  npm install pdfjs-dist && npm run test:parser
  /tests/run.html in a browser

Deploy
  Cloudflare Pages, no build step, output dir = repo root, HTTPS only.
  No environment variables, no paid services.

Fixtures
  mkdir -p tests/pdfs
  curl -sSL -o tests/pdfs/r1-insureon.pdf "<url in README>"
