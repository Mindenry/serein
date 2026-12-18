<script setup lang="ts">
const { data: business } = await useSiteBusiness();
const year = new Date().getFullYear();

// Live open/closed status in studio time (Asia/Bangkok). The static hours render
// on the server first, so hydration stays clean and the status upgrades in place.
const statusText = ref(business.value?.settings?.storeHours ?? 'Daily · 10:00–20:00');
const isOpen = ref<boolean | null>(null);

onMounted(() => {
  try {
    const now = new Date();
    const bangkok = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Bangkok' }));
    const hour = bangkok.getHours() + bangkok.getMinutes() / 60;
    const open = hour >= 10 && hour < 20;
    isOpen.value = open;
    statusText.value = open ? 'Open now · closes 20:00' : 'Closed · opens 10:00';
  } catch {
    // Keep the configured hours when the timezone cannot be resolved.
  }
});

function backToTop(): void {
  window.scrollTo(0, 0);
}
</script>

<template>
  <footer class="site-footer">
    <div class="wrap">
      <div class="footer-main">
        <div class="footer-intro">
          <span class="footer-brand-rule" aria-hidden="true" />
          <NuxtLink to="/" class="footer-logo">SEREIN</NuxtLink>
          <p class="footer-tagline">Considered facial, massage and body rituals in Bangkok.</p>
          <p class="footer-status" :class="{ open: isOpen === true, closed: isOpen === false }">
            <span class="footer-status-dot" aria-hidden="true" />
            <span>{{ statusText }}</span>
          </p>
        </div>

        <nav class="footer-col" aria-label="Shop">
          <h4>Shop</h4>
          <ul class="footer-links">
            <li><NuxtLink to="/shop">All products</NuxtLink></li>
            <li><NuxtLink to="/shop?category=skincare">Skincare</NuxtLink></li>
            <li><NuxtLink to="/shop?category=body-care">Body care</NuxtLink></li>
            <li><NuxtLink to="/shop?category=hair-care">Hair care</NuxtLink></li>
            <li><NuxtLink to="/shop?category=fragrance">Fragrance</NuxtLink></li>
            <li><NuxtLink to="/shop?category=wellness">Wellness</NuxtLink></li>
          </ul>
        </nav>

        <nav class="footer-col" aria-label="Studio">
          <h4>Studio</h4>
          <ul class="footer-links">
            <li><NuxtLink to="/services">Treatments</NuxtLink></li>
            <li><NuxtLink to="/booking">Book a visit</NuxtLink></li>
            <li><NuxtLink to="/about">Our story</NuxtLink></li>
            <li><NuxtLink to="/promotions">Offers &amp; rewards</NuxtLink></li>
            <li><NuxtLink to="/locations">Visit the studio</NuxtLink></li>
            <li><NuxtLink to="/policies">Studio policies</NuxtLink></li>
          </ul>
        </nav>

        <div class="footer-col">
          <h4>Visit</h4>
          <address class="footer-address">
            <p>{{ business?.branch?.address ?? business?.address ?? 'Sukhumvit Soi 31, Watthana, Bangkok' }}</p>
            <a :href="`mailto:${business?.email ?? 'hello@serein.example'}`">{{ business?.email ?? 'hello@serein.example' }}</a>
            <a :href="`tel:${(business?.phone ?? '+66 00 000 0000').replace(/\s+/g, '')}`">{{ business?.phone ?? '+66 00 000 0000' }}</a>
          </address>
        </div>
      </div>

      <div class="footer-bottom">
        <span class="footer-copy">© {{ year }} SEREIN Studio. All rights reserved.</span>
        <nav class="footer-legal" aria-label="Legal">
          <NuxtLink to="/policies">Studio policies</NuxtLink>
          <NuxtLink to="/contact">Contact</NuxtLink>
        </nav>
        <span class="footer-demo-note">Demonstration build · payments are sandbox only · all data is synthetic</span>
        <button type="button" class="footer-back" @click="backToTop">
          Back to top <UiIcon name="arrow-up" :size="13" />
        </button>
      </div>
    </div>
  </footer>
</template>
