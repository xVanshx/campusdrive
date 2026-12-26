'use client';

import { APP_CONFIG } from '@/config/app-config';
import { ApiClientError, apiFetch } from './api';

export type UploadStage = 'uploading' | 'finalizing';

export type UploadOutcome = {
  file: {
    id: string;
    tenantId: string;
    name: string;
    mimeType: string;
    type: 'pdf' | 'png' | 'jpg' | 'docx';
    sizeBytes: number;
    sha256: string;
    currentVersionNumber: number;
    versionCount: number;
  };
  version: { versionNumber: number; sizeBytes: number };
  deduplicated: boolean;
  newVersion: boolean;
  previousVersionNumber: number | null;
  evictedVersionNumber: number | null;
  usage: { usedBytes: number; quotaBytes: number; remainingBytes: number; usagePercent: number };
};

function parseXhrError(status: number, text: string): ApiClientError {
  try {
    const json = JSON.parse(text) as { error?: { code?: string; message?: string; details?: unknown } };
    return new ApiClientError(
      status,
      json.error?.code ?? 'request_failed',
      json.error?.message ?? `The upload failed (${status}). Please try again.`,
      json.error?.details,
    );
  } catch {
    if (status === 413) {
      return new ApiClientError(413, 'payload_too_large', 'The upload was rejected because it is too large for this workspace.');
    }
    return new ApiClientError(status, 'request_failed', `The upload failed (${status}). Please try again.`);
  }
}

/** XHR wrapper so upload progress is real (fetch has no upload progress events). */
function xhrSend(
  method: 'POST' | 'PUT',
  url: string,
  body: XMLHttpRequest['send'] extends (body?: infer B) => void ? B : never,
  headers: Record<string, string>,
  onProgress: (fraction: number) => void,
): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url, true);
    Object.entries(headers).forEach(([key, value]) => xhr.setRequestHeader(key, value));
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total);
    };
    xhr.onload = () => resolve({ status: xhr.status, text: xhr.responseText });
    xhr.onerror = () => reject(new ApiClientError(0, 'network_error', 'Network error while uploading. Check your connection and try again.'));
    xhr.ontimeout = () => reject(new ApiClientError(0, 'timeout', 'The upload timed out. Please try again.'));
    xhr.onabort = () => reject(new ApiClientError(0, 'upload_aborted', 'The upload was cancelled.'));
    xhr.send(body);
  });
}

/**
 * Upload a file to the current workspace.
 *
 * - Files up to 3.5 MB go through POST /api/files as multipart (one request).
 * - Larger files (up to the 15 MB quota) use the direct-to-storage flow:
 *   POST /api/files/upload-url -> PUT to Supabase Storage -> POST /api/files
 *   finalize. This is required on Vercel Hobby, where function request bodies
 *   are capped at 4.5 MB. The server still validates bytes, quota and quota
 *   reservation in both flows.
 */
export async function uploadWithProgress(options: {
  file: File;
  tenantId: string;
  onProgress: (stage: UploadStage, fraction: number) => void;
}): Promise<UploadOutcome> {
  const { file, tenantId, onProgress } = options;

  if (file.size <= APP_CONFIG.directUploadThresholdBytes) {
    const form = new FormData();
    form.set('tenantId', tenantId);
    form.set('file', file);
    onProgress('uploading', 0.02);
    const result = await xhrSend('POST', '/api/files', form, {}, (fraction) => {
      onProgress('uploading', Math.min(0.9, 0.02 + fraction * 0.88));
    });
    onProgress('finalizing', 0.95);
    if (result.status < 200 || result.status >= 300) {
      throw parseXhrError(result.status, result.text);
    }
    try {
      return (JSON.parse(result.text) as { data: UploadOutcome }).data;
    } catch {
      throw new ApiClientError(200, 'invalid_response', 'The server returned an unexpected response. Refresh to check whether the upload succeeded.');
    }
  }

  // --- Direct-to-storage flow -------------------------------------------------
  onProgress('uploading', 0.01);
  const initiate = await apiFetch<{ uploadId: string; uploadUrl: string; path: string }>('/api/files/upload-url', {
    method: 'POST',
    body: {
      tenantId,
      fileName: file.name,
      sizeBytes: file.size,
      mimeType: file.type || 'application/octet-stream',
    },
  });

  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';
  const put = await xhrSend(
    'PUT',
    initiate.uploadUrl,
    file,
    {
      apikey: anonKey,
      Authorization: `Bearer ${anonKey}`,
      'Content-Type': file.type || 'application/octet-stream',
      'x-upsert': 'false',
    },
    (fraction) => onProgress('uploading', Math.min(0.86, 0.02 + fraction * 0.84)),
  );
  if (put.status < 200 || put.status >= 300) {
    throw new ApiClientError(
      put.status,
      'storage_upload_failed',
      'The file could not be uploaded to cloud storage. Check your connection and try again.',
    );
  }

  onProgress('finalizing', 0.9);
  return apiFetch<UploadOutcome>('/api/files', {
    method: 'POST',
    body: { tenantId, fileName: file.name, uploadId: initiate.uploadId },
  });
}
