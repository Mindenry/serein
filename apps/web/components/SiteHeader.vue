<script setup lang="ts">
const route = useRoute();
const auth = useAuth();
const cart = useCart();
const { data: business } = await useSiteBusiness();
const mobileOpen = ref(false);

const links = [
  { label: 'Shop', to: '/shop' },
  { label: 'Treatments', to: '/services' },
  { label: 'Booking', to: '/booking' },
  { label: 'About', to: '/about' },
  { label: 'Visit', to: '/contact' },
];

const accountLink = computed(() => (auth.isAuthenticated.value ? homeForRole(auth.role.value) : '/login'));
const accountLabel = computed(() => (auth.isAuthenticated.value ? 'Your account' : 'Sign in'));

watch(
  () => route.fullPath,
  () => {
    mobileOpen.value = false;
  },
);
watch(mobileOpen, (open) => {
  if (import.meta.client) document.body.style.overflow = open ? 'hidden' : '';
});
onBeforeUnmount(() => {
  if (import.meta.client) document.body.style.overflow = '';
});

function isActive(to: string): boolean {
  if (to === '/') return route.path === '/';
  return route.path === to || route.path.startsWith(`${to}/`);
}
</script>

<template>
  <div v-if="business?.settings?.announcement" class="announcement">{{ business.settings.announcement }}</div>
  <header class="site-header">
    <div class="wrap site-header-inner">
      <NuxtLink to="/" class="brand">
        SEREIN
        <small>Beauty &amp; Wellness</small>
      </NuxtLink>

      <nav class="site-nav" aria-label="Primary">
        <NuxtLink v-for="link in links" :key="link.to" :to="link.to" :class="{ active: isActive(link.to) }">
          {{ link.label }}
        </NuxtLink>
      </nav>

      <div class="header-actions">
        <NuxtLink to="/booking" class="btn btn-lime btn-sm header-book">Book a visit</NuxtLink>
        <NuxtLink :to="accountLink" class="icon-btn desktop-account" :aria-label="accountLabel" :title="accountLabel">
          <UiIcon name="user" :size="19" />
        </NuxtLink>
        <NuxtLink to="/cart" class="icon-btn" :aria-label="`Shopping bag, ${cart.itemCount.value} item${cart.itemCount.value === 1 ? '' : 's'}`" title="Shopping bag">
          <UiIcon name="bag" :size="19" />
          <span v-if="cart.itemCount.value > 0" class="cart-count">{{ cart.itemCount.value > 99 ? '99+' : cart.itemCount.value }}</span>
        </NuxtLink>
        <button type="button" class="icon-btn menu-toggle" aria-label="Open menu" :aria-expanded="mobileOpen" aria-controls="mobile-nav" @click="mobileOpen = true">
          <UiIcon name="menu" :size="21" />
        </button>
      </div>
    </div>
  </header>

  <Teleport to="body">
    <Transition name="mobile-nav">
      <div v-if="mobileOpen" id="mobile-nav" class="mobile-nav" role="dialog" aria-modal="true" aria-label="Site menu">
        <div class="mobile-nav-head">
          <span class="brand">SEREIN</span>
          <button type="button" class="icon-btn" aria-label="Close menu" @click="mobileOpen = false">
            <UiIcon name="close" :size="22" />
          </button>
        </div>
        <nav class="mobile-nav-links" aria-label="Mobile">
          <NuxtLink to="/">Home</NuxtLink>
          <NuxtLink v-for="link in links" :key="link.to" :to="link.to">{{ link.label }}</NuxtLink>
          <NuxtLink to="/promotions">Offers</NuxtLink>
        </nav>
        <div class="mobile-nav-actions">
          <NuxtLink :to="accountLink" class="btn btn-outline-light btn-block">{{ accountLabel }}</NuxtLink>
          <NuxtLink to="/booking" class="btn btn-lime btn-block">Book a treatment</NuxtLink>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.mobile-nav-enter-active,
.mobile-nav-leave-active {
  transition: opacity 0.2s ease;
}
.mobile-nav-enter-from,
.mobile-nav-leave-to {
  opacity: 0;
}
</style>
