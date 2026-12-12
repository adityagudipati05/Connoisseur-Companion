export const API_BASE = (import.meta?.env?.VITE_API_BASE || '').replace(/\/+$/, '');

export function apiUrl(path) {
  if (!path) return API_BASE;
  if (/^https?:\/\//i.test(path)) return path;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE}${normalized}`;
}

export function mediaUrl(path) {
  if (!path) return null;
  return apiUrl(path);
}

export class ApiError extends Error {
  constructor(status, code, message, details = null) {
    super(message || 'API request failed');
    this.name = 'ApiError';
    this.status = status;
    this.code = code || 'unknown_error';
    this.details = details;
  }
}

export async function parseErrorResponse(res) {
  let payload = null;
  const text = await res.text().catch(() => '');
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = { raw: text };
    }
  }
  if (payload && payload.error && typeof payload.error === 'object') {
    return new ApiError(
      res.status,
      payload.error.code || `http_${res.status}`,
      payload.error.message || res.statusText || `Request failed (${res.status})`,
      payload.error.details ?? null
    );
  }
  const fallbackMsg =
    res.status >= 500
      ? `Backend server unreachable or returned HTTP ${res.status}. Verify uvicorn is running on port 8000.`
      : payload?.detail || payload?.message || res.statusText || `Request failed (${res.status})`;

  return new ApiError(
    res.status,
    res.status >= 500 && !payload?.raw ? 'backend_unreachable' : `http_${res.status}`,
    fallbackMsg,
    payload
  );
}

export async function apiFetch(path, options = {}) {
  const { body, headers: customHeaders, ...rest } = options;
  const headers = {
    Accept: 'application/json',
    ...customHeaders,
  };

  let preparedBody = body;
  if (
    body !== undefined &&
    body !== null &&
    !(body instanceof FormData) &&
    !(body instanceof Blob) &&
    typeof body !== 'string'
  ) {
    headers['Content-Type'] = headers['Content-Type'] || 'application/json';
    preparedBody = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(apiUrl(path), {
      ...rest,
      headers,
      body: preparedBody,
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new ApiError(
      0,
      'network_error',
      'Unable to reach the backend server. Verify it is running on port 8000.',
      { cause: err?.message || String(err) }
    );
  }

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  if (res.status === 204) {
    return null;
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return res.json();
  }
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export function buildQueryString(params = {}) {
  const sp = new URLSearchParams();
  for (const [key, val] of Object.entries(params)) {
    if (val === undefined || val === null || val === '') continue;
    sp.set(key, String(val));
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

export const apiGet = (path, params, options = {}) =>
  apiFetch(`${path}${buildQueryString(params)}`, { method: 'GET', ...options });

export const apiPost = (path, body, options = {}) =>
  apiFetch(path, { method: 'POST', body, ...options });

export const apiPatch = (path, body, options = {}) =>
  apiFetch(path, { method: 'PATCH', body, ...options });

export const apiDelete = (path, options = {}) =>
  apiFetch(path, { method: 'DELETE', ...options });
