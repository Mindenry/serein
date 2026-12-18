<script setup lang="ts">
definePageMeta({ layout: 'auth' });

const api = useApi();
const auth = useAuth();
const route = useRoute();

const token = computed(() => (typeof route.query.token === 'string' ? route.query.token : ''));
const state = ref<'missing' | 'verifying' | 'done' | 'error'>(token.value ? 'verifying' : 'missing');
const message = ref('');

onMounted(async () => {
  if (!token.value) return;
  state.value = 'verifying';
  try {
    await api.post('/auth/verify-email', { token: token.value });
    state.value = 'done';
    if (auth.user.value) {
      auth.user.value = { ...auth.user.value, emailVerified: true };
    }
  } catch (err) {
    state.value = 'error';
    message.value = err instanceof Error ? err.message : 'This verification link is invalid or has expired.';
  }
});

useHead({ title: 'Verify email' });
</script>

<template>
  <div class="auth-shell">
    <div class="auth-visual" data-reveal>
      <img src="/images/site/story.jpg" alt="Botanicals and warm towels at SEREIN" width="1000" height="1250" />
      <div class="auth-visual-copy">
        <blockquote>“A small confirmation, then the calm begins.”</blockquote>
        <span>SEREIN Studio · Bangkok</span>
      </div>
    </div>
    <div class="auth-form-wrap">
      <div class="auth-form">
        <span class="eyebrow">Email confirmation</span>
        <h1>Confirm your email.</h1>

        <p v-if="state === 'verifying'" class="notice" role="status">
          <span class="spinner" style="width: 15px; height: 15px" /> Checking your link…
        </p>

        <template v-else-if="state === 'done'">
          <div class="notice success" role="status">Your email address is confirmed. Booking reminders and payment updates can reach you now.</div>
          <NuxtLink :to="auth.isAuthenticated.value ? '/account' : '/login'" class="btn btn-primary btn-lg btn-block">
            {{ auth.isAuthenticated.value ? 'Go to your account' : 'Sign in' }}
          </NuxtLink>
        </template>

        <template v-else-if="state === 'error'">
          <div class="notice danger" role="alert">{{ message }}</div>
          <p>Request a fresh link from your profile page once you are signed in, or sign in again to continue.</p>
          <NuxtLink :to="auth.isAuthenticated.value ? '/account/profile' : '/login'" class="btn btn-primary btn-lg btn-block">
            {{ auth.isAuthenticated.value ? 'Open profile' : 'Sign in' }}
          </NuxtLink>
        </template>

        <template v-else>
          <div class="notice">Open the confirmation link from your email to finish verifying this address. Links expire after 24 hours.</div>
          <NuxtLink :to="auth.isAuthenticated.value ? '/account/profile' : '/login'" class="btn btn-primary btn-lg btn-block">
            {{ auth.isAuthenticated.value ? 'Open profile' : 'Sign in' }}
          </NuxtLink>
        </template>
      </div>
    </div>
  </div>
</template>
