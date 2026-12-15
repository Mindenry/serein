<script setup lang="ts">
import type { ServiceSummary } from '@serein/types';

const props = defineProps<{ service: ServiceSummary }>();
const fmt = useFormat();
</script>

<template>
  <article class="service-card">
    <NuxtLink :to="`/services/${props.service.slug}`" class="service-media" :aria-label="props.service.name">
      <img :src="props.service.imageUrl || '/images/services/facial.jpg'" :alt="props.service.name" loading="lazy" width="800" height="600" />
    </NuxtLink>
    <div class="service-body">
      <div class="service-meta">
        <span>{{ props.service.categoryName }}</span>
        <span aria-hidden="true">·</span>
        <span>{{ props.service.durationMinutes }} min</span>
      </div>
      <h3><NuxtLink :to="`/services/${props.service.slug}`">{{ props.service.name }}</NuxtLink></h3>
      <p>{{ props.service.shortDescription }}</p>
      <div class="service-foot">
        <span>{{ fmt.minorToTHB(props.service.priceMinor) }}<span v-if="props.service.depositMinor > 0" class="muted" style="font-weight: 400"> · {{ fmt.minorToTHB(props.service.depositMinor) }} deposit</span></span>
        <NuxtLink :to="{ path: '/booking', query: { service: props.service.id } }" class="btn-link">
          Reserve <UiIcon name="arrow-right" :size="15" />
        </NuxtLink>
      </div>
    </div>
  </article>
</template>
