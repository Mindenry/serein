<template>
  <div style="min-height: 100vh; display: flex; flex-direction: column">
    <header style="border-bottom: 1px solid var(--line); background: var(--bg)">
      <div class="wrap" style="display: flex; align-items: center; justify-content: space-between; min-height: 72px; gap: 16px">
        <NuxtLink to="/" class="brand" aria-label="SEREIN home">SEREIN<small>Beauty &amp; Wellness</small></NuxtLink>
        <NuxtLink to="/" class="btn-link"><UiIcon name="arrow-left" :size="15" /> Back to the studio</NuxtLink>
      </div>
    </header>
    <main id="main-content" style="flex: 1">
      <slot />
    </main>
  </div>
</template>
