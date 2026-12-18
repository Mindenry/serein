<script setup lang="ts">
import { toMinor } from '@serein/shared';
import type { ProductDetail, ReviewSummary } from '@serein/types';

const route = useRoute();
const api = useApi();
const cart = useCart();
const fmt = useFormat();
const toast = useToast();

const slug = computed(() => String(route.params.slug));
const { data: product, pending, error, refresh } = await useAsyncData(
  () => `product:${slug.value}`,
  () => api.get<ProductDetail>(`/public/products/${slug.value}`),
  { watch: [slug] },
);

const selectedVariantId = ref<string | null>(null);
const quantity = ref(1);

watch(
  product,
  (value) => {
    if (!value) return;
    const preferred = value.variants.find((variant) => variant.availableQuantity > 0) ?? value.variants[0];
    selectedVariantId.value = preferred?.id ?? null;
    quantity.value = 1;
  },
  { immediate: true },
);

const selectedVariant = computed(() => product.value?.variants.find((variant) => variant.id === selectedVariantId.value) ?? null);
const reviewSummary = ref<ReviewSummary | null>(null);
const available = computed(() => selectedVariant.value?.availableQuantity ?? 0);
const maxQuantity = computed(() => Math.max(1, Math.min(50, available.value)));
const canAdd = computed(() => Boolean(selectedVariant.value && selectedVariant.value.isActive && available.value > 0 && quantity.value <= available.value));
const stockClass = computed(() => {
  if (!selectedVariant.value) return 'out';
  if (available.value <= 0) return 'out';
  if (available.value <= selectedVariant.value.lowStockThreshold) return 'low';
  return '';
});
const stockText = computed(() => {
  if (!selectedVariant.value) return 'Choose a size';
  if (available.value <= 0) return 'Currently sold out';
  if (available.value <= selectedVariant.value.lowStockThreshold) return `Only ${available.value} left — small batch`;
  return `In stock · ready to dispatch`;
});

watch(selectedVariant, () => {
  quantity.value = 1;
});

function addToCart(goToCart = false): void {
  if (!product.value || !selectedVariant.value || !canAdd.value) return;
  cart.add(
    {
      variantId: selectedVariant.value.id,
      productId: product.value.id,
      productName: product.value.name,
      variantName: selectedVariant.value.name,
      slug: product.value.slug,
      imageUrl: product.value.imageUrl,
      priceMinor: toMinor(selectedVariant.value.sellingPrice),
      maxQuantity: Math.min(50, available.value),
    },
    quantity.value,
  );
  toast.success('Added to your bag', `${product.value.name} · ${selectedVariant.value.name}`);
  if (goToCart) void navigateTo('/cart');
}

useHead({ title: computed(() => (product.value ? product.value.name : 'Product')) });
useSeoMeta({
  description: computed(() => product.value?.shortDescription ?? 'Shop SEREIN skincare and wellness formulas.'),
});

const config = useRuntimeConfig();
const siteUrl = String(config.public.siteUrl).replace(/\/$/, '');

const jsonLdScripts = computed(() => {
  const item = product.value;
  if (!item) return [];
  const variant = selectedVariant.value;
  const price = variant ? variant.sellingPrice : item.fromPrice;
  const inStock = variant ? variant.availableQuantity > 0 : item.inStock;
  const canonical = `${siteUrl}${route.path}`;
  const image = item.imageUrl ? (item.imageUrl.startsWith('http') ? item.imageUrl : `${siteUrl}${item.imageUrl}`) : undefined;

  const productLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: item.name,
    image,
    description: item.shortDescription,
    sku: variant?.sku,
    brand: { '@type': 'Brand', name: 'SEREIN' },
    offers: {
      '@type': 'Offer',
      url: canonical,
      priceCurrency: 'THB',
      price,
      availability: inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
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
      { '@type': 'ListItem', position: 2, name: 'Shop', item: `${siteUrl}/shop` },
      { '@type': 'ListItem', position: 3, name: item.name, item: canonical },
    ],
  };

  return [productLd, breadcrumbs].map((data) => ({ type: 'application/ld+json' as const, innerHTML: JSON.stringify(data) }));
});

useHead({ script: jsonLdScripts });
</script>

<template>
  <div>
    <div v-if="pending && !product" class="wrap section">
      <div class="pdp-grid">
        <div class="skeleton" style="aspect-ratio: 4/5" />
        <div>
          <div class="skeleton" style="height: 14px; width: 30%" />
          <div class="skeleton" style="height: 56px; width: 80%; margin-top: 16px" />
          <div class="skeleton" style="height: 100px; width: 100%; margin-top: 24px" />
          <div class="skeleton" style="height: 48px; width: 100%; margin-top: 28px" />
        </div>
      </div>
    </div>

    <div v-else-if="error || !product" class="wrap section">
      <div class="empty-state panel" data-reveal>
        <h3>This product isn't available.</h3>
        <p>{{ error?.message || 'It may have been moved or archived.' }}</p>
        <div class="flex gap-8 wrap-flex">
          <button type="button" class="btn btn-outline btn-sm" @click="refresh()">Try again</button>
          <NuxtLink to="/shop" class="btn btn-primary btn-sm">Back to the collection</NuxtLink>
        </div>
      </div>
    </div>

    <template v-else>
      <section class="section-tight">
        <div class="wrap">
          <nav class="breadcrumbs" aria-label="Breadcrumbs" style="margin-bottom: 24px">
            <NuxtLink to="/">Home</NuxtLink><UiIcon name="chevron-right" :size="11" />
            <NuxtLink to="/shop">Shop</NuxtLink><UiIcon name="chevron-right" :size="11" />
            <NuxtLink :to="{ path: '/shop', query: { category: product.categorySlug } }">{{ product.categoryName }}</NuxtLink><UiIcon name="chevron-right" :size="11" />
            <span aria-current="page">{{ product.name }}</span>
          </nav>

          <div class="pdp-grid">
            <div class="pdp-media">
              <img :src="product.imageUrl || '/images/products/serum.jpg'" :alt="product.name" width="1000" height="1250" />
            </div>

            <div class="pdp-info">
              <span class="eyebrow no-rule">{{ product.categoryName }}</span>
              <h1>{{ product.name }}</h1>
              <p class="lead">{{ product.shortDescription }}</p>

              <div class="pdp-price">{{ selectedVariant ? fmt.money(selectedVariant.sellingPrice) : fmt.money(product.fromPrice) }}</div>
              <div class="stock-line" :class="stockClass">
                <span class="stock-dot" aria-hidden="true"></span>{{ stockText }}
              </div>

              <div style="margin-top: 24px">
                <span class="label" id="variant-label">Size</span>
                <div class="variant-list" role="radiogroup" aria-labelledby="variant-label">
                  <button
                    v-for="variant in product.variants"
                    :key="variant.id"
                    type="button"
                    role="radio"
                    class="variant-option"
                    :class="{ active: variant.id === selectedVariantId }"
                    :aria-checked="variant.id === selectedVariantId"
                    :disabled="variant.availableQuantity <= 0"
                    @click="selectedVariantId = variant.id"
                  >
                    {{ variant.name }}
                    <small>{{ fmt.money(variant.sellingPrice) }}{{ variant.availableQuantity <= 0 ? ' · Sold out' : '' }}</small>
                  </button>
                </div>
              </div>

              <div class="pdp-buy">
                <QuantityStepper v-model="quantity" :min="1" :max="maxQuantity" label="Quantity" />
                <button type="button" class="btn btn-primary btn-lg grow" :disabled="!canAdd" @click="addToCart(false)">
                  <UiIcon name="bag" :size="17" />
                  {{ available <= 0 ? 'Sold out' : `Add to bag · ${fmt.minorToTHB((selectedVariant ? toMinor(selectedVariant.sellingPrice) : 0) * quantity)}` }}
                </button>
                <button type="button" class="btn btn-outline btn-lg" :disabled="!canAdd" @click="addToCart(true)">Buy now</button>
              </div>
              <p v-if="!canAdd && available <= 0" class="hint" style="margin-top: 10px">This size is sold out. Choose another size or contact the studio for a restock date.</p>

              <p class="pdp-desc">{{ product.description }}</p>

              <div class="pdp-accordion">
                <details open>
                  <summary>How to use</summary>
                  <div>{{ product.howToUse || 'Use as part of your daily ritual. Discontinue if irritation occurs.' }}</div>
                </details>
                <details>
                  <summary>Ingredients</summary>
                  <div>{{ product.ingredients || 'Full ingredient list will be added shortly.' }}</div>
                </details>
                <details>
                  <summary>Delivery &amp; returns</summary>
                  <div>
                    Complimentary delivery on orders over ฿1,500; otherwise ฿60. Orders are prepared at our Sukhumvit studio within one working day.
                    Prefer to collect? Choose store pickup at checkout. Unopened products can be returned within 7 days — contact the studio and we will arrange it.
                  </div>
                </details>
                <details>
                  <summary>Skincare notes</summary>
                  <div>
                    This is a demonstration catalogue, not medical advice. Patch test new products and pause use if you experience irritation. Speak with a qualified professional about active ingredients if you are pregnant or under treatment.
                  </div>
                </details>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section class="section-tight">
        <div class="wrap">
          <ReviewSection target-type="PRODUCT" :target-id="product.id" @loaded="reviewSummary = $event" />
        </div>
      </section>

      <section v-if="product.related && product.related.length" class="section section-surface">
        <div class="wrap">
          <div class="section-head" data-reveal>
            <div>
              <span class="eyebrow">Complete the ritual</span>
              <h2 style="font-size: clamp(32px, 3.4vw, 48px)">You may also like.</h2>
            </div>
            <NuxtLink :to="{ path: '/shop', query: { category: product.categorySlug } }" class="btn-link">More {{ product.categoryName }} <UiIcon name="arrow-right" :size="15" /></NuxtLink>
          </div>
          <div class="product-grid" data-stagger>
            <ProductCard v-for="item in product.related" :key="item.id" :product="item" />
          </div>
        </div>
      </section>
    </template>
  </div>
</template>
