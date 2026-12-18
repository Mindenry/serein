/**
 * Route focus management: after a client-side navigation settles, move focus
 * to the page's main landmark so keyboard and screen-reader users land on the
 * new page instead of staying on the old control. Skipped on first load, on
 * same-path navigations (query-only changes) and while the user is typing.
 */
export default defineNuxtPlugin((nuxtApp) => {
  const route = useRoute();
  let previousPath = route.path;
  let initial = true;

  nuxtApp.hook('page:finish', () => {
    if (initial) {
      initial = false;
      previousPath = route.path;
      return;
    }
    if (route.path === previousPath) return;
    previousPath = route.path;

    window.setTimeout(() => {
      const active = document.activeElement as HTMLElement | null;
      const typing = Boolean(active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable));
      if (typing) return;
      const main = document.querySelector<HTMLElement>('main[tabindex]');
      main?.focus({ preventScroll: true });
    }, 450);
  });
});
