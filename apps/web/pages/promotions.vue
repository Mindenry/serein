<script setup lang="ts">
import type { CouponPublic } from '@serein/types';

const api = useApi();
const fmt = useFormat();
const toast = useToast();
const auth = useAuth();

const { data: promotions, pending, error, refresh } = await useAsyncData('public:promotions', () => api.get<CouponPublic[]>('/public/promotions'));

async function copyCode(code: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(code);
    toast.success('Code copied', `${code} is ready for checkout or booking.`);
  } catch {
    toast.info('Copy this code', code);
  }
}

useHead({ title: 'Offers & promotions' });
useSeoMeta({ description: 'Current SEREIN offers on skincare, fragrance, wellness and studio treatments.' });
</script>

<template>
  <div>
    <section class="page-hero">
      <div class="wrap page-hero-grid" data-reveal>
        <div>
          <nav class="breadcrumbs" aria-label="Breadcrumbs">
            <NuxtLink to="/">Home</NuxtLink><UiIcon name="chevron-right" :size="11" /><span aria-current="page">Offers</span>
          </nav>
          <span class="eyebrow" style="margin-top: 22px">Little luxuries, quietly offered</span>
          <h1>Offers for your next ritual.</h1>
        </div>
        <p class="lead">Apply a code in your bag or at booking. Members can also redeem points for reward credit in their account.</p>
      </div>
    </section>

    <section class="section-tight">
      <div class="wrap">
        <div v-if="pending && !promotions" class="loading-block"><span class="spinner" /> Loading current offers…</div>
        <div v-else-if="error" class="empty-state panel" data-reveal>
          <h3>We couldn't load offers.</h3>
          <p>{{ error.message }}</p>
          <button type="button" class="btn btn-primary btn-sm" @click="refresh()">Try again</button>
        </div>
        <div v-else-if="!promotions || promotions.length === 0" class="empty-state panel" data-reveal>
          <UiIcon name="gift" :size="28" />
          <h3>No public offers right now.</h3>
          <p>There are always points to earn as a member. Sign in to see your rewards.</p>
          <NuxtLink :to="auth.isAuthenticated.value ? '/account/membership' : '/register'" class="btn btn-primary btn-sm">Join SEREIN</NuxtLink>
        </div>
        <div v-else class="promo-cards" data-stagger>
          <article v-for="promo in promotions" :key="promo.id" class="promo-card">
            <div class="flex between items-center gap-8">
              <span class="badge bronze">{{ promo.scope === 'ALL' ? 'Products & services' : promo.scope === 'PRODUCT' ? 'Products' : 'Treatments' }}</span>
              <span v-if="promo.membershipOnly" class="badge info">Members only</span>
            </div>
            <h3>{{ promo.name }}</h3>
            <p>{{ promo.description || 'A quiet saving on your next SEREIN selection.' }}</p>
            <ul class="hint" style="line-height: 1.9">
              <li>Minimum spend {{ fmt.money(promo.minSpend) }}</li>
              <li v-if="promo.type === 'PERCENTAGE'">Saves {{ Number(promo.value) }}%{{ promo.maxDiscount ? `, up to ${fmt.money(promo.maxDiscount)}` : '' }}</li>
              <li v-else>Saves {{ fmt.money(promo.value) }}</li>
              <li>Valid until {{ fmt.formatDate(promo.endsAt) }}</li>
            </ul>
            <div class="promo-card-foot">
              <span class="promo-code">Code <strong>{{ promo.code }}</strong></span>
              <button type="button" class="btn btn-outline btn-sm" @click="copyCode(promo.code)"><UiIcon name="copy" :size="14" /> Copy</button>
              <NuxtLink v-if="promo.scope === 'SERVICE'" to="/booking" class="btn btn-primary btn-sm">Book</NuxtLink>
              <NuxtLink v-else to="/shop" class="btn btn-primary btn-sm">Shop</NuxtLink>
            </div>
            <p v-if="promo.membershipOnly && !auth.isAuthenticated.value" class="hint">
              <NuxtLink :to="{ path: '/login', query: { redirect: '/promotions' } }" class="btn-link" style="min-height: 0">Sign in</NuxtLink> or create an account to use member offers.
            </p>
          </article>
        </div>

        <div class="promo-band" style="margin-top: 40px" data-reveal>
          <div>
            <span class="eyebrow" style="color: #d9c5ac">Serein membership</span>
            <h2>Points with every completed order.</h2>
            <p>Members earn points on completed orders and can redeem them for credit on future orders or treatments. Membership is free with any account.</p>
          </div>
          <div style="position: relative; z-index: 1">
            <NuxtLink :to="auth.isAuthenticated.value ? '/account/membership' : '/register'" class="btn btn-bronze btn-lg">{{ auth.isAuthenticated.value ? 'View my membership' : 'Create an account' }}</NuxtLink>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
