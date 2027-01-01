import { MAX_PDF_BYTES, validatePdfSize, hasPdfSignature } from './pdf-core.js';

const ALLOWED_PDF_MIME_TYPES = new Set(['application/pdf', 'application/x-pdf']);

export function sanitizePdfFilename(value) {
  const raw = typeof value === 'string' ? value : '';
  const leaf = raw.split(/[\\/]/).pop() || 'document.pdf';
  const clean = leaf
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[<>:"|?*]/g, '_')
    .trim()
    .replace(/\.{2,}/g, '.')
    .slice(0, 160);
  return clean || 'document.pdf';
}

export function validatePdfFileMetadata(file, maxBytes = MAX_PDF_BYTES) {
  if (!file || typeof file !== 'object') {
    return { ok: false, code: 'missing_file', error: 'Select a PDF file.' };
  }
  const sizeCheck = validatePdfSize(Number(file.size), maxBytes);
  if (!sizeCheck.ok) return sizeCheck;
  const name = sanitizePdfFilename(file.name);
  if (!/\.pdf$/i.test(name)) {
    return { ok: false, code: 'invalid_extension', error: 'Only PDF files are accepted.' };
  }
  const mime = typeof file.type === 'string' ? file.type.trim().toLowerCase() : '';
  if (mime && !ALLOWED_PDF_MIME_TYPES.has(mime)) {
    return { ok: false, code: 'invalid_mime_type', error: 'The selected file is not identified as a PDF.' };
  }
  return { ok: true, code: null, error: null, safeName: name };
}

export async function validatePdfFile(file, opts = {}) {
  const metadata = validatePdfFileMetadata(file, opts.maxBytes ?? MAX_PDF_BYTES);
  if (!metadata.ok) return metadata;
  if (typeof file.slice !== 'function') {
    return { ok: false, code: 'unreadable_file', error: 'The selected file cannot be inspected.' };
  }
  try {
    const header = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
    if (!hasPdfSignature(header)) {
      return { ok: false, code: 'invalid_pdf_signature', error: 'The selected file does not contain a valid PDF signature.' };
    }
  } catch {
    return { ok: false, code: 'unreadable_file', error: 'The selected file could not be inspected locally.' };
  }
  return { ok: true, code: null, error: null, safeName: metadata.safeName };
}

export async function computeFileSha256(file) {
  if (!file || typeof file.arrayBuffer !== 'function') {
    throw new Error('Selected file cannot be hashed locally.');
  }
  const subtle = globalThis.crypto?.subtle;
  if (!subtle || typeof subtle.digest !== 'function') {
    throw new Error('Web Crypto SHA-256 is unavailable in this environment.');
  }
  const buf = await file.arrayBuffer();
  const digest = new Uint8Array(await subtle.digest('SHA-256', buf));
  return Array.from(digest, b => b.toString(16).padStart(2, '0')).join('');
}
