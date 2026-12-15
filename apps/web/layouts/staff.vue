<script setup lang="ts">
const auth = useAuth();
const fmt = useFormat();

async function signOut(): Promise<void> {
  await auth.logout();
  await navigateTo('/login');
}

useHead({ title: 'Staff studio' });
</script>

<template>
  <div class="staff-shell">
    <a href="#staff-content" class="skip-link">Skip to content</a>
    <header class="staff-topbar">
      <div class="flex items-center gap-16">
        <span class="brand">SEREIN<small style="display: block; font-family: var(--sans); font-size: 8px; letter-spacing: 0.24em; text-transform: uppercase; margin-top: 4px">Staff studio</small></span>
      </div>
      <div class="staff-top-actions">
        <NotificationBell />
        <span class="user-avatar" :title="auth.user.value?.fullName">{{ fmt.initials(auth.user.value?.fullName) }}</span>
        <span style="font-size: 12.5px; color: #dfe5dc" class="staff-name">{{ auth.user.value?.fullName }}</span>
        <button type="button" class="btn btn-sm btn-outline-light" @click="signOut">
          <UiIcon name="logout" :size="15" /> Sign out
        </button>
      </div>
    </header>
    <main id="staff-content" class="staff-main" tabindex="-1">
      <slot />
    </main>
  </div>
</template>

<style scoped>
@media (max-width: 720px) {
  .staff-name {
    display: none;
  }
}
</style>
