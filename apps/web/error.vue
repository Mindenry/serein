<script setup lang="ts">
import type { NuxtError } from '#app';

const props = defineProps<{ error: NuxtError }>();
const status = computed(() => props.error.statusCode ?? 500);
useHead({ title: computed(() => (status.value === 404 ? 'Page not found' : 'Something went wrong')) });
</script>

<template>
  <div style="min-height: 100vh; display: flex; flex-direction: column; background: var(--bg)">
    <header style="padding: 24px var(--gutter); border-bottom: 1px solid var(--line)">
      <NuxtLink to="/" class="brand">SEREIN<small>Beauty &amp; Wellness</small></NuxtLink>
    </header>
    <main style="flex: 1; display: grid; place-items: center; padding: 48px var(--gutter); text-align: center">
      <div style="max-width: 560px">
        <span class="eyebrow no-rule">{{ status }}</span>
        <h1 class="serif" style="font-size: clamp(46px, 7vw, 84px); margin: 12px 0 16px">{{ status === 404 ? 'This page has slipped away.' : 'Something interrupted the calm.' }}</h1>
        <p class="lead" style="margin-bottom: 28px">
          {{ status === 404 ? 'The page you were looking for does not exist, or it may have moved. Let us guide you back.' : 'An unexpected error occurred. Please try again — if it keeps happening, contact the studio.' }}
        </p>
        <div class="flex gap-12 wrap-flex" style="justify-content: center">
          <button type="button" class="btn btn-outline" @click="clearError({ redirect: '/' })">Back to the studio</button>
          <NuxtLink to="/shop" class="btn btn-primary">Shop the collection</NuxtLink>
        </div>
      </div>
    </main>
    <footer style="padding: 20px var(--gutter); text-align: center; font-size: 12px; color: var(--muted)">© SEREIN Studio · Demonstration build</footer>
  </div>
</template>
