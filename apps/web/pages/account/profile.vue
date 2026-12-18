<script setup lang="ts">
definePageMeta({ layout: 'account', middleware: 'auth' });

interface ProfileResponse {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  dateOfBirth: string | null;
  marketingOptIn: boolean;
  notes: string | null;
  role: string;
  loyaltyTier: string | null;
  pointsBalance: number;
  memberSince: string;
}
interface ActivityItem {
  id: string;
  action: string;
  entityType: string;
  summary: string | null;
  createdAt: string;
}

const api = useApi();
const auth = useAuth();
const fmt = useFormat();
const toast = useToast();
const confirmDialog = useConfirm();

const { data, pending, error, refresh } = await useAsyncData('account:profile', async () => {
  const [profile, activity] = await Promise.all([api.get<ProfileResponse>('/me/profile'), api.get<ActivityItem[]>('/me/activity')]);
  return { profile, activity };
});

const profileForm = reactive({ fullName: '', phone: '', dateOfBirth: '', marketingOptIn: false, notes: '' });
const profileSaving = ref(false);
const profileError = ref('');
const profileSuccess = ref(false);

const verifySending = ref(false);
const verifyMessage = ref('');
const verifyLink = ref<string | null>(null);

async function resendVerification(): Promise<void> {
  verifyMessage.value = '';
  verifyLink.value = null;
  verifySending.value = true;
  try {
    const res = await api.post<{ ok: boolean; alreadyVerified?: boolean; demoUrl?: string }>('/auth/verify-email/resend', {});
    if (res.alreadyVerified) {
      if (auth.user.value) auth.user.value = { ...auth.user.value, emailVerified: true };
      verifyMessage.value = 'This email is already confirmed.';
    } else if (res.demoUrl) {
      const parsed = new URL(res.demoUrl);
      verifyLink.value = parsed.pathname + parsed.search;
      verifyMessage.value = 'Email delivery is not set up in this demo build, so the confirmation link is shown here.';
    } else {
      verifyMessage.value = 'A new confirmation link is on its way to your inbox.';
    }
  } catch (err) {
    verifyMessage.value = err instanceof Error ? err.message : 'Could not send the confirmation link.';
  } finally {
    verifySending.value = false;
  }
}

watch(
  data,
  (value) => {
    if (!value) return;
    Object.assign(profileForm, {
      fullName: value.profile.fullName,
      phone: value.profile.phone ?? '',
      dateOfBirth: value.profile.dateOfBirth ?? '',
      marketingOptIn: value.profile.marketingOptIn,
      notes: value.profile.notes ?? '',
    });
  },
  { immediate: true },
);

const passwordForm = reactive({ currentPassword: '', newPassword: '', confirmPassword: '' });
const passwordSaving = ref(false);
const passwordError = ref('');

async function saveProfile(): Promise<void> {
  profileError.value = '';
  profileSuccess.value = false;
  if (profileForm.fullName.trim().length < 2) {
    profileError.value = 'Enter your full name.';
    return;
  }
  profileSaving.value = true;
  try {
    const updated = await api.patch<ProfileResponse>('/me/profile', {
      fullName: profileForm.fullName.trim(),
      phone: profileForm.phone.trim(),
      dateOfBirth: profileForm.dateOfBirth || undefined,
      marketingOptIn: profileForm.marketingOptIn,
      notes: profileForm.notes.trim(),
    });
    if (data.value) data.value = { ...data.value, profile: updated };
    if (auth.user.value) auth.user.value = { ...auth.user.value, fullName: updated.fullName, phone: updated.phone };
    profileSuccess.value = true;
    toast.success('Profile updated');
  } catch (err) {
    profileError.value = err instanceof Error ? err.message : 'Could not update your profile.';
  } finally {
    profileSaving.value = false;
  }
}

async function changePassword(): Promise<void> {
  passwordError.value = '';
  if (!passwordForm.currentPassword) {
    passwordError.value = 'Enter your current password.';
    return;
  }
  if (passwordForm.newPassword.length < 10 || !/[a-z]/.test(passwordForm.newPassword) || !/[A-Z]/.test(passwordForm.newPassword) || !/[0-9]/.test(passwordForm.newPassword)) {
    passwordError.value = 'Your new password needs at least 10 characters with upper and lower case letters and a number.';
    return;
  }
  if (passwordForm.newPassword !== passwordForm.confirmPassword) {
    passwordError.value = 'The new passwords do not match.';
    return;
  }
  passwordSaving.value = true;
  try {
    await api.post('/me/password', { currentPassword: passwordForm.currentPassword, newPassword: passwordForm.newPassword });
    toast.success('Password changed', 'All sessions were signed out. Please sign in with your new password.');
    auth.user.value = null;
    await navigateTo('/login');
  } catch (err) {
    passwordError.value = err instanceof Error ? err.message : 'Could not change your password.';
  } finally {
    passwordSaving.value = false;
  }
}

async function signOutEverywhere(): Promise<void> {
  const ok = await confirmDialog.confirm({
    title: 'Sign out of all devices?',
    message: 'Every active session, including this one, will be revoked. You will need to sign in again.',
    confirmLabel: 'Sign out everywhere',
    tone: 'danger',
  });
  if (!ok) return;
  try {
    await auth.logoutEverywhere();
  } catch {
    auth.user.value = null;
  }
  await navigateTo('/login');
}

async function logoutHere(): Promise<void> {
  await auth.logout();
  await navigateTo('/login');
}

useHead({ title: 'Profile & security' });
</script>

<template>
  <div>
    <div class="account-head">
      <div>
        <span class="eyebrow">Your details</span>
        <h1>Profile &amp; security</h1>
        <p>Keep your contact details current, update your password and review recent account activity.</p>
      </div>
    </div>

    <div v-if="pending && !data" class="loading-block panel"><span class="spinner" /> Loading your profile…</div>
    <div v-else-if="error" class="empty-state panel">
      <h3>We couldn't load your profile.</h3>
      <p>{{ error.message }}</p>
      <button type="button" class="btn btn-primary btn-sm" @click="refresh()">Try again</button>
    </div>

    <template v-else-if="data">
      <div class="review-grid">
        <div class="stack-lg">
          <div v-if="auth.user.value?.emailVerified === false" class="notice" style="display: grid; gap: 10px" role="status">
            <div>
              <strong>Confirm your email address.</strong>
              <p style="margin: 4px 0 0">We sent a confirmation link when you created your account. Confirming helps us reach you about bookings and payment updates.</p>
            </div>
            <div class="flex gap-8 wrap-flex">
              <button type="button" class="btn btn-outline btn-sm" :disabled="verifySending" @click="resendVerification">
                {{ verifySending ? 'Sending…' : 'Send a new link' }}
              </button>
              <NuxtLink v-if="verifyLink" :to="verifyLink" class="btn btn-primary btn-sm">Open confirmation link</NuxtLink>
            </div>
            <p v-if="verifyMessage" class="hint">{{ verifyMessage }}</p>
          </div>
          <section class="list-card" aria-labelledby="profile-title">
            <div class="list-card-head">
              <div>
                <h2 id="profile-title" style="font-size: 28px">Personal details</h2>
                <p class="hint">Signed in as {{ data.profile.email }} · {{ fmt.statusLabel(data.profile.loyaltyTier) }} member</p>
              </div>
            </div>
            <form class="panel-pad form-stack" novalidate @submit.prevent="saveProfile">
              <p v-if="profileError" class="form-error" role="alert">{{ profileError }}</p>
              <p v-if="profileSuccess" class="form-success" role="status"><UiIcon name="check" :size="16" style="flex-shrink: 0; margin-top: 2px" /> Your details have been saved.</p>
              <div class="form-grid">
                <div class="field">
                  <label class="label" for="prof-name">Full name <span class="req">*</span></label>
                  <input id="prof-name" v-model="profileForm.fullName" class="input" type="text" autocomplete="name" />
                </div>
                <div class="field">
                  <label class="label" for="prof-phone">Phone</label>
                  <input id="prof-phone" v-model="profileForm.phone" class="input" type="tel" autocomplete="tel" placeholder="+66 08 000 0000" />
                </div>
                <div class="field">
                  <label class="label" for="prof-email">Email</label>
                  <input id="prof-email" :value="data.profile.email" class="input" type="email" disabled />
                  <span class="hint">Email changes are not available in this release — contact the studio for help.</span>
                </div>
                <div class="field">
                  <label class="label" for="prof-dob">Date of birth <span class="muted">(optional)</span></label>
                  <input id="prof-dob" v-model="profileForm.dateOfBirth" class="input" type="date" />
                </div>
                <div class="field span-2">
                  <label class="label" for="prof-notes">Skin, scent or wellness notes <span class="muted">(optional)</span></label>
                  <textarea id="prof-notes" v-model="profileForm.notes" class="textarea" rows="3" maxlength="500" placeholder="Sensitivities, preferences or anything your practitioner should know." />
                </div>
              </div>
              <label class="check">
                <input v-model="profileForm.marketingOptIn" type="checkbox" />
                <span>I'm happy to receive occasional studio news and offers by email. (Demo builds do not send marketing email.)</span>
              </label>
              <div>
                <button type="submit" class="btn btn-primary" :disabled="profileSaving">{{ profileSaving ? 'Saving…' : 'Save details' }}</button>
              </div>
            </form>
          </section>

          <section class="list-card" aria-labelledby="password-title">
            <div class="list-card-head">
              <div>
                <h2 id="password-title" style="font-size: 28px">Password</h2>
                <p class="hint">Changing your password signs out every device, including this one.</p>
              </div>
            </div>
            <form class="panel-pad form-stack" novalidate @submit.prevent="changePassword">
              <p v-if="passwordError" class="form-error" role="alert">{{ passwordError }}</p>
              <div class="form-grid">
                <div class="field span-2">
                  <label class="label" for="pw-current">Current password</label>
                  <input id="pw-current" v-model="passwordForm.currentPassword" class="input" type="password" autocomplete="current-password" />
                </div>
                <div class="field">
                  <label class="label" for="pw-new">New password</label>
                  <input id="pw-new" v-model="passwordForm.newPassword" class="input" type="password" autocomplete="new-password" placeholder="At least 10 characters" />
                </div>
                <div class="field">
                  <label class="label" for="pw-confirm">Confirm new password</label>
                  <input id="pw-confirm" v-model="passwordForm.confirmPassword" class="input" type="password" autocomplete="new-password" />
                </div>
              </div>
              <p class="hint">Use upper and lower case letters and a number. Passwords are hashed with Argon2id; we can never read them.</p>
              <div>
                <button type="submit" class="btn btn-outline" :disabled="passwordSaving">{{ passwordSaving ? 'Updating…' : 'Change password' }}</button>
              </div>
            </form>
          </section>
        </div>

        <aside class="stack-lg">
          <section class="panel panel-pad" aria-labelledby="security-title">
            <h2 id="security-title" class="serif" style="font-size: 28px; margin-bottom: 8px">Sessions</h2>
            <p class="muted" style="font-size: 15.5px; line-height: 1.7">Sessions use short-lived access cookies and rotating refresh tokens. If you signed in on a shared device, sign out everywhere.</p>
            <div class="stack-sm" style="margin-top: 16px">
              <button type="button" class="btn btn-outline btn-sm btn-block" @click="logoutHere"><UiIcon name="logout" :size="15" /> Sign out on this device</button>
              <button type="button" class="btn btn-ghost btn-sm btn-block" style="color: var(--danger)" @click="signOutEverywhere">Sign out of all devices</button>
            </div>
          </section>

          <section class="list-card" aria-labelledby="activity-title">
            <div class="list-card-head"><h2 id="activity-title" style="font-size: 28px">Recent activity</h2></div>
            <div v-if="data.activity.length === 0" class="empty-state compact"><p>No account activity recorded yet.</p></div>
            <div v-else>
              <div v-for="item in data.activity.slice(0, 12)" :key="item.id" class="list-row">
                <div class="list-row-main">
                  <strong>{{ item.summary || fmt.statusLabel(item.action) }}</strong>
                  <span>{{ fmt.formatDateTime(item.createdAt) }} · {{ item.action }}</span>
                </div>
              </div>
            </div>
          </section>
        </aside>
      </div>
    </template>
  </div>
</template>
