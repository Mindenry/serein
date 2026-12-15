<template>
  <div class="auth-layout">
    <header class="auth-topbar">
      <NuxtLink to="/" class="brand">SEREIN<small>Beauty &amp; Wellness</small></NuxtLink>
      <NuxtLink to="/" class="btn btn-outline-light btn-sm">
        <UiIcon name="arrow-left" :size="15" /> Back to the studio
      </NuxtLink>
    </header>
    <main id="main-content" class="auth-main">
      <slot />
    </main>
  </div>
</template>
