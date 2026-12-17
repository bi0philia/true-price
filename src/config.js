/**
 * True Price — Public API Proxy Configuration
 *
 * After deploying `worker/` to Cloudflare Workers, set DEFAULT_PROXY_URL
 * to your Worker URL (e.g. 'https://true-price-proxy.your-name.workers.dev').
 * Leave empty ('') to use same-origin `/api/*` when running local `node server.mjs`.
 */
export const DEFAULT_PROXY_URL = 'https://true-price-proxy.gh-knou.workers.dev';

const STORAGE_KEY = 'true_price_proxy_url';

export function getActiveProxyUrl() {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved && saved.trim()) return saved.trim().replace(/\/+$/, '');
  } catch {
    // Ignore storage access errors
  }
  return DEFAULT_PROXY_URL.trim().replace(/\/+$/, '');
}

export function setCustomProxyUrl(url) {
  const clean = String(url || '').trim().replace(/\/+$/, '');
  try {
    if (clean) {
      window.localStorage.setItem(STORAGE_KEY, clean);
    } else {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Ignore storage access errors
  }
  return clean;
}
