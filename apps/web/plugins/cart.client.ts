export default defineNuxtPlugin((nuxtApp) => {
  // Hydrate after the initial client render so SSR markup and the first client
  // render match; localStorage is only available in the browser.
  nuxtApp.hook('app:mounted', () => {
    useCart().hydrate();
  });
});
