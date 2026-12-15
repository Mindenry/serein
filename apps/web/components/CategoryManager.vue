<script setup lang="ts">
const props = defineProps<{ open: boolean; kind: 'products' | 'services' }>();
const emit = defineEmits<{ close: []; changed: [] }>();

const api = useApi();
const toast = useToast();
const confirmDialog = useConfirm();

interface CategoryRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  productCount?: number;
  serviceCount?: number;
}

const rows = ref<CategoryRow[]>([]);
const loading = ref(false);
const loadError = ref('');
const saving = ref(false);
const formError = ref('');
const editingId = ref<string | null>(null);
const form = reactive({ name: '', description: '', sortOrder: 0, isActive: true });

const endpoint = computed(() => (props.kind === 'products' ? '/admin/product-categories' : '/admin/service-categories'));
const countKey = computed(() => (props.kind === 'products' ? 'productCount' : 'serviceCount'));
const noun = computed(() => (props.kind === 'products' ? 'product' : 'service'));

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    rows.value = await api.get<CategoryRow[]>(endpoint.value);
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : 'Could not load categories.';
  } finally {
    loading.value = false;
  }
}

function resetForm(): void {
  editingId.value = null;
  Object.assign(form, { name: '', description: '', sortOrder: 0, isActive: true });
  formError.value = '';
}

function startEdit(row: CategoryRow): void {
  editingId.value = row.id;
  Object.assign(form, { name: row.name, description: row.description ?? '', sortOrder: row.sortOrder, isActive: row.isActive });
  formError.value = '';
}

async function save(): Promise<void> {
  formError.value = '';
  if (form.name.trim().length < 2) {
    formError.value = 'Category name must be at least 2 characters.';
    return;
  }
  saving.value = true;
  try {
    const payload = { name: form.name.trim(), description: form.description.trim(), sortOrder: Number(form.sortOrder) || 0, isActive: form.isActive };
    if (editingId.value) await api.patch(`${endpoint.value}/${editingId.value}`, payload);
    else await api.post(endpoint.value, payload);
    toast.success(editingId.value ? 'Category updated' : 'Category created');
    resetForm();
    await load();
    emit('changed');
  } catch (error) {
    formError.value = error instanceof Error ? error.message : 'Could not save the category.';
  } finally {
    saving.value = false;
  }
}

async function remove(row: CategoryRow): Promise<void> {
  const count = Number(row[countKey.value] ?? 0);
  const ok = await confirmDialog.confirm({
    title: `Delete “${row.name}”?`,
    message: count > 0 ? `This category still contains ${count} ${noun.value}(s). Move or archive them first — the server will refuse the delete.` : 'This category is empty and will be removed permanently.',
    confirmLabel: 'Delete category',
    tone: 'danger',
  });
  if (!ok) return;
  try {
    await api.del(`${endpoint.value}/${row.id}`);
    toast.success('Category deleted');
    if (editingId.value === row.id) resetForm();
    await load();
    emit('changed');
  } catch (error) {
    toast.error('Category was not deleted', error instanceof Error ? error.message : undefined);
  }
}

watch(
  () => props.open,
  (open) => {
    if (open) {
      resetForm();
      void load();
    }
  },
);
</script>

<template>
  <ModalShell :open="open" :title="kind === 'products' ? 'Product categories' : 'Service categories'" subtitle="Categories organise the public catalogue. Inactive categories are hidden from the storefront." size="wide" @close="emit('close')">
    <div class="stack-lg">
      <form class="subpanel" novalidate @submit.prevent="save">
        <h3>{{ editingId ? 'Edit category' : 'Add a category' }}</h3>
        <p v-if="formError" class="form-error" role="alert" style="margin-bottom: 10px">{{ formError }}</p>
        <div class="form-grid">
          <div class="field">
            <label class="label" for="cat-name">Name <span class="req">*</span></label>
            <input id="cat-name" v-model="form.name" class="input" type="text" maxlength="80" placeholder="e.g. Masks & treatments" />
          </div>
          <div class="field">
            <label class="label" for="cat-sort">Sort order</label>
            <input id="cat-sort" v-model.number="form.sortOrder" class="input" type="number" min="0" max="999" />
          </div>
          <div class="field span-2">
            <label class="label" for="cat-desc">Description</label>
            <input id="cat-desc" v-model="form.description" class="input" type="text" maxlength="500" placeholder="One short line shown on category headers" />
          </div>
          <label class="check span-2">
            <input v-model="form.isActive" type="checkbox" /> <span>Active — visible on the storefront</span>
          </label>
        </div>
        <div class="flex gap-8 wrap-flex" style="margin-top: 12px">
          <button type="submit" class="btn btn-primary btn-sm" :disabled="saving">{{ saving ? 'Saving…' : editingId ? 'Save category' : 'Add category' }}</button>
          <button v-if="editingId" type="button" class="btn btn-ghost btn-sm" @click="resetForm">Cancel edit</button>
        </div>
      </form>

      <div>
        <div class="flex between items-center" style="margin-bottom: 8px">
          <h3 style="font-size: 13.5px; font-weight: 600">Existing categories</h3>
          <button type="button" class="btn-link" style="min-height: 0; font-size: 12px" @click="load"><UiIcon name="refresh" :size="13" /> Refresh</button>
        </div>
        <div v-if="loading && rows.length === 0" class="loading-block" style="padding: 20px"><span class="spinner" /> Loading categories…</div>
        <div v-else-if="loadError" class="form-error">{{ loadError }}</div>
        <div v-else-if="rows.length === 0" class="admin-empty">No categories yet. Add the first one above.</div>
        <div v-else class="list-card">
          <div v-for="row in rows" :key="row.id" class="list-row">
            <div class="list-row-main">
              <strong>{{ row.name }} <span v-if="!row.isActive" class="badge neutral" style="margin-left: 4px">Inactive</span></strong>
              <span>{{ row.slug }} · {{ row[countKey] ?? 0 }} {{ noun }}(s) · order {{ row.sortOrder }}</span>
            </div>
            <button type="button" class="btn btn-outline btn-xs" @click="startEdit(row)">Edit</button>
            <button type="button" class="btn btn-ghost btn-xs" style="color: var(--danger)" @click="remove(row)">Delete</button>
          </div>
        </div>
      </div>
    </div>
  </ModalShell>
</template>
