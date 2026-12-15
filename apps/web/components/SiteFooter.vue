<script setup lang="ts">
const { data: business } = await useSiteBusiness();
const year = new Date().getFullYear();
</script>

<template>
  <footer class="site-footer">
    <div class="wrap">
      <div class="footer-top">
        <div class="footer-lead">
          <span class="footer-kicker">SEREIN · Sukhumvit, Bangkok</span>
          <p class="footer-statement">Skin and body rituals, set to the pace of <em>after-rain stillness.</em></p>
          <div class="footer-cta-row">
            <NuxtLink to="/booking" class="btn btn-lime">Book a treatment</NuxtLink>
            <NuxtLink to="/shop" class="btn btn-outline-light">Shop the collection</NuxtLink>
          </div>
        </div>

        <div class="footer-grid">
          <div>
            <h4>Shop</h4>
            <ul class="footer-links">
              <li><NuxtLink to="/shop">All products</NuxtLink></li>
              <li><NuxtLink to="/shop?category=skincare">Skincare</NuxtLink></li>
              <li><NuxtLink to="/shop?category=body-care">Body care</NuxtLink></li>
              <li><NuxtLink to="/shop?category=hair-care">Hair care</NuxtLink></li>
              <li><NuxtLink to="/shop?category=fragrance">Fragrance</NuxtLink></li>
              <li><NuxtLink to="/shop?category=wellness">Wellness</NuxtLink></li>
            </ul>
          </div>
          <div>
            <h4>Studio</h4>
            <ul class="footer-links">
              <li><NuxtLink to="/services">Treatments</NuxtLink></li>
              <li><NuxtLink to="/booking">Book a visit</NuxtLink></li>
              <li><NuxtLink to="/about">Our story</NuxtLink></li>
              <li><NuxtLink to="/promotions">Offers &amp; rewards</NuxtLink></li>
              <li><NuxtLink to="/locations">Visit the studio</NuxtLink></li>
              <li><NuxtLink to="/policies">Studio policies</NuxtLink></li>
            </ul>
          </div>
          <div class="footer-contact-col">
            <h4>Visit &amp; contact</h4>
            <div class="footer-contact">
              <p>{{ business?.branch?.address ?? business?.address ?? 'Sukhumvit Soi 31, Watthana, Bangkok' }}</p>
              <p>{{ business?.settings?.storeHours ?? 'Monday–Sunday · 10:00–20:00' }}</p>
              <p>
                <a :href="`mailto:${business?.email ?? 'hello@serein.example'}`">{{ business?.email ?? 'hello@serein.example' }}</a>
                <a :href="`tel:${(business?.phone ?? '+66 00 000 0000').replace(/\s+/g, '')}`">{{ business?.phone ?? '+66 00 000 0000' }}</a>
              </p>
            </div>
          </div>
        </div>
      </div>

      <div class="footer-wordmark" aria-hidden="true" />

      <div class="footer-bottom">
        <span>© {{ year }} SEREIN Studio. All rights reserved.</span>
        <span class="footer-demo-note">Demonstration build · payments are sandbox only · all data is synthetic</span>
      </div>
    </div>
  </footer>
</template>
