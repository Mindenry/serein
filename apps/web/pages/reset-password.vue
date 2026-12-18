<script setup lang="ts">
definePageMeta({ layout: 'auth', middleware: 'guest' });

const api = useApi();
const route = useRoute();

const token = computed(() => (typeof route.query.token === 'string' ? route.query.token : ''));
const password = ref('');
const confirmPassword = ref('');
const fieldError = ref('');
const error = ref('');
const submitting = ref(false);
const done = ref(false);

function validate(): boolean {
  fieldError.value = '';
  if (password.value.length < 10) {
    fieldError.value = 'Use at least 10 characters.';
    return false;
  }
  if (!/[a-z]/.test(password.value) || !/[A-Z]/.test(password.value) || !/[0-9]/.test(password.value)) {
    fieldError.value = 'Include upper and lower case letters and a number.';
    return false;
  }
  if (confirmPassword.value !== password.value) {
    fieldError.value = 'Passwords do not match.';
    return false;
  }
  return true;
}

async function submit(): Promise<void> {
  error.value = '';
  if (!validate()) return;
  submitting.value = true;
  try {
    await api.post('/auth/reset-password', { token: token.value, password: password.value });
    done.value = true;
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'We could not reset your password. Please try again.';
  } finally {
    submitting.value = false;
  }
}

useHead({ title: 'Choose a new password' });
</script>

<template>
  <div class="auth-shell">
    <div class="auth-visual" data-reveal>
      <img src="/images/site/about.jpg" alt="Warm light in a SEREIN treatment room" width="1000" height="1250" />
      <div class="auth-visual-copy">
        <blockquote>“A fresh start, kept quietly yours.”</blockquote>
        <span>SEREIN Studio · Bangkok</span>
      </div>
    </div>
    <div class="auth-form-wrap">
      <div class="auth-form">
        <span class="eyebrow">Account recovery</span>
        <h1>Choose a new password.</h1>

        <template v-if="done">
          <div class="notice success" role="status">
            Your password has been updated. Every other signed-in device has been signed out.
          </div>
          <NuxtLink to="/login" class="btn btn-primary btn-lg btn-block">Sign in with your new password</NuxtLink>
        </template>

        <template v-else-if="!token">
          <div class="notice danger" role="alert">This link is missing its reset token. Request a new one to continue.</div>
          <NuxtLink to="/forgot-password" class="btn btn-primary btn-lg btn-block">Request a new link</NuxtLink>
        </template>

        <template v-else>
          <p>Pick something you have not used before. The link works once and expires 30 minutes after it was sent.</p>
          <form class="form-stack" novalidate @submit.prevent="submit">
            <p v-if="error" class="form-error" role="alert">{{ error }}</p>
            <div class="field">
              <label class="label" for="reset-password">New password</label>
              <input
                id="reset-password"
                v-model="password"
                class="input"
                type="password"
                autocomplete="new-password"
                :aria-invalid="Boolean(fieldError)"
                aria-describedby="reset-pass-err"
                placeholder="At least 10 characters"
              />
            </div>
            <div class="field">
              <label class="label" for="reset-confirm">Confirm password</label>
              <input id="reset-confirm" v-model="confirmPassword" class="input" type="password" autocomplete="new-password" placeholder="Repeat password" />
            </div>
            <p v-if="fieldError" id="reset-pass-err" class="form-error" role="alert">{{ fieldError }}</p>
            <p class="hint">Use at least 10 characters with upper and lower case letters and a number.</p>
            <button type="submit" class="btn btn-primary btn-lg btn-block" :disabled="submitting">
              <span v-if="submitting" class="spinner light" style="width: 15px; height: 15px" />
              {{ submitting ? 'Updating…' : 'Update password' }}
            </button>
          </form>
          <p v-if="error" class="hint" style="text-align: center">
            Still not working? <NuxtLink to="/forgot-password" style="text-decoration: underline">Request a new link</NuxtLink>.
          </p>
        </template>
      </div>
    </div>
  </div>
</template>
