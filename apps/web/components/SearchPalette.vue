<script setup lang="ts">
import type { Paginated, ProductSummary, ServiceSummary } from '@serein/types';

const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{ close: [] }>();

const api = useApi();
const auth = useAuth();

interface PaletteItem {
  label: string;
  detail: string;
  group: 'Pages' | 'Treatments' | 'Products';
  to: string;
}

const query = ref('');
const activeIndex = ref(0);
const input = ref<HTMLInputElement | null>(null);
const listEl = ref<HTMLElement | null>(null);
const catalog = ref<PaletteItem[]>([]);
const catalogLoaded = ref(false);

const accountTarget = computed(() => (auth.isAuthenticated.value ? homeForRole(auth.role.value) : '/login'));

const pages = computed<PaletteItem[]>(() => [
  { label: 'Book a treatment', detail: 'Choose a practitioner and time', group: 'Pages', to: '/booking' },
  { label: 'Treatments', detail: 'The full ritual menu', group: 'Pages', to: '/services' },
  { label: 'Shop the collection', detail: 'Skincare, body, fragrance', group: 'Pages', to: '/shop' },
  { label: 'Offers & rewards', detail: 'Current studio promotions', group: 'Pages', to: '/promotions' },
  { label: 'Our story', detail: 'About the studio', group: 'Pages', to: '/about' },
  { label: 'Visit the studio', detail: 'Sukhumvit 31, Bangkok', group: 'Pages', to: '/contact' },
  { label: auth.isAuthenticated.value ? 'Your account' : 'Sign in', detail: 'Appointments, orders, membership', group: 'Pages', to: accountTarget.value },
]);

const results = computed<PaletteItem[]>(() => {
  const q = query.value.trim().toLowerCase();
  const pool = [...pages.value, ...catalog.value];
  if (!q) return pages.value.slice(0, 6);
  return pool
    .filter((item) => item.label.toLowerCase().includes(q) || item.detail.toLowerCase().includes(q))
    .slice(0, 8);
});

async function loadCatalog(): Promise<void> {
  if (catalogLoaded.value) return;
  catalogLoaded.value = true;
  try {
    const [services, products] = await Promise.all([
      api.get<ServiceSummary[]>('/public/services', { sort: 'name_asc' }),
      api.get<Paginated<ProductSummary>>('/public/products', { limit: 48, sort: 'name_asc' }),
    ]);
    catalog.value = [
      ...services.map((service) => ({
        label: service.name,
        detail: `${service.durationMinutes} min · treatments`,
        group: 'Treatments' as const,
        to: `/services/${service.slug}`,
      })),
      ...products.items.map((product) => ({
        label: product.name,
        detail: product.inStock ? `From ${product.fromPrice}` : 'Sold out',
        group: 'Products' as const,
        to: `/shop/${product.slug}`,
      })),
    ];
  } catch {
    // Offline or API down: pages stay searchable.
  }
}

watch(
  () => props.open,
  async (open) => {
    if (open) {
      query.value = '';
      activeIndex.value = 0;
      await loadCatalog();
      await nextTick();
      input.value?.focus();
    }
  },
);

watch(results, () => {
  activeIndex.value = 0;
});

function move(delta: number): void {
  if (!results.value.length) return;
  activeIndex.value = (activeIndex.value + delta + results.value.length) % results.value.length;
  nextTick(() => {
    listEl.value?.querySelector(`#palette-option-${activeIndex.value}`)?.scrollIntoView({ block: 'nearest' });
  });
}

async function choose(index = activeIndex.value): Promise<void> {
  const item = results.value[index];
  if (!item) return;
  emit('close');
  await navigateTo(item.to);
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    move(1);
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    move(-1);
  } else if (event.key === 'Enter') {
    event.preventDefault();
    void choose();
  } else if (event.key === 'Escape') {
    event.preventDefault();
    emit('close');
  } else if (event.key === 'Tab') {
    // The dialog is a single-focus surface: keep focus on the input.
    event.preventDefault();
    input.value?.focus();
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition name="palette">
      <div v-if="props.open" class="palette-backdrop" @mousedown.prevent.self="emit('close')">
        <div
          class="palette-dialog"
          role="dialog"
          aria-modal="true"
          aria-label="Search SEREIN"
          @keydown="onKeydown"
        >
          <div class="palette-input-row">
            <UiIcon name="search" :size="18" />
            <input
              ref="input"
              v-model="query"
              class="palette-input"
              type="text"
              role="combobox"
              aria-expanded="true"
              aria-controls="palette-list"
              aria-autocomplete="list"
              :aria-activedescendant="results.length ? `palette-option-${activeIndex}` : undefined"
              placeholder="Search treatments, products and pages"
              autocomplete="off"
            />
            <kbd class="palette-esc" aria-hidden="true">esc</kbd>
          </div>

          <ul id="palette-list" ref="listEl" class="palette-list" role="listbox" aria-label="Search results">
            <li
              v-for="(item, index) in results"
              :key="`${item.group}:${item.to}`"
              :id="`palette-option-${index}`"
              role="option"
              class="palette-option"
              :class="{ active: index === activeIndex }"
              :aria-selected="index === activeIndex"
              @mouseenter="activeIndex = index"
              @click="choose(index)"
            >
              <span class="palette-option-group">{{ item.group }}</span>
              <span class="palette-option-label">{{ item.label }}</span>
              <span class="palette-option-detail">{{ item.detail }}</span>
              <UiIcon name="arrow-right" :size="15" class="palette-option-arrow" />
            </li>
            <li v-if="results.length === 0" class="palette-empty" role="presentation">
              Nothing matches “{{ query }}”.
            </li>
          </ul>

          <div class="palette-foot">
            <span><kbd>↑</kbd><kbd>↓</kbd> to move</span>
            <span><kbd>↵</kbd> to open</span>
            <span class="palette-foot-brand">SEREIN</span>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
