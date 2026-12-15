import type { AuthUser } from '@serein/types';

export default defineNuxtPlugin(async () => {
  const auth = useAuth();
  if (import.meta.client && auth.user.value) return;

  const requestFetch = useRequestFetch();
  const base = String(useRuntimeConfig().public.apiBase ?? '/api/v1');

  try {
    const me = await requestFetch<AuthUser>(`${base}/auth/me`);
    auth.user.value = me;
    return;
  } catch {
    // Not signed in, or the short-lived access cookie expired. Try refresh below.
  }

  const csrf = useCookie<string | null>('serein_csrf').value;
  if (!csrf || !import.meta.server) {
    auth.user.value = null;
    return;
  }
  try {
    const cookieHeader = useRequestHeaders(['cookie']).cookie ?? '';
    const response = await $fetch.raw<{ user: AuthUser }>(`${base}/auth/refresh`, {
      method: 'POST',
      headers: { cookie: cookieHeader, 'x-csrf-token': csrf },
    });
    // Forward rotated auth cookies from the API through the Nuxt SSR response to the browser.
    const event = useRequestEvent();
    const cookies = response.headers.getSetCookie?.() ?? [];
    if (event) {
      for (const cookie of cookies) appendResponseHeader(event, 'set-cookie', cookie);
    }
    auth.user.value = (response._data as { user: AuthUser } | undefined)?.user ?? null;
  } catch {
    auth.user.value = null;
  }
});
