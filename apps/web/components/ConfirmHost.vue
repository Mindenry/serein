<script setup lang="ts">
const { state, respond } = useConfirm();
</script>

<template>
  <ModalShell :open="state.open" :title="state.title" @close="respond(false)">
    <p style="font-size: 14px; line-height: 1.7; color: var(--muted)">{{ state.message }}</p>
    <template #footer>
      <button type="button" class="btn btn-sm btn-ghost" @click="respond(false)">{{ state.cancelLabel }}</button>
      <button
        type="button"
        class="btn btn-sm"
        :class="state.tone === 'danger' ? 'btn-danger' : 'btn-primary'"
        @click="respond(true)"
      >
        {{ state.confirmLabel }}
      </button>
    </template>
  </ModalShell>
</template>
