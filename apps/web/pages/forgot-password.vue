<script setup lang="ts">
import type { PasswordResetRequestResponse } from '@serein/types';

definePageMeta({ layout: 'auth', middleware: 'guest' });

const api = useApi();

const email = ref('');
const error = ref('');
const submitting = ref(false);
const sent = ref(false);
const demoPath = ref<string | null>(null);

function relative(url: string): string {
  const parsed = new URL(url);
  return parsed.pathname + parsed.search;
}

async function submit(): Promise<void> {
  error.value = '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) {
    error.value = 'Enter a valid email address.';
    return;
  }
  submitting.value = true;
  try {
    const res = await api.post<PasswordResetRequestResponse>('/auth/forgot-password', { email: email.value.trim() });
    sent.value = true;
    demoPath.value = res.demoUrl ? relative(res.demoUrl) : null;
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'We could not send the reset link. Please try again.';
  } finally {
    submitting.value = false;
  }
}

useHead({ title: 'Forgot password' });
</script>

<template>
  <div class="auth-shell">
    <div class="auth-visual" data-reveal>
      <img src="/images/site/story.jpg" alt="Botanicals and warm towels at SEREIN" width="1000" height="1250" />
      <div class="auth-visual-copy">
        <blockquote>“Every quiet return begins with a small key.”</blockquote>
        <span>SEREIN Studio · Bangkok</span>
      </div>
    </div>
    <div class="auth-form-wrap">
      <div class="auth-form">
        <span class="eyebrow">Account recovery</span>
        <h1>Forgot your password?</h1>

        <template v-if="!sent">
          <p>Enter the email you signed up with. We will send a single-use link to choose a new password.</p>
          <form class="form-stack" novalidate @submit.prevent="submit">
            <p v-if="error" class="form-error" role="alert">{{ error }}</p>
            <div class="field">
              <label class="label" for="forgot-email">Email</label>
              <input id="forgot-email" v-model="email" class="input" type="email" autocomplete="email" placeholder="you@example.com" required />
            </div>
            <button type="submit" class="btn btn-primary btn-lg btn-block" :disabled="submitting">
              <span v-if="submitting" class="spinner light" style="width: 15px; height: 15px" />
              {{ submitting ? 'Sending…' : 'Send reset link' }}
            </button>
          </form>
        </template>

        <template v-else>
          <div class="notice success" role="status">
            If an account exists for <strong>{{ email.trim() }}</strong>, a reset link is on its way. The link expires in 30 minutes and can be used once.
          </div>
          <div v-if="demoPath" class="notice" style="display: grid; gap: 12px">
            <span>Email delivery is not set up in this demo build, so the link is shown here instead of being emailed.</span>
            <NuxtLink :to="demoPath" class="btn btn-primary" style="justify-self: start">Open reset link</NuxtLink>
          </div>
        </template>

        <p class="auth-switch">
          Remembered your password?
          <NuxtLink to="/login">Back to sign in</NuxtLink>
        </p>
      </div>
    </div>
  </div>
</template>
