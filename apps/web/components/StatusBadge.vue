<script setup lang="ts">
const props = defineProps<{ status: string | null | undefined; label?: string }>();
const fmt = useFormat();
</script>

<template>
  <span class="badge" :class="fmt.statusTone(props.status)">{{ label ?? fmt.statusLabel(props.status) }}</span>
</template>
