/**
 * Resilient HTTP fetch wrapper with AbortController timeout (default 12s).
 * Prevents hung mobile PWA requests when switching between Wi-Fi and 4G/5G.
 */
export async function fetchWithTimeout(url, options = {}, timeoutMs = 12000, customFetch = null) {
  const fetcher = customFetch || (typeof fetch !== 'undefined' ? fetch : null);
  if (!fetcher) {
    throw new Error('fetch is not available in this environment');
  }
  const hasAbort = typeof AbortController !== 'undefined';
  const controller = hasAbort && !options.signal ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    return await fetcher(url, {
      ...options,
      ...(controller ? { signal: controller.signal } : {}),
    });
  } finally {
    if (timer) clearTimeout(timer);
  }
}
