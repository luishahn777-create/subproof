// M4.2 — Provider-Neutral Private Document Storage Adapter Contract.
// Defines the required adapter interface and a fail-closed disabled adapter.
// No storage provider is connected here, and NO fake upload/download behavior exists.

import {
  MAX_DOWNLOAD_CAPABILITY_TTL_SECONDS,
  MAX_UPLOAD_INTENT_TTL_SECONDS,
  evaluateStorageReadiness
} from './document-policy.js';

export const REQUIRED_ADAPTER_METHODS = Object.freeze([
  'createUploadIntent',
  'finalizeUpload',
  'authorizeDownload',
  'deleteDocument'
]);

const FORBIDDEN_CLIENT_SECRET_KEYS = new Set([
  'secretaccesskey',
  'r2apitoken',
  'serviceaccountkey',
  'privatekey',
  'awssecretaccesskey',
  'clientsecret'
]);

const PUBLIC_BUCKET_HOST_RE = /(?:^|\.)r2\.dev$/i;

export class StorageNotConfiguredError extends Error {
  constructor(message = 'Private cloud document storage is not enabled. Original PDFs remain local to your browser.') {
    super(message);
    this.name = 'StorageNotConfiguredError';
    this.code = 'storage_not_configured';
    this.httpStatus = 503;
  }
}

export function validateStorageProviderConfig(cfg) {
  const errors = [];
  if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) {
    return { ok: false, errors: ['Storage provider configuration must be an object.'] };
  }
  for (const key of Object.keys(cfg)) {
    if (FORBIDDEN_CLIENT_SECRET_KEYS.has(key.toLowerCase())) {
      errors.push(`Secret field "${key}" must never appear in client/app configuration.`);
    }
  }
  if (cfg.publicUrl || cfg.publicAccess === true || cfg.allowPublicListing === true) {
    errors.push('Public bucket access, public URLs, and directory listing are prohibited.');
  }
  if (typeof cfg.endpoint === 'string' && cfg.endpoint.trim()) {
    try {
      const parsed = new URL(cfg.endpoint);
      if (parsed.protocol !== 'https:') errors.push('Storage endpoint must use HTTPS.');
      if (PUBLIC_BUCKET_HOST_RE.test(parsed.hostname)) errors.push('Public *.r2.dev development URLs are prohibited.');
    } catch {
      errors.push('Storage endpoint must be a valid HTTPS URL.');
    }
  }
  if (Array.isArray(cfg.corsOrigins) && cfg.corsOrigins.includes('*')) {
    errors.push('Wildcard CORS ("*") is prohibited for private document APIs.');
  }
  if (cfg.uploadIntentTtlSeconds !== undefined && (Number(cfg.uploadIntentTtlSeconds) <= 0 || Number(cfg.uploadIntentTtlSeconds) > MAX_UPLOAD_INTENT_TTL_SECONDS)) {
    errors.push(`uploadIntentTtlSeconds must be between 1 and ${MAX_UPLOAD_INTENT_TTL_SECONDS}.`);
  }
  if (cfg.downloadCapabilityTtlSeconds !== undefined && (Number(cfg.downloadCapabilityTtlSeconds) <= 0 || Number(cfg.downloadCapabilityTtlSeconds) > MAX_DOWNLOAD_CAPABILITY_TTL_SECONDS)) {
    errors.push(`downloadCapabilityTtlSeconds must be between 1 and ${MAX_DOWNLOAD_CAPABILITY_TTL_SECONDS}.`);
  }
  if (cfg.provider && cfg.provider !== 'none' && cfg.billingGateApproved !== true) {
    errors.push('Provider activation requires explicit owner confirmation of the billing/subscription gate.');
  }
  if (cfg.provider && cfg.provider !== 'none' && cfg.privateBucketProvisioned !== true) {
    errors.push('Provider activation requires a provisioned private bucket.');
  }
  if (cfg.provider && cfg.provider !== 'none' && cfg.stagingSyntheticTestsPassed !== true) {
    errors.push('Provider activation requires passing synthetic-only staging integration tests.');
  }
  return { ok: errors.length === 0, errors };
}

export function assertValidStorageAdapter(adapter) {
  if (!adapter || typeof adapter !== 'object') {
    throw new Error('Storage adapter must be an object.');
  }
  if (typeof adapter.providerId !== 'string' || !adapter.providerId.trim()) {
    throw new Error('Storage adapter must expose a non-empty providerId.');
  }
  if (typeof adapter.isConfigured !== 'boolean') {
    throw new Error('Storage adapter must expose a boolean isConfigured flag.');
  }
  for (const method of REQUIRED_ADAPTER_METHODS) {
    if (typeof adapter[method] !== 'function') {
      throw new Error(`Storage adapter is missing required method "${method}".`);
    }
  }
  return adapter;
}

export function createDisabledStorageAdapter() {
  const fail = async () => {
    throw new StorageNotConfiguredError();
  };
  return Object.freeze({
    providerId: 'none',
    isConfigured: false,
    getReadiness() {
      return evaluateStorageReadiness({});
    },
    createUploadIntent: fail,
    finalizeUpload: fail,
    authorizeDownload: fail,
    deleteDocument: fail
  });
}

export const defaultDocumentStorageAdapter = createDisabledStorageAdapter();
