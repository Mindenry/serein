<script setup lang="ts">
import type { Category, Paginated, ProductSummary } from '@serein/types';

const api = useApi();
const route = useRoute();
const router = useRouter();

const categories = await api.get<Category[]>('/public/product-categories').catch(() => [] as Category[]);

const searchInput = ref(String(route.query.search ?? ''));
const query = computed(() => ({
  search: typeof route.query.search === 'string' && route.query.search ? route.query.search : undefined,
  category: typeof route.query.category === 'string' && route.query.category ? route.query.category : undefined,
  sort: typeof route.query.sort === 'string' && route.query.sort ? route.query.sort : 'featured',
  page: Math.max(1, Number(route.query.page) || 1),
}));

const { data, pending, error, refresh } = await useAsyncData(
  'shop:list',
  () =>
    api.get<Paginated<ProductSummary>>('/public/products', {
      limit: 12,
      search: query.value.search,
      category: query.value.category,
      sort: query.value.sort,
      page: query.value.page,
    }),
  { watch: [query] },
);

watch(
  () => route.query.search,
  (value) => {
    searchInput.value = String(value ?? '');
  },
);
const activeCategory = computed(() => categories.find((category) => category.slug === query.value.category) ?? null);
const hasFilters = computed(() => Boolean(query.value.search || query.value.category || query.value.sort !== 'featured'));
const sortOptions = [
  { value: 'featured', label: 'Featured' },
  { value: 'newest', label: 'Newest' },
  { value: 'price_asc', label: 'Price: low to high' },
  { value: 'price_desc', label: 'Price: high to low' },
  { value: 'name_asc', label: 'Name: A–Z' },
];

function applyQuery(patch: Record<string, string | number | undefined>): void {
  const next: Record<string, string> = {};
  const merged = { ...query.value, ...patch };
  if (merged.search) next.search = String(merged.search);
  if (merged.category) next.category = String(merged.category);
  if (merged.sort && merged.sort !== 'featured') next.sort = String(merged.sort);
  if (Number(merged.page) > 1) next.page = String(merged.page);
  void router.push({ path: '/shop', query: next });
}

function submitSearch(): void {
  applyQuery({ search: searchInput.value.trim() || undefined, page: 1 });
}

function clearFilters(): void {
  searchInput.value = '';
  void router.push({ path: '/shop' });
}

useHead({ title: 'Shop the collection' });
useSeoMeta({
  description: 'Shop SEREIN skincare, body care, hair care, fragrance and wellness formulas — a considered collection for skin and home.',
});
</script>

<template>
  <div>
    <section class="page-hero">
      <div class="wrap page-hero-grid" data-reveal>
        <div>
          <nav class="breadcrumbs" aria-label="Breadcrumbs">
            <NuxtLink to="/">Home</NuxtLink><UiIcon name="chevron-right" :size="11" /><span aria-current="page">Shop</span>
          </nav>
          <span class="eyebrow" style="margin-top: 22px">The collection</span>
          <h1>{{ activeCategory ? activeCategory.name : 'Considered formulas for skin and home.' }}</h1>
        </div>
        <p class="lead">
          {{ activeCategory?.description || 'Botanical, barrier-first formulas made for tropical skin — and small rituals that make an ordinary evening feel considered.' }}
        </p>
      </div>
    </section>

    <section class="section-tight">
      <div class="wrap">
        <div class="toolbar" style="margin-bottom: 18px">
          <form class="search-box" role="search" @submit.prevent="submitSearch">
            <UiIcon name="search" :size="17" />
            <label for="shop-search" class="sr-only">Search products</label>
            <input id="shop-search" v-model="searchInput" class="input" type="search" placeholder="Search serums, candles, rituals…" />
          </form>
          <div class="grow"></div>
          <label for="shop-sort" class="sr-only">Sort products</label>
          <select id="shop-sort" class="select" style="max-width: 220px" :value="query.sort" @change="applyQuery({ sort: ($event.target as HTMLSelectElement).value, page: 1 })">
            <option v-for="option in sortOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
          </select>
        </div>

        <div class="chip-row" style="margin-bottom: 26px" role="group" aria-label="Filter by category">
          <button type="button" class="chip" :class="{ active: !query.category }" @click="applyQuery({ category: undefined, page: 1 })">All products</button>
          <button
            v-for="category in categories"
            :key="category.id"
            type="button"
            class="chip"
            :class="{ active: query.category === category.slug }"
            @click="applyQuery({ category: category.slug, page: 1 })"
          >
            {{ category.name }} <span class="count">{{ category.productCount }}</span>
          </button>
        </div>

        <div v-if="pending && !data" class="product-grid" aria-hidden="true">
          <div v-for="n in 8" :key="n">
            <div class="skeleton" style="aspect-ratio: 4/5" />
            <div class="skeleton" style="height: 14px; width: 40%; margin-top: 14px" />
            <div class="skeleton" style="height: 22px; width: 70%; margin-top: 8px" />
          </div>
        </div>

        <div v-else-if="error" class="empty-state panel" data-reveal>
          <h3>We couldn't load the collection.</h3>
          <p>{{ error.message }}</p>
          <button type="button" class="btn btn-primary btn-sm" @click="refresh()">Try again</button>
        </div>

        <template v-else-if="data">
          <div class="flex between items-center wrap-flex gap-12" style="margin-bottom: 16px">
            <p class="muted" style="font-size: 13px">
              {{ data.total }} product{{ data.total === 1 ? '' : 's' }}
              <template v-if="query.search"> for “{{ query.search }}”</template>
            </p>
            <button v-if="hasFilters" type="button" class="btn-link" @click="clearFilters">Clear filters</button>
          </div>

          <div v-if="data.items.length" class="product-grid" data-stagger>
            <ProductCard v-for="product in data.items" :key="product.id" :product="product" />
          </div>
          <div v-else class="empty-state panel" data-reveal>
            <UiIcon name="search" :size="28" />
            <h3>Nothing matched that search.</h3>
            <p>Try a different word, or browse the full collection by category.</p>
            <button type="button" class="btn btn-outline btn-sm" @click="clearFilters">Show all products</button>
          </div>

          <div v-if="data.totalPages > 1" class="pagination-wrap">
            <PaginationBar :page="data.page" :total-pages="data.totalPages" :total="data.total" :limit="data.limit" @update:page="(page) => applyQuery({ page })" />
          </div>
        </template>
      </div>
    </section>
  </div>
</template>

<style scoped>
.pagination-wrap {
  margin-top: 32px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
  overflow: hidden;
}
.pagination-wrap :deep(.pagination) {
  border-top: 0;
}
</style>
