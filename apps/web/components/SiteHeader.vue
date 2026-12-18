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

const scrolled = ref(false);
function onScroll(): void {
  scrolled.value = window.scrollY > 8;
}

const paletteOpen = ref(false);
const paletteTrigger = ref<HTMLElement | null>(null);
function openPalette(): void {
  paletteOpen.value = true;
}
function closePalette(): void {
  paletteOpen.value = false;
  paletteTrigger.value?.focus();
}
function onGlobalKeydown(event: KeyboardEvent): void {
  if (!event.metaKey && !event.ctrlKey) return;
  if (event.key.toLowerCase() !== 'k') return;
  const target = event.target as HTMLElement | null;
  const typing = Boolean(target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable));
  event.preventDefault();
  if (paletteOpen.value) closePalette();
  else if (!typing) openPalette();
}

watch(
  () => route.fullPath,
  () => {
    mobileOpen.value = false;
  },
);
watch(mobileOpen, (open) => {
  if (import.meta.client) document.body.style.overflow = open ? 'hidden' : '';
});
onMounted(() => {
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('keydown', onGlobalKeydown);
});
onBeforeUnmount(() => {
  if (import.meta.client) document.body.style.overflow = '';
  window.removeEventListener('scroll', onScroll);
  window.removeEventListener('keydown', onGlobalKeydown);
});

function isActive(to: string): boolean {
  if (to === '/') return route.path === '/';
  return route.path === to || route.path.startsWith(`${to}/`);
}
</script>

<template>
  <div v-if="business?.settings?.announcement" class="announcement">{{ business.settings.announcement }}</div>
  <header class="site-header" :class="{ 'is-scrolled': scrolled }">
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
        <button ref="paletteTrigger" type="button" class="icon-btn palette-trigger" aria-label="Search" title="Search (Ctrl K)" @click="openPalette">
          <UiIcon name="search" :size="19" />
        </button>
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

  <SearchPalette :open="paletteOpen" @close="closePalette" />
</template>

<style scoped>
.mobile-nav-enter-active,
.mobile-nav-leave-active {
  transition: opacity var(--dur-2) var(--ease-out);
}
.mobile-nav-enter-from,
.mobile-nav-leave-to {
  opacity: 0;
}
.mobile-nav-enter-active .mobile-nav-links a {
  animation: nav-item-rise var(--dur-3) var(--ease-out) both;
}
.mobile-nav-enter-active .mobile-nav-links a:nth-child(1) {
  animation-delay: 60ms;
}
.mobile-nav-enter-active .mobile-nav-links a:nth-child(2) {
  animation-delay: 110ms;
}
.mobile-nav-enter-active .mobile-nav-links a:nth-child(3) {
  animation-delay: 160ms;
}
.mobile-nav-enter-active .mobile-nav-links a:nth-child(4) {
  animation-delay: 210ms;
}
.mobile-nav-enter-active .mobile-nav-links a:nth-child(5) {
  animation-delay: 260ms;
}
.mobile-nav-enter-active .mobile-nav-links a:nth-child(6) {
  animation-delay: 310ms;
}
.mobile-nav-enter-active .mobile-nav-links a:nth-child(7) {
  animation-delay: 360ms;
}
.mobile-nav-enter-active .mobile-nav-links a:nth-child(8) {
  animation-delay: 410ms;
}
.mobile-nav-enter-active .mobile-nav-actions {
  animation: nav-item-rise var(--dur-3) 380ms var(--ease-out) both;
}

@keyframes nav-item-rise {
  from {
    opacity: 0;
    transform: translateY(14px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
</style>
