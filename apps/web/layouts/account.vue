<script setup lang="ts">
const route = useRoute();
const auth = useAuth();
const links = [
  { label: 'Overview', to: '/account', icon: 'dashboard' },
  { label: 'Appointments', to: '/account/appointments', icon: 'calendar' },
  { label: 'Orders', to: '/account/orders', icon: 'bag' },
  { label: 'Payments', to: '/account/payments', icon: 'payments' },
  { label: 'Membership & rewards', to: '/account/membership', icon: 'membership' },
  { label: 'Addresses', to: '/account/addresses', icon: 'pin' },
  { label: 'Profile & security', to: '/account/profile', icon: 'user' },
  { label: 'Notifications', to: '/account/notifications', icon: 'bell' },
];

function isActive(to: string): boolean {
  if (to === '/account') return route.path === '/account';
  return route.path === to || route.path.startsWith(`${to}/`);
}
</script>

<template>
  <div>
    <a href="#main-content" class="skip-link">Skip to content</a>
    <SiteHeader />
    <div class="wrap account-shell">
      <aside class="account-nav" aria-label="Account navigation">
        <div class="account-nav-head">
          <strong>{{ auth.user.value?.fullName ?? 'Your account' }}</strong>
          <span>{{ auth.user.value?.email }}</span>
        </div>
        <NuxtLink v-for="link in links" :key="link.to" :to="link.to" :class="{ active: isActive(link.to) }">
          <UiIcon :name="link.icon" :size="17" />
          {{ link.label }}
        </NuxtLink>
      </aside>
      <main id="main-content" class="account-main" tabindex="-1">
        <slot />
      </main>
    </div>
    <SiteFooter />
  </div>
</template>
