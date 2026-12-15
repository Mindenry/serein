<script setup lang="ts">
const { data: business } = await useSiteBusiness();
const year = new Date().getFullYear();
</script>

<template>
  <footer class="site-footer">
    <div class="wrap">
      <div class="footer-grid">
        <div>
          <div class="footer-brand">SEREIN</div>
          <p style="margin-top: 18px; font-size: 13.5px; line-height: 1.75; color: #b9bdb3; max-width: 34ch">
            A quiet corner of Bangkok for considered skin and body rituals — and a small collection of formulas to carry the calm home.
          </p>
        </div>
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
            <p style="margin-top: 8px">{{ business?.settings?.storeHours ?? 'Monday–Sunday · 10:00–20:00' }}</p>
            <p style="margin-top: 8px">
              <a :href="`mailto:${business?.email ?? 'hello@serein.example'}`" style="text-decoration: underline; text-underline-offset: 3px">{{ business?.email ?? 'hello@serein.example' }}</a><br />
              {{ business?.phone ?? '+66 00 000 0000' }}
            </p>
          </div>
        </div>
      </div>
      <div class="footer-bottom">
        <span>© {{ year }} SEREIN Studio. All rights reserved.</span>
        <span class="footer-demo-note">Demonstration build · payments are sandbox only · all data is synthetic</span>
      </div>
    </div>
  </footer>
</template>
