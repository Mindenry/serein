/**
 * Reveal-on-scroll.
 *
 * Contract:
 * - `[data-reveal]` on an element reveals it when it enters the viewport.
 * - `[data-stagger]` on a container reveals each of its children with an
 *   80ms step (capped at 400ms); the plugin tags children with data-reveal.
 *
 * Only elements below the fold on first sight get the hidden state, so SSR
 * content never blinks and the page still works without JavaScript.
 * A MutationObserver keeps covering content added later (v-if, filters).
 *
 * Timing: Nuxt hydrates the async page inside <Suspense>, which resolves
 * AFTER app:mounted. Scanning earlier mutates DOM that Vue is about to
 * hydrate and produces class-mismatch warnings, so the first scan waits for
 * `app:suspense:resolve`; later navigations are covered by `page:finish`.
 */
export default defineNuxtPlugin((nuxtApp) => {
  const DIRECT = '[data-reveal]';
  const STEPPED = '[data-stagger]';
  const STEP_MS = 80;
  const STEP_CAP = 400;

  let observer: IntersectionObserver | null = null;
  let watching = false;
  let queued = false;
  const seen = new WeakSet<Element>();

  const onIntersect: IntersectionObserverCallback = (entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('is-visible');
      observer?.unobserve(entry.target);
    }
  };

  const getObserver = (): IntersectionObserver => {
    if (!observer) {
      observer = new IntersectionObserver(onIntersect, {
        rootMargin: '0px 0px -8% 0px',
        threshold: 0.05,
      });
    }
    return observer;
  };

  const track = (el: Element, delay: number) => {
    if (seen.has(el)) return;
    seen.add(el);
    if (delay > 0 && el instanceof HTMLElement) el.style.setProperty('--reveal-delay', `${delay}ms`);

    const rect = el.getBoundingClientRect();
    const inView = rect.top < window.innerHeight && rect.bottom > 0;
    if (inView) return; // Already on screen: leave it visible, no animation.

    el.classList.add('reveal-pending');
    getObserver().observe(el);
  };

  const trackStagger = (group: Element) => {
    Array.from(group.children).forEach((child, index) => {
      if (!child.hasAttribute('data-reveal')) child.setAttribute('data-reveal', '');
      track(child, Math.min(index * STEP_MS, STEP_CAP));
    });
  };

  const scan = (root: ParentNode) => {
    root.querySelectorAll<HTMLElement>(DIRECT).forEach((el) => track(el, 0));
    root.querySelectorAll<HTMLElement>(STEPPED).forEach(trackStagger);
  };

  const startWatching = () => {
    if (watching) return;
    watching = true;

    // Content added later (async lists, v-if, filter results).
    const mutations = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node.nodeType !== Node.ELEMENT_NODE) continue;
          const el = node as HTMLElement;
          if (el.matches(DIRECT)) track(el, 0);
          if (el.matches(STEPPED)) trackStagger(el);
          scan(el);
        }
      }
    });
    mutations.observe(document.body, { childList: true, subtree: true });
  };

  const scheduleScan = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      scan(document);
      startWatching();
    });
  };

  nuxtApp.hook('app:suspense:resolve', scheduleScan);
  nuxtApp.hook('page:finish', scheduleScan);
});
