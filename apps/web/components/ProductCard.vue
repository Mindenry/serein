<script setup lang="ts">
import type { ProductSummary } from '@serein/types';

const props = defineProps<{ product: ProductSummary }>();
const fmt = useFormat();
</script>

<template>
  <article class="product-card">
    <NuxtLink :to="`/shop/${props.product.slug}`" class="product-media" :aria-label="props.product.name">
      <img
        :src="props.product.imageUrl || '/images/products/serum.jpg'"
        :alt="props.product.name"
        loading="lazy"
        width="600"
        height="750"
      />
      <span v-if="!props.product.inStock" class="product-flag soldout">Sold out</span>
      <span v-else-if="props.product.isFeatured" class="product-flag">Studio favourite</span>
    </NuxtLink>
    <div class="product-info">
      <span class="product-cat">{{ props.product.categoryName }}</span>
      <NuxtLink :to="`/shop/${props.product.slug}`" class="product-name">{{ props.product.name }}</NuxtLink>
      <p class="product-desc">{{ props.product.shortDescription }}</p>
      <div class="product-price">
        <template v-if="props.product.fromPriceMinor">From {{ fmt.minorToTHB(props.product.fromPriceMinor) }}</template>
        <template v-else>{{ fmt.money(props.product.fromPrice) }}</template>
      </div>
    </div>
  </article>
</template>
