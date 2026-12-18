/**
 * Registers the service worker in production builds only.
 *
 * In dev the worker is never registered, so HMR and the dev server are
 * untouched. Registration failures (unsupported browser, blocked scope)
 * must not break the app, hence the guard.
 */
export default defineNuxtPlugin(() => {
  // import.meta.env.PROD: the Vite define that actually gets replaced at
  // build time (plain `import.meta.PROD` survives into the bundle as
  // undefined here, which would silently disable registration).
  if (!import.meta.env.PROD) return;
  if (!('serviceWorker' in navigator)) return;

  try {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Registration can fail (insecure context, storage blocked) — ignore.
    });
  } catch {
    // No-op: never let the service worker break the storefront.
  }
});
