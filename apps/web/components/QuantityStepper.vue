<script setup lang="ts">
const props = withDefaults(defineProps<{ modelValue: number; min?: number; max?: number; small?: boolean; label?: string }>(), {
  min: 1,
  max: 50,
  small: false,
  label: 'Quantity',
});
const emit = defineEmits<{ 'update:modelValue': [value: number] }>();

function change(delta: number): void {
  const next = Math.min(props.max, Math.max(props.min, props.modelValue + delta));
  if (next !== props.modelValue) emit('update:modelValue', next);
}
</script>

<template>
  <div class="qty-stepper" :class="{ sm: small }" role="group" :aria-label="label">
    <button type="button" :aria-label="`Decrease ${label.toLowerCase()}`" :disabled="modelValue <= min" @click="change(-1)">
      <UiIcon name="minus" :size="small ? 12 : 14" />
    </button>
    <span aria-live="polite">{{ modelValue }}</span>
    <button type="button" :aria-label="`Increase ${label.toLowerCase()}`" :disabled="modelValue >= max" @click="change(1)">
      <UiIcon name="plus" :size="small ? 12 : 14" />
    </button>
  </div>
</template>
