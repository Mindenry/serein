<script setup lang="ts">
import type { Category, ServiceSummary } from '@serein/types';

const api = useApi();
const route = useRoute();
const router = useRouter();

const categories = await api.get<Category[]>('/public/service-categories').catch(() => [] as Category[]);
const searchInput = ref(String(route.query.search ?? ''));
const query = computed(() => ({
  search: typeof route.query.search === 'string' && route.query.search ? route.query.search : undefined,
  category: typeof route.query.category === 'string' && route.query.category ? route.query.category : undefined,
  sort: typeof route.query.sort === 'string' && route.query.sort ? route.query.sort : 'featured',
}));

const { data: services, pending, error, refresh } = await useAsyncData(
  'services:list',
  () =>
    api.get<ServiceSummary[]>('/public/services', {
      search: query.value.search,
      category: query.value.category,
      sort: query.value.sort,
    }),
  { watch: [query] },
);

watch(
  () => route.query.search,
  (value) => {
    searchInput.value = String(value ?? '');
  },
);

const sortOptions = [
  { value: 'featured', label: 'Featured' },
  { value: 'price_asc', label: 'Price: low to high' },
  { value: 'price_desc', label: 'Price: high to low' },
  { value: 'duration_asc', label: 'Shortest first' },
  { value: 'name_asc', label: 'Name: A–Z' },
];
const activeCategory = computed(() => categories.find((category) => category.slug === query.value.category) ?? null);
const hasFilters = computed(() => Boolean(query.value.search || query.value.category || query.value.sort !== 'featured'));

function applyQuery(patch: Record<string, string | undefined>): void {
  const merged = { ...query.value, ...patch };
  const next: Record<string, string> = {};
  if (merged.search) next.search = merged.search;
  if (merged.category) next.category = merged.category;
  if (merged.sort && merged.sort !== 'featured') next.sort = merged.sort;
  void router.push({ path: '/services', query: next });
}

function submitSearch(): void {
  applyQuery({ search: searchInput.value.trim() || undefined });
}

function clearFilters(): void {
  searchInput.value = '';
  void router.push({ path: '/services' });
}

useHead({ title: 'Treatments' });
useSeoMeta({
  description: 'Explore SEREIN facial, advanced skin, massage, body ritual and wellness journey treatments in Bangkok. Transparent prices, durations and deposits.',
});
</script>

<template>
  <div>
    <section class="page-hero">
      <div class="wrap page-hero-grid" data-reveal>
        <div>
          <nav class="breadcrumbs" aria-label="Breadcrumbs">
            <NuxtLink to="/">Home</NuxtLink><UiIcon name="chevron-right" :size="11" /><span aria-current="page">Treatments</span>
          </nav>
          <span class="eyebrow" style="margin-top: 22px">The treatment menu</span>
          <h1>{{ activeCategory ? activeCategory.name : 'Rituals for skin, body and a quieter mind.' }}</h1>
        </div>
        <p class="lead">
          {{ activeCategory?.description || 'Twelve considered treatments, each with a generous window and a consultation before we begin. Choose a deposit to reserve your time online.' }}
        </p>
      </div>
    </section>

    <section class="section-tight">
      <div class="wrap">
        <div class="toolbar" style="margin-bottom: 18px">
          <form class="search-box" role="search" @submit.prevent="submitSearch">
            <UiIcon name="search" :size="17" />
            <label for="service-search" class="sr-only">Search treatments</label>
            <input id="service-search" v-model="searchInput" class="input" type="search" placeholder="Search facials, massage, retreats…" />
          </form>
          <div class="grow"></div>
          <label for="service-sort" class="sr-only">Sort treatments</label>
          <select id="service-sort" class="select" style="max-width: 220px" :value="query.sort" @change="applyQuery({ sort: ($event.target as HTMLSelectElement).value })">
            <option v-for="option in sortOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
          </select>
        </div>

        <div class="chip-row" style="margin-bottom: 28px" role="group" aria-label="Filter by category">
          <button type="button" class="chip" :class="{ active: !query.category }" @click="applyQuery({ category: undefined })">All treatments</button>
          <button
            v-for="category in categories"
            :key="category.id"
            type="button"
            class="chip"
            :class="{ active: query.category === category.slug }"
            @click="applyQuery({ category: category.slug })"
          >
            {{ category.name }} <span class="count">{{ category.serviceCount }}</span>
          </button>
        </div>

        <div v-if="pending && !services" class="service-grid" aria-hidden="true">
          <div v-for="n in 6" :key="n">
            <div class="skeleton" style="aspect-ratio: 4/3" />
            <div class="skeleton" style="height: 16px; width: 35%; margin-top: 18px" />
            <div class="skeleton" style="height: 30px; width: 75%; margin-top: 10px" />
            <div class="skeleton" style="height: 44px; margin-top: 12px" />
          </div>
        </div>

        <div v-else-if="error" class="empty-state panel" data-reveal>
          <h3>We couldn't load the treatment menu.</h3>
          <p>{{ error.message }}</p>
          <button type="button" class="btn btn-primary btn-sm" @click="refresh()">Try again</button>
        </div>

        <template v-else-if="services">
          <div class="flex between items-center wrap-flex gap-12" style="margin-bottom: 18px">
            <p class="muted" style="font-size: 13px">
              {{ services.length }} treatment{{ services.length === 1 ? '' : 's' }}
              <template v-if="query.search"> for “{{ query.search }}”</template>
            </p>
            <button v-if="hasFilters" type="button" class="btn-link" @click="clearFilters">Clear filters</button>
          </div>

          <div v-if="services.length" class="service-grid" data-stagger>
            <ServiceCard v-for="service in services" :key="service.id" :service="service" />
          </div>
          <div v-else class="empty-state panel" data-reveal>
            <UiIcon name="services" :size="28" />
            <h3>No treatments matched.</h3>
            <p>Try another word or browse every category of the menu.</p>
            <button type="button" class="btn btn-outline btn-sm" @click="clearFilters">Show all treatments</button>
          </div>
        </template>
      </div>
    </section>

    <section class="section section-sage">
      <div class="wrap">
        <div class="value-grid" data-stagger>
          <div class="value-card">
            <span class="value-index">01</span>
            <h3>Reserve with a deposit</h3>
            <p>Most treatments ask for a deposit online to hold your therapist and time. The remaining balance is settled at the studio after your treatment.</p>
          </div>
          <div class="value-card">
            <span class="value-index">02</span>
            <h3>Change of plans?</h3>
            <p>Reschedule or cancel from your account while your appointment is still upcoming. Any deposit paid is refunded by our team when you cancel.</p>
          </div>
          <div class="value-card">
            <span class="value-index">03</span>
            <h3>Arrive as you are</h3>
            <p>Come ten minutes early for tea and a short consultation. Robes, towels and a quiet room are ready for you — no need to bring anything.</p>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
