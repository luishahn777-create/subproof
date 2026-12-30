import assert from 'node:assert/strict';
import {
  sanitizePdfFilename,
  validatePdfFileMetadata,
  validatePdfFile
} from '../js/io/file-security.js';

function fakeFile({ name = 'certificate.pdf', type = 'application/pdf', bytes = [37, 80, 68, 70, 45, 49], size } = {}) {
  const payload = new Uint8Array(bytes);
  return {
    name, type, size: size ?? payload.length,
    slice(start, end) {
      const part = payload.slice(start, end);
      return { arrayBuffer: async () => part.buffer.slice(part.byteOffset, part.byteOffset + part.byteLength) };
    }
  };
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log('PASS ' + name);
}

await test('filename display strips paths and control characters', () => {
  assert.equal(sanitizePdfFilename('../../private/certificate.pdf'), 'certificate.pdf');
  assert.equal(sanitizePdfFilename('bad\u0000name.pdf'), 'badname.pdf');
  assert.equal(sanitizePdfFilename(''), 'document.pdf');
});

await test('metadata accepts PDF MIME and an empty browser MIME type', () => {
  assert.equal(validatePdfFileMetadata(fakeFile()).ok, true);
  assert.equal(validatePdfFileMetadata(fakeFile({ type: '' })).ok, true);
});

await test('metadata rejects non-PDF extension and MIME', () => {
  assert.equal(validatePdfFileMetadata(fakeFile({ name: 'certificate.txt' })).code, 'invalid_extension');
  assert.equal(validatePdfFileMetadata(fakeFile({ type: 'text/plain' })).code, 'invalid_mime_type');
});

await test('metadata enforces non-empty and 15 MB size limits', () => {
  assert.equal(validatePdfFileMetadata(fakeFile({ size: 0 })).code, 'empty_file');
  assert.equal(validatePdfFileMetadata(fakeFile({ size: 15 * 1024 * 1024 + 1 })).code, 'file_too_large');
});

await test('file inspection accepts a PDF signature within first 1024 bytes', async () => {
  assert.equal((await validatePdfFile(fakeFile())).ok, true);
  const bytes = new Array(1024).fill(0);
  bytes.splice(200, 5, 37, 80, 68, 70, 45);
  assert.equal((await validatePdfFile(fakeFile({ bytes }))).ok, true);
});

await test('file inspection rejects a renamed non-PDF file', async () => {
  const result = await validatePdfFile(fakeFile({ bytes: [80, 75, 3, 4] }));
  assert.equal(result.code, 'invalid_pdf_signature');
});

console.log(`File security tests: ${passed} passed, 0 failed`);
