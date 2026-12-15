<script setup lang="ts">
const props = defineProps<{ page: number; totalPages: number; total: number; limit: number }>();
const emit = defineEmits<{ 'update:page': [page: number] }>();

const pages = computed(() => {
  const total = Math.max(1, props.totalPages);
  const current = Math.min(Math.max(1, props.page), total);
  const start = Math.max(1, Math.min(current - 2, total - 4));
  const end = Math.min(total, start + 4);
  const list: number[] = [];
  for (let i = start; i <= end; i += 1) list.push(i);
  return list;
});

const from = computed(() => (props.total === 0 ? 0 : (props.page - 1) * props.limit + 1));
const to = computed(() => Math.min(props.total, props.page * props.limit));

function go(page: number): void {
  if (page < 1 || page > Math.max(1, props.totalPages) || page === props.page) return;
  emit('update:page', page);
}
</script>

<template>
  <div class="pagination">
    <span>Showing {{ from }}–{{ to }} of {{ total }}</span>
    <div v-if="totalPages > 1" class="pagination-controls">
      <button type="button" aria-label="Previous page" :disabled="page <= 1" @click="go(page - 1)">
        <UiIcon name="chevron-left" :size="14" />
      </button>
      <button v-for="n in pages" :key="n" type="button" :class="{ active: n === page }" :aria-current="n === page ? 'page' : undefined" @click="go(n)">
        {{ n }}
      </button>
      <button type="button" aria-label="Next page" :disabled="page >= totalPages" @click="go(page + 1)">
        <UiIcon name="chevron-right" :size="14" />
      </button>
    </div>
  </div>
</template>
