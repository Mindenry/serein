<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    open: boolean;
    title: string;
    subtitle?: string;
    size?: 'md' | 'wide' | 'xl';
  }>(),
  { size: 'md', subtitle: '' },
);
const emit = defineEmits<{ close: [] }>();

const dialog = ref<HTMLDialogElement | null>(null);

function sync(): void {
  const element = dialog.value;
  if (!element) return;
  if (props.open && !element.open) {
    element.showModal();
  } else if (!props.open && element.open) {
    element.close();
  }
}

watch(
  () => props.open,
  () => nextTick(sync),
  { immediate: true },
);
onMounted(sync);
onBeforeUnmount(() => {
  if (dialog.value?.open) dialog.value.close();
});

function requestClose(): void {
  emit('close');
}

function onCancel(event: Event): void {
  event.preventDefault();
  requestClose();
}

function onDialogClick(event: MouseEvent): void {
  if (event.target === dialog.value) requestClose();
}
</script>

<template>
  <dialog ref="dialog" class="modal" :class="size" @cancel="onCancel" @click="onDialogClick">
    <template v-if="open">
      <div class="modal-head">
        <div>
          <h2>{{ title }}</h2>
          <p v-if="subtitle">{{ subtitle }}</p>
        </div>
        <button type="button" class="icon-btn" aria-label="Close dialog" @click="requestClose">
          <UiIcon name="close" :size="20" />
        </button>
      </div>
      <div class="modal-body">
        <slot />
      </div>
      <div v-if="$slots.footer" class="modal-foot">
        <slot name="footer" />
      </div>
    </template>
  </dialog>
</template>
