<script setup lang="ts">
import type { ReviewSummary, ServiceDetail, ServiceSummary } from '@serein/types';

const route = useRoute();
const api = useApi();
const fmt = useFormat();
const reviewSummary = ref<ReviewSummary | null>(null);

const slug = computed(() => String(route.params.slug));
const { data: service, pending, error, refresh } = await useAsyncData(
  () => `service:${slug.value}`,
  async () => {
    const [detail, all] = await Promise.all([
      api.get<ServiceDetail>(`/public/services/${slug.value}`),
      api.get<ServiceSummary[]>('/public/services'),
    ]);
    return { detail, related: all.filter((item) => item.categoryId === detail.categoryId && item.id !== detail.id).slice(0, 3) };
  },
  { watch: [slug] },
);

useHead({ title: computed(() => (service.value ? service.value.detail.name : 'Treatment')) });
useSeoMeta({
  description: computed(() => service.value?.detail.shortDescription ?? 'SEREIN treatment menu.'),
});

const config = useRuntimeConfig();
const siteUrl = String(config.public.siteUrl).replace(/\/$/, '');

const jsonLdScripts = computed(() => {
  const detail = service.value?.detail;
  if (!detail) return [];
  const canonical = `${siteUrl}${route.path}`;
  const image = detail.imageUrl ? (detail.imageUrl.startsWith('http') ? detail.imageUrl : `${siteUrl}${detail.imageUrl}`) : undefined;

  const serviceLd = {
    '@context': 'https://schema.org',
    '@type': 'Service',
    name: detail.name,
    description: detail.shortDescription,
    image,
    serviceType: detail.categoryName,
    provider: { '@type': 'BeautySalon', '@id': `${siteUrl}/#business`, name: 'SEREIN' },
    areaServed: 'Bangkok',
    offers: {
      '@type': 'Offer',
      url: canonical,
      priceCurrency: 'THB',
      price: detail.price,
    },
    ...(reviewSummary.value && reviewSummary.value.count > 0
      ? {
          aggregateRating: {
            '@type': 'AggregateRating',
            ratingValue: reviewSummary.value.average,
            reviewCount: reviewSummary.value.count,
          },
        }
      : {}),
  };

  const breadcrumbs = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: `${siteUrl}/` },
      { '@type': 'ListItem', position: 2, name: 'Treatments', item: `${siteUrl}/services` },
      { '@type': 'ListItem', position: 3, name: detail.name, item: canonical },
    ],
  };

  return [serviceLd, breadcrumbs].map((data) => ({ type: 'application/ld+json' as const, innerHTML: JSON.stringify(data) }));
});

useHead({ script: jsonLdScripts });
</script>

<template>
  <div>
    <div v-if="pending && !service" class="wrap section">
      <div class="pdp-grid">
        <div class="skeleton" style="aspect-ratio: 4/5" />
        <div>
          <div class="skeleton" style="height: 14px; width: 30%" />
          <div class="skeleton" style="height: 60px; width: 85%; margin-top: 16px" />
          <div class="skeleton" style="height: 110px; margin-top: 22px" />
        </div>
      </div>
    </div>

    <div v-else-if="error || !service" class="wrap section">
      <div class="empty-state panel" data-reveal>
        <h3>This treatment isn't available.</h3>
        <p>{{ error?.message || 'It may have been renamed or taken off the menu.' }}</p>
        <div class="flex gap-8 wrap-flex">
          <button type="button" class="btn btn-outline btn-sm" @click="refresh()">Try again</button>
          <NuxtLink to="/services" class="btn btn-primary btn-sm">View all treatments</NuxtLink>
        </div>
      </div>
    </div>

    <template v-else>
      <section class="section-tight">
        <div class="wrap">
          <nav class="breadcrumbs" aria-label="Breadcrumbs" style="margin-bottom: 24px">
            <NuxtLink to="/">Home</NuxtLink><UiIcon name="chevron-right" :size="11" />
            <NuxtLink to="/services">Treatments</NuxtLink><UiIcon name="chevron-right" :size="11" />
            <NuxtLink :to="{ path: '/services', query: { category: service.detail.categorySlug } }">{{ service.detail.categoryName }}</NuxtLink><UiIcon name="chevron-right" :size="11" />
            <span aria-current="page">{{ service.detail.name }}</span>
          </nav>

          <div class="pdp-grid">
            <div class="pdp-media">
              <img :src="service.detail.imageUrl || '/images/services/facial.jpg'" :alt="service.detail.name" width="1000" height="1250" />
            </div>
            <div class="pdp-info">
              <span class="eyebrow no-rule">{{ service.detail.categoryName }}</span>
              <h1>{{ service.detail.name }}</h1>
              <p class="lead">{{ service.detail.description }}</p>

              <div class="pdp-price">{{ fmt.money(service.detail.price) }}</div>
              <p class="hint">
                {{ service.detail.durationMinutes }} minutes treatment · {{ service.detail.bufferMinutes }} minutes reset between guests
              </p>

              <div class="payment-meta" style="margin-top: 20px">
                <div>
                  <span>Deposit today</span>
                  <strong>{{ fmt.money(service.detail.depositAmount) }}</strong>
                </div>
                <div>
                  <span>{{ service.detail.depositMinor > 0 ? 'Balance at studio' : 'Paid online' }}</span>
                  <strong>{{ service.detail.depositMinor > 0 ? fmt.minorToTHB(service.detail.priceMinor - service.detail.depositMinor) : fmt.money(service.detail.price) }}</strong>
                </div>
                <div>
                  <span>Reschedule</span>
                  <strong>Free while upcoming</strong>
                </div>
                <div>
                  <span>Payment</span>
                  <strong>Sandbox demo only</strong>
                </div>
              </div>

              <div v-if="service.detail.staff && service.detail.staff.length" style="margin-top: 22px">
                <span class="label">Your practitioners</span>
                <div class="flex gap-12 wrap-flex" style="margin-top: 10px">
                  <div v-for="member in service.detail.staff" :key="member.id" class="flex items-center gap-8">
                    <span class="staff-avatar" :style="{ borderColor: member.color, width: '30px', height: '30px', fontSize: '14px' }">{{ fmt.initials(member.displayName) }}</span>
                    <span style="font-size: 12.5px; line-height: 1.3"><strong style="display: block; font-weight: 500">{{ member.displayName }}</strong><span class="muted">{{ member.title }}</span></span>
                  </div>
                </div>
              </div>

              <div class="pdp-buy">
                <NuxtLink :to="{ path: '/booking', query: { service: service.detail.id } }" class="btn btn-primary btn-lg grow">
                  <UiIcon name="calendar" :size="17" /> Choose a time
                </NuxtLink>
                <NuxtLink to="/contact" class="btn btn-outline btn-lg">Ask a question</NuxtLink>
              </div>
              <p class="hint" style="margin-top: 10px">You'll choose a practitioner, date and time on the next step. We hold your slot for 10 minutes while you submit the deposit (demo).</p>

              <div class="pdp-accordion">
                <details open>
                  <summary>What to expect</summary>
                  <div>
                    <p style="margin-bottom: 8px">1. A short consultation to understand your skin, body and preferences.</p>
                    <p style="margin-bottom: 8px">2. Your treatment, paced to suit you, in a private room with soft light and no rushing.</p>
                    <p>3. A simple home-care plan and tea before you leave. Your practitioner notes your preferences for next time.</p>
                  </div>
                </details>
                <details>
                  <summary>Before your visit</summary>
                  <div>Arrive with clean skin where possible and avoid strong sun exposure or retinoids for 48 hours before advanced skin treatments. Let us know about pregnancy, medication, allergies or recent procedures when you book — we may recommend a gentler alternative.</div>
                </details>
                <details>
                  <summary>Deposits, changes and cancellations</summary>
                  <div>Online deposits are held against your treatment and the balance is paid at the studio. You can reschedule or cancel upcoming appointments from your account. If you cancel after paying a deposit, the studio processes the refund manually (sandbox in this demo build).</div>
                </details>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section class="section-tight">
        <div class="wrap">
          <ReviewSection target-type="SERVICE" :target-id="service.detail.id" @loaded="reviewSummary = $event" />
        </div>
      </section>

      <section v-if="service.related.length" class="section section-surface">
        <div class="wrap">
          <div class="section-head" data-reveal>
            <div>
              <span class="eyebrow">You may also consider</span>
              <h2 style="font-size: clamp(32px, 3.4vw, 48px)">More from {{ service.detail.categoryName }}.</h2>
            </div>
            <NuxtLink :to="{ path: '/services', query: { category: service.detail.categorySlug } }" class="btn-link">View category <UiIcon name="arrow-right" :size="15" /></NuxtLink>
          </div>
          <div class="service-grid" data-stagger>
            <ServiceCard v-for="item in service.related" :key="item.id" :service="item" />
          </div>
        </div>
      </section>
    </template>
  </div>
</template>
