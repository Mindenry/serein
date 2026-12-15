<script setup lang="ts">
const { toasts, remove } = useToast();
</script>

<template>
  <div class="toast-host" role="region" aria-live="polite" aria-label="Notifications">
    <TransitionGroup name="toast">
      <div v-for="toast in toasts" :key="toast.id" class="toast" :class="toast.type" role="status">
        <UiIcon :name="toast.type === 'success' ? 'check' : toast.type === 'error' ? 'alert' : 'info'" :size="18" />
        <div>
          <strong>{{ toast.title }}</strong>
          <span v-if="toast.message">{{ toast.message }}</span>
        </div>
        <button type="button" class="toast-close" aria-label="Dismiss notification" @click="remove(toast.id)">
          <UiIcon name="close" :size="15" />
        </button>
      </div>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.toast-enter-active,
.toast-leave-active {
  transition: all 0.22s ease;
}
.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(8px);
}
</style>
