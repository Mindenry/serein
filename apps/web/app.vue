<template>
  <div>
    <NuxtLoadingIndicator :height="2" color="#d8f26b" />
    <NuxtLayout>
      <NuxtPage />
    </NuxtLayout>
    <AppToastHost />
    <ConfirmHost />
  </div>
</template>
