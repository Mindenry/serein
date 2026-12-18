<script setup lang="ts">
definePageMeta({ layout: 'auth', middleware: 'guest' });

const auth = useAuth();
const route = useRoute();
const toast = useToast();

const fullName = ref('');
const email = ref('');
const phone = ref('');
const password = ref('');
const confirmPassword = ref('');
const fieldErrors = reactive<Record<string, string>>({});
const error = ref('');
const submitting = ref(false);
const registered = ref<{ firstName: string; verifyPath: string | null } | null>(null);

function relativeLink(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.pathname + parsed.search;
  } catch {
    return null;
  }
}

const redirect = computed(() => {
  const target = route.query.redirect;
  return typeof target === 'string' && target.startsWith('/') && !target.startsWith('//') ? target : null;
});

function validate(): boolean {
  Object.keys(fieldErrors).forEach((key) => delete fieldErrors[key]);
  if (fullName.value.trim().length < 2) fieldErrors.fullName = 'Enter your full name.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) fieldErrors.email = 'Enter a valid email address.';
  if (password.value.length < 10) fieldErrors.password = 'Use at least 10 characters.';
  else if (!/[a-z]/.test(password.value) || !/[A-Z]/.test(password.value) || !/[0-9]/.test(password.value)) {
    fieldErrors.password = 'Include upper and lower case letters and a number.';
  }
  if (confirmPassword.value !== password.value) fieldErrors.confirmPassword = 'Passwords do not match.';
  if (phone.value.trim() && !/^[0-9+\-() ]{7,20}$/.test(phone.value.trim())) fieldErrors.phone = 'Enter a valid phone number or leave it blank.';
  return Object.keys(fieldErrors).length === 0;
}

async function submit(): Promise<void> {
  error.value = '';
  if (!validate()) return;
  submitting.value = true;
  try {
    const { user, verification } = await auth.register({
      fullName: fullName.value.trim(),
      email: email.value.trim(),
      password: password.value,
      phone: phone.value.trim() || undefined,
    });
    toast.success('Welcome to SEREIN', `Your account is ready, ${user.fullName.split(' ')[0]}.`);
    registered.value = {
      firstName: user.fullName.split(' ')[0] ?? 'there',
      verifyPath: verification?.demoUrl ? relativeLink(verification.demoUrl) : null,
    };
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'We could not create your account.';
  } finally {
    submitting.value = false;
  }
}

useHead({ title: 'Create an account' });
</script>

<template>
  <div class="auth-shell">
    <div class="auth-visual" data-reveal>
      <img src="/images/site/story.jpg" alt="Botanicals and warm towels at SEREIN" width="1000" height="1250" />
      <div class="auth-visual-copy">
        <blockquote>“Begin with one small ritual.”</blockquote>
        <span>Membership · Booking · Order history</span>
      </div>
    </div>
    <div class="auth-form-wrap">
      <div class="auth-form">
        <span class="eyebrow">Join SEREIN</span>
        <h1>Create your account.</h1>

        <template v-if="registered">
          <div class="notice success" role="status">Your account is ready, {{ registered.firstName }}.</div>
          <p>Open the confirmation link sent to your email within 24 hours to confirm your address.</p>
          <div v-if="registered.verifyPath" class="notice" style="display: grid; gap: 12px">
            <span>Email delivery is not set up in this demo build, so the confirmation link is shown here instead of being emailed.</span>
            <NuxtLink :to="registered.verifyPath" class="btn btn-primary" style="justify-self: start">Open confirmation link</NuxtLink>
          </div>
          <NuxtLink :to="redirect ?? '/account'" class="btn btn-outline btn-lg btn-block">Continue to your account</NuxtLink>
        </template>

        <template v-else>
        <p>Book treatments, reserve products, submit payment slips and start earning membership points on completed orders.</p>

        <form class="form-stack" novalidate @submit.prevent="submit">
          <p v-if="error" class="form-error" role="alert">{{ error }}</p>
          <div class="field">
            <label class="label" for="reg-name">Full name <span class="req">*</span></label>
            <input id="reg-name" v-model="fullName" class="input" type="text" autocomplete="name" :aria-invalid="Boolean(fieldErrors.fullName)" aria-describedby="reg-name-err" placeholder="Your name" />
            <span v-if="fieldErrors.fullName" id="reg-name-err" class="error-text">{{ fieldErrors.fullName }}</span>
          </div>
          <div class="field">
            <label class="label" for="reg-email">Email <span class="req">*</span></label>
            <input id="reg-email" v-model="email" class="input" type="email" autocomplete="email" :aria-invalid="Boolean(fieldErrors.email)" aria-describedby="reg-email-err" placeholder="you@example.com" />
            <span v-if="fieldErrors.email" id="reg-email-err" class="error-text">{{ fieldErrors.email }}</span>
          </div>
          <div class="field">
            <label class="label" for="reg-phone">Phone <span class="muted">(optional)</span></label>
            <input id="reg-phone" v-model="phone" class="input" type="tel" autocomplete="tel" :aria-invalid="Boolean(fieldErrors.phone)" aria-describedby="reg-phone-err" placeholder="+66 08 000 0000" />
            <span v-if="fieldErrors.phone" id="reg-phone-err" class="error-text">{{ fieldErrors.phone }}</span>
          </div>
          <div class="form-grid">
            <div class="field">
              <label class="label" for="reg-password">Password <span class="req">*</span></label>
              <input id="reg-password" v-model="password" class="input" type="password" autocomplete="new-password" :aria-invalid="Boolean(fieldErrors.password)" aria-describedby="reg-pass-err reg-pass-hint" placeholder="At least 10 characters" />
              <span v-if="fieldErrors.password" id="reg-pass-err" class="error-text">{{ fieldErrors.password }}</span>
            </div>
            <div class="field">
              <label class="label" for="reg-confirm">Confirm password <span class="req">*</span></label>
              <input id="reg-confirm" v-model="confirmPassword" class="input" type="password" autocomplete="new-password" :aria-invalid="Boolean(fieldErrors.confirmPassword)" aria-describedby="reg-confirm-err" placeholder="Repeat password" />
              <span v-if="fieldErrors.confirmPassword" id="reg-confirm-err" class="error-text">{{ fieldErrors.confirmPassword }}</span>
            </div>
          </div>
          <p id="reg-pass-hint" class="hint">Use at least 10 characters with upper and lower case letters and a number. We never store your password in plain text.</p>
          <button type="submit" class="btn btn-primary btn-lg btn-block" :disabled="submitting">
            <span v-if="submitting" class="spinner light" style="width: 15px; height: 15px" />
            {{ submitting ? 'Creating account…' : 'Create account' }}
          </button>
        </form>

        <p class="auth-switch">
          Already have an account?
          <NuxtLink :to="{ path: '/login', query: redirect ? { redirect } : {} }">Sign in</NuxtLink>
        </p>
        <p class="hint" style="text-align: center; margin-top: 12px">By creating an account you agree to the <NuxtLink to="/policies" style="text-decoration: underline">studio policies</NuxtLink>. This is a demonstration environment — please use fictional details.</p>
        </template>
      </div>
    </div>
  </div>
</template>
