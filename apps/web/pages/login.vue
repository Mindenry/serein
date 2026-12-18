<script setup lang="ts">
definePageMeta({ layout: 'auth', middleware: 'guest' });

const auth = useAuth();
const route = useRoute();
const toast = useToast();

const email = ref('');
const password = ref('');
const error = ref('');
const submitting = ref(false);

const redirect = computed(() => {
  const target = route.query.redirect;
  return typeof target === 'string' && target.startsWith('/') && !target.startsWith('//') ? target : null;
});

const demoAccounts = [
  { role: 'Owner', email: 'owner@serein.example', password: 'Owner@12345!' },
  { role: 'Manager', email: 'manager@serein.example', password: 'Manager@12345!' },
  { role: 'Receptionist', email: 'reception@serein.example', password: 'Reception@12345!' },
  { role: 'Staff', email: 'narin@serein.example', password: 'Staff@12345!' },
  { role: 'Customer', email: 'customer@serein.example', password: 'Customer@12345!' },
];

function fillDemo(account: { email: string; password: string }): void {
  email.value = account.email;
  password.value = account.password;
  error.value = '';
}

async function submit(): Promise<void> {
  error.value = '';
  if (!email.value.trim() || !password.value) {
    error.value = 'Enter your email and password.';
    return;
  }
  submitting.value = true;
  try {
    const user = await auth.login({ email: email.value.trim(), password: password.value });
    toast.success('Welcome back', `Signed in as ${user.fullName}.`);
    await navigateTo(redirect.value ?? homeForRole(user.role));
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Sign in failed. Please try again.';
  } finally {
    submitting.value = false;
  }
}

useHead({ title: 'Sign in' });
</script>

<template>
  <div class="auth-shell">
    <div class="auth-visual" data-reveal>
      <img src="/images/site/about.jpg" alt="Warm light in a SEREIN treatment room" width="1000" height="1250" />
      <div class="auth-visual-copy">
        <blockquote>“A quiet hour, kept just for you.”</blockquote>
        <span>SEREIN Studio · Bangkok</span>
      </div>
    </div>
    <div class="auth-form-wrap">
      <div class="auth-form">
        <span class="eyebrow">Welcome back</span>
        <h1>Sign in to SEREIN.</h1>
        <p>Manage appointments, track orders, submit payment slips and use your membership rewards.</p>

        <form class="form-stack" novalidate @submit.prevent="submit">
          <p v-if="error" class="form-error" role="alert">{{ error }}</p>
          <div class="field">
            <label class="label" for="login-email">Email</label>
            <input id="login-email" v-model="email" class="input" type="email" autocomplete="email" placeholder="you@example.com" required />
          </div>
          <div class="field">
            <div class="flex between items-center gap-8">
              <label class="label" for="login-password">Password</label>
              <NuxtLink to="/forgot-password" class="btn-link" style="font-size: 12px; min-height: 0">Forgot password?</NuxtLink>
            </div>
            <input id="login-password" v-model="password" class="input" type="password" autocomplete="current-password" placeholder="Your password" required />
          </div>
          <button type="submit" class="btn btn-primary btn-lg btn-block" :disabled="submitting">
            <span v-if="submitting" class="spinner light" style="width: 15px; height: 15px" />
            {{ submitting ? 'Signing in…' : 'Sign in' }}
          </button>
        </form>

        <p class="auth-switch">
          New to SEREIN?
          <NuxtLink :to="{ path: '/register', query: redirect ? { redirect } : {} }">Create an account</NuxtLink>
        </p>

        <div class="demo-box" data-reveal>
          <strong>Demo accounts — no real data</strong>
          <p style="margin-bottom: 8px">Select an account to fill the form, then press Sign in.</p>
          <div style="display: grid; gap: 6px">
            <div v-for="account in demoAccounts" :key="account.email" class="flex between items-center gap-8">
              <span><strong style="display: inline">{{ account.role }}</strong> · <code>{{ account.email }}</code> / <code>{{ account.password }}</code></span>
              <button type="button" class="btn-link" style="min-height: 0; font-size: 12px; flex-shrink: 0" @click="fillDemo(account)">Use</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
