<script setup lang="ts">
import type { Category, Paginated, ProductVariant } from '@serein/types';

definePageMeta({ layout: 'admin', middleware: 'admin' });

interface AdminProductRow {
  id: string;
  categoryId: string;
  categoryName: string;
  name: string;
  slug: string;
  shortDescription: string;
  imageUrl: string | null;
  isFeatured: boolean;
  isActive: boolean;
  createdAt: string;
  variants: ProductVariant[];
  fromPriceMinor: number;
  totalStock: number;
  availableStock: number;
}
interface AdminProductDetail {
  id: string;
  categoryId: string;
  name: string;
  slug: string;
  shortDescription: string;
  description: string;
  imageUrl: string | null;
  ingredients: string | null;
  howToUse: string | null;
  isFeatured: boolean;
  isActive: boolean;
  variants: ProductVariant[];
}

const api = useApi();
const fmt = useFormat();
const toast = useToast();

const { data: categoriesData, refresh: refreshCategories } = await useAsyncData('admin:product-categories', () =>
  api.get<Category[]>('/admin/product-categories').catch(() => [] as Category[]),
);
const categories = computed<Category[]>(() => categoriesData.value ?? []);

const searchInput = ref('');
const appliedSearch = ref('');
const categoryFilter = ref('');
const statusFilter = ref('');
const page = ref(1);

const query = computed(() => ({
  page: page.value,
  limit: 12,
  search: appliedSearch.value || undefined,
  categoryId: categoryFilter.value || undefined,
  status: statusFilter.value || undefined,
}));

const { data, pending, error, refresh } = await useAsyncData(
  'admin:products',
  () => api.get<Paginated<AdminProductRow>>('/admin/products', query.value),
  { watch: [query] },
);

watch([categoryFilter, statusFilter], () => {
  page.value = 1;
});

function submitSearch(): void {
  appliedSearch.value = searchInput.value.trim();
  page.value = 1;
}

function clearFilters(): void {
  searchInput.value = '';
  appliedSearch.value = '';
  categoryFilter.value = '';
  statusFilter.value = '';
  page.value = 1;
}

const categoryOpen = ref(false);
async function onCategoriesChanged(): Promise<void> {
  await refreshCategories();
  await refresh();
}

// Product form
const formOpen = ref(false);
const editingId = ref<string | null>(null);
const formLoading = ref(false);
const saving = ref(false);
const formError = ref('');
const variants = ref<ProductVariant[]>([]);
const form = reactive({
  name: '',
  categoryId: '',
  shortDescription: '',
  description: '',
  imageUrl: '',
  ingredients: '',
  howToUse: '',
  isFeatured: false,
  isActive: true,
});

// Variant editor
const variantMode = ref<'none' | 'create-opening' | 'add' | 'edit'>('none');
const editingVariantId = ref<string | null>(null);
const variantSaving = ref(false);
const variantError = ref('');
const variantDraft = reactive({
  name: '',
  sku: '',
  barcode: '',
  costPrice: '',
  sellingPrice: '',
  stockQuantity: 0,
  lowStockThreshold: 5,
  isActive: true,
});

function resetVariantDraft(): void {
  Object.assign(variantDraft, { name: '', sku: '', barcode: '', costPrice: '', sellingPrice: '', stockQuantity: 0, lowStockThreshold: 5, isActive: true });
  variantError.value = '';
  editingVariantId.value = null;
}

function openCreate(): void {
  editingId.value = null;
  Object.assign(form, { name: '', categoryId: categories.value[0]?.id ?? '', shortDescription: '', description: '', imageUrl: '', ingredients: '', howToUse: '', isFeatured: false, isActive: true });
  variants.value = [];
  formError.value = '';
  resetVariantDraft();
  variantMode.value = 'create-opening';
  formOpen.value = true;
}

async function openEdit(product: AdminProductRow): Promise<void> {
  editingId.value = product.id;
  formError.value = '';
  variants.value = [];
  variantMode.value = 'none';
  resetVariantDraft();
  formOpen.value = true;
  formLoading.value = true;
  try {
    const detail = await api.get<AdminProductDetail>(`/admin/products/${product.id}`);
    Object.assign(form, {
      name: detail.name,
      categoryId: detail.categoryId,
      shortDescription: detail.shortDescription,
      description: detail.description,
      imageUrl: detail.imageUrl ?? '',
      ingredients: detail.ingredients ?? '',
      howToUse: detail.howToUse ?? '',
      isFeatured: detail.isFeatured,
      isActive: detail.isActive,
    });
    variants.value = detail.variants;
  } catch (err) {
    formError.value = err instanceof Error ? err.message : 'Could not load the product.';
  } finally {
    formLoading.value = false;
  }
}

async function reloadDetail(): Promise<void> {
  if (!editingId.value) return;
  const detail = await api.get<AdminProductDetail>(`/admin/products/${editingId.value}`);
  variants.value = detail.variants;
}

function validateVariantDraft(): string | null {
  if (variantDraft.name.trim().length < 1) return 'Enter a variant name (e.g. 30 ml).';
  if (!/^[A-Za-z0-9_-]{3,40}$/.test(variantDraft.sku.trim())) return 'SKU must be 3–40 characters: letters, numbers, hyphen or underscore.';
  if (!/^\d+(\.\d{1,2})?$/.test(String(variantDraft.costPrice))) return 'Enter a valid cost price with up to two decimals.';
  if (!/^\d+(\.\d{1,2})?$/.test(String(variantDraft.sellingPrice))) return 'Enter a valid selling price with up to two decimals.';
  if (variantMode.value === 'add' || variantMode.value === 'create-opening') {
    if (!Number.isInteger(Number(variantDraft.stockQuantity)) || Number(variantDraft.stockQuantity) < 0) return 'Opening stock must be a whole number of zero or more.';
  }
  if (!Number.isInteger(Number(variantDraft.lowStockThreshold)) || Number(variantDraft.lowStockThreshold) < 0) return 'Low stock threshold must be a whole number of zero or more.';
  return null;
}

function startAddVariant(): void {
  resetVariantDraft();
  variantMode.value = 'add';
}

function startEditVariant(variant: ProductVariant): void {
  resetVariantDraft();
  Object.assign(variantDraft, {
    name: variant.name,
    sku: variant.sku,
    barcode: variant.barcode ?? '',
    costPrice: variant.costPrice ?? '',
    sellingPrice: variant.sellingPrice,
    stockQuantity: variant.stockQuantity,
    lowStockThreshold: variant.lowStockThreshold,
    isActive: variant.isActive,
  });
  editingVariantId.value = variant.id;
  variantMode.value = 'edit';
}

async function saveVariant(): Promise<void> {
  if (!editingId.value) return;
  variantError.value = validateVariantDraft() ?? '';
  if (variantError.value) return;
  variantSaving.value = true;
  try {
    const base = {
      name: variantDraft.name.trim(),
      sku: variantDraft.sku.trim(),
      barcode: variantDraft.barcode.trim(),
      costPrice: String(variantDraft.costPrice),
      sellingPrice: String(variantDraft.sellingPrice),
      lowStockThreshold: Number(variantDraft.lowStockThreshold),
      isActive: variantDraft.isActive,
    };
    if (variantMode.value === 'edit' && editingVariantId.value) {
      await api.patch(`/admin/variants/${editingVariantId.value}`, base);
      toast.success('Variant updated');
    } else {
      await api.post(`/admin/products/${editingId.value}/variants`, { ...base, stockQuantity: Number(variantDraft.stockQuantity) });
      toast.success('Variant added', 'Opening stock was recorded as a PURCHASE_IN movement.');
    }
    variantMode.value = 'none';
    resetVariantDraft();
    await reloadDetail();
    await refresh();
  } catch (err) {
    variantError.value = err instanceof Error ? err.message : 'Could not save the variant.';
  } finally {
    variantSaving.value = false;
  }
}

async function saveProduct(): Promise<void> {
  formError.value = '';
  if (form.name.trim().length < 2) return void (formError.value = 'Enter a product name.');
  if (!form.categoryId) return void (formError.value = 'Choose a category.');
  if (form.shortDescription.trim().length < 5) return void (formError.value = 'Add a short description (at least 5 characters).');
  if (form.description.trim().length < 10) return void (formError.value = 'Add a full description (at least 10 characters).');
  const payload: Record<string, unknown> = {
    name: form.name.trim(),
    categoryId: form.categoryId,
    shortDescription: form.shortDescription.trim(),
    description: form.description.trim(),
    imageUrl: form.imageUrl.trim(),
    ingredients: form.ingredients.trim(),
    howToUse: form.howToUse.trim(),
    isFeatured: form.isFeatured,
    isActive: form.isActive,
  };
  saving.value = true;
  try {
    if (!editingId.value) {
      const variantIssue = validateVariantDraft();
      if (variantIssue) {
        formError.value = variantIssue;
        return;
      }
      payload.variants = [
        {
          name: variantDraft.name.trim(),
          sku: variantDraft.sku.trim(),
          barcode: variantDraft.barcode.trim(),
          costPrice: String(variantDraft.costPrice),
          sellingPrice: String(variantDraft.sellingPrice),
          stockQuantity: Number(variantDraft.stockQuantity),
          lowStockThreshold: Number(variantDraft.lowStockThreshold),
          isActive: variantDraft.isActive,
        },
      ];
      await api.post('/admin/products', payload);
      toast.success('Product created', 'Opening stock was recorded as a PURCHASE_IN movement.');
    } else {
      await api.patch(`/admin/products/${editingId.value}`, payload);
      toast.success('Product updated');
    }
    formOpen.value = false;
    await refresh();
  } catch (err) {
    formError.value = err instanceof Error ? err.message : 'Could not save the product.';
  } finally {
    saving.value = false;
  }
}

useHead({ title: 'Products' });
</script>

<template>
  <div>
    <div class="admin-page-head">
      <div>
        <h1>Products</h1>
        <p>Manage the storefront catalogue, variants, pricing and visibility. Stock quantities change only through recorded inventory movements.</p>
      </div>
      <div class="admin-page-actions">
        <button type="button" class="btn btn-outline btn-sm" @click="categoryOpen = true"><UiIcon name="filter" :size="15" /> Categories</button>
        <button type="button" class="btn btn-primary btn-sm" @click="openCreate"><UiIcon name="plus" :size="15" /> New product</button>
      </div>
    </div>

    <div class="admin-card">
      <form class="admin-filters" @submit.prevent="submitSearch">
        <div class="search-input">
          <UiIcon name="search" :size="16" />
          <input v-model="searchInput" class="input" type="search" placeholder="Search products…" aria-label="Search products" />
        </div>
        <select v-model="categoryFilter" class="select" aria-label="Filter by category">
          <option value="">All categories</option>
          <option v-for="category in categories" :key="category.id" :value="category.id">{{ category.name }}</option>
        </select>
        <select v-model="statusFilter" class="select" aria-label="Filter by status">
          <option value="">Active &amp; inactive</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>
        <button type="submit" class="btn btn-primary btn-sm">Search</button>
        <button type="button" class="btn btn-ghost btn-sm" @click="clearFilters">Clear</button>
      </form>

      <div v-if="pending && !data" class="loading-block"><span class="spinner" /> Loading products…</div>
      <div v-else-if="error" class="admin-empty">
        <strong>Products could not be loaded.</strong>
        <p style="margin: 6px 0 12px">{{ error.message }}</p>
        <button type="button" class="btn btn-primary btn-sm" @click="refresh()">Try again</button>
      </div>
      <template v-else-if="data">
        <div v-if="data.items.length === 0" class="admin-empty">
          <strong>No products match these filters.</strong>
          Clear the filters or create a new product.
        </div>
        <div v-else class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th scope="col">Product</th>
                <th scope="col">Category</th>
                <th class="num" scope="col">Variants</th>
                <th class="num" scope="col">From</th>
                <th class="num" scope="col">Available / on hand</th>
                <th scope="col">Visibility</th>
                <th class="actions" scope="col">Action</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="product in data.items" :key="product.id">
                <td>
                  <div class="flex items-center gap-12">
                    <img :src="product.imageUrl || '/images/products/serum.jpg'" :alt="product.name" width="44" height="52" style="width: 44px; height: 52px; object-fit: cover; border-radius: 6px; flex-shrink: 0" />
                    <div><span class="cell-main">{{ product.name }}</span><span class="cell-sub">/shop/{{ product.slug }}</span></div>
                  </div>
                </td>
                <td>{{ product.categoryName }}</td>
                <td class="num">{{ product.variants.length }}</td>
                <td class="num">{{ fmt.minorToTHB(product.fromPriceMinor) }}</td>
                <td class="num">
                  <span :style="{ color: product.availableStock <= 0 ? 'var(--danger)' : undefined }">{{ product.availableStock }}</span> / {{ product.totalStock }}
                </td>
                <td>
                  <span class="badge" :class="product.isActive ? 'success' : 'neutral'">{{ product.isActive ? 'Active' : 'Inactive' }}</span>
                  <span v-if="product.isFeatured" class="badge bronze" style="margin-left: 4px">Featured</span>
                </td>
                <td class="actions"><button type="button" class="btn btn-outline btn-xs" @click="openEdit(product)">Edit</button></td>
              </tr>
            </tbody>
          </table>
        </div>
        <PaginationBar v-if="data.totalPages > 1" :page="data.page" :total-pages="data.totalPages" :total="data.total" :limit="data.limit" @update:page="(value) => (page = value)" />
      </template>
    </div>

    <ModalShell :open="formOpen" :title="editingId ? 'Edit product' : 'New product'" :subtitle="editingId ? 'Update details and manage variants and prices.' : 'Create the product and its first variant with opening stock.'" size="xl" @close="formOpen = false">
      <div v-if="formLoading" class="loading-block"><span class="spinner" /> Loading product…</div>
      <div v-else class="stack-lg">
        <form class="form-stack" novalidate @submit.prevent="saveProduct">
          <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
          <div class="form-grid">
            <div class="field">
              <label class="label" for="prod-name">Name <span class="req">*</span></label>
              <input id="prod-name" v-model="form.name" class="input" type="text" maxlength="120" placeholder="e.g. Renewal Serum" />
            </div>
            <div class="field">
              <label class="label" for="prod-cat">Category <span class="req">*</span></label>
              <select id="prod-cat" v-model="form.categoryId" class="select">
                <option value="" disabled>Choose a category</option>
                <option v-for="category in categories" :key="category.id" :value="category.id">{{ category.name }}</option>
              </select>
            </div>
            <div class="field span-2">
              <label class="label" for="prod-short">Short description <span class="req">*</span></label>
              <input id="prod-short" v-model="form.shortDescription" class="input" type="text" maxlength="240" placeholder="One or two lines for product cards" />
            </div>
            <div class="field span-2">
              <label class="label" for="prod-desc">Full description <span class="req">*</span></label>
              <textarea id="prod-desc" v-model="form.description" class="textarea" rows="4" maxlength="5000" />
            </div>
            <div class="field span-2">
              <label class="label" for="prod-image">Image URL</label>
              <input id="prod-image" v-model="form.imageUrl" class="input" type="text" maxlength="500" placeholder="/images/products/serum.jpg or https://…" />
            </div>
            <div class="field">
              <label class="label" for="prod-ingredients">Ingredients <span class="muted">(optional)</span></label>
              <textarea id="prod-ingredients" v-model="form.ingredients" class="textarea" rows="2" maxlength="2000" />
            </div>
            <div class="field">
              <label class="label" for="prod-how">How to use <span class="muted">(optional)</span></label>
              <textarea id="prod-how" v-model="form.howToUse" class="textarea" rows="2" maxlength="2000" />
            </div>
            <label class="check"><input v-model="form.isFeatured" type="checkbox" /> <span>Featured on the homepage</span></label>
            <label class="check"><input v-model="form.isActive" type="checkbox" /> <span>Active — visible and purchasable on the storefront</span></label>
          </div>

          <div v-if="!editingId" class="subpanel">
            <h3>Opening variant <span style="font-weight: 400; color: var(--muted)">(required)</span></h3>
            <p v-if="variantError" class="form-error" role="alert" style="margin-bottom: 10px">{{ variantError }}</p>
            <div class="form-grid">
              <div class="field">
                <label class="label" for="v-name">Variant name <span class="req">*</span></label>
                <input id="v-name" v-model="variantDraft.name" class="input" type="text" maxlength="80" placeholder="e.g. 30 ml" />
              </div>
              <div class="field">
                <label class="label" for="v-sku">SKU <span class="req">*</span></label>
                <input id="v-sku" v-model="variantDraft.sku" class="input mono" type="text" maxlength="40" placeholder="SER-029-30" />
              </div>
              <div class="field">
                <label class="label" for="v-cost">Cost price (THB) <span class="req">*</span></label>
                <input id="v-cost" v-model="variantDraft.costPrice" class="input" type="text" inputmode="decimal" placeholder="980.00" />
              </div>
              <div class="field">
                <label class="label" for="v-price">Selling price (THB) <span class="req">*</span></label>
                <input id="v-price" v-model="variantDraft.sellingPrice" class="input" type="text" inputmode="decimal" placeholder="2490.00" />
              </div>
              <div class="field">
                <label class="label" for="v-stock">Opening stock</label>
                <input id="v-stock" v-model.number="variantDraft.stockQuantity" class="input" type="number" min="0" step="1" />
                <span class="hint">Recorded as a PURCHASE_IN inventory movement.</span>
              </div>
              <div class="field">
                <label class="label" for="v-low">Low-stock threshold</label>
                <input id="v-low" v-model.number="variantDraft.lowStockThreshold" class="input" type="number" min="0" step="1" />
              </div>
              <div class="field">
                <label class="label" for="v-barcode">Barcode <span class="muted">(optional)</span></label>
                <input id="v-barcode" v-model="variantDraft.barcode" class="input mono" type="text" maxlength="60" />
              </div>
            </div>
          </div>

          <div v-if="editingId" class="subpanel">
            <div class="flex between items-center gap-12 wrap-flex" style="margin-bottom: 6px">
              <h3 style="margin: 0">Variants &amp; pricing</h3>
              <button v-if="variantMode === 'none' || variantMode === 'edit'" type="button" class="btn btn-outline btn-sm" @click="startAddVariant"><UiIcon name="plus" :size="14" /> Add variant</button>
            </div>
            <p class="hint" style="margin-bottom: 8px">Stock cannot be edited here — use <NuxtLink to="/admin/inventory" style="text-decoration: underline">Inventory</NuxtLink> so every change has a movement record.</p>
            <div v-for="variant in variants" :key="variant.id" class="order-item-row">
              <div class="oi-main">
                <strong>{{ variant.name }} <span v-if="!variant.isActive" class="badge neutral" style="margin-left: 4px">Inactive</span></strong>
                <span class="mono">{{ variant.sku }}</span>
                <span>{{ fmt.money(variant.sellingPrice) }} · cost {{ fmt.money(variant.costPrice) }} · on hand {{ variant.stockQuantity }} · reserved {{ variant.reservedQuantity }} · threshold {{ variant.lowStockThreshold }}</span>
              </div>
              <button type="button" class="btn btn-outline btn-xs" :disabled="variantMode === 'add' && false" @click="startEditVariant(variant)">Edit</button>
            </div>
            <div v-if="variants.length === 0" class="hint">No variants yet. Add a variant so the product can be sold.</div>

            <div v-if="variantMode === 'add' || variantMode === 'edit'" class="subpanel" style="margin-top: 14px; background: #fff">
              <h3>{{ variantMode === 'edit' ? `Edit variant · ${variantDraft.sku}` : 'New variant' }}</h3>
              <p v-if="variantError" class="form-error" role="alert" style="margin-bottom: 10px">{{ variantError }}</p>
              <div class="form-grid">
                <div class="field">
                  <label class="label" for="ve-name">Variant name <span class="req">*</span></label>
                  <input id="ve-name" v-model="variantDraft.name" class="input" type="text" maxlength="80" />
                </div>
                <div class="field">
                  <label class="label" for="ve-sku">SKU <span class="req">*</span></label>
                  <input id="ve-sku" v-model="variantDraft.sku" class="input mono" type="text" maxlength="40" />
                </div>
                <div class="field">
                  <label class="label" for="ve-cost">Cost price (THB) <span class="req">*</span></label>
                  <input id="ve-cost" v-model="variantDraft.costPrice" class="input" type="text" inputmode="decimal" />
                </div>
                <div class="field">
                  <label class="label" for="ve-price">Selling price (THB) <span class="req">*</span></label>
                  <input id="ve-price" v-model="variantDraft.sellingPrice" class="input" type="text" inputmode="decimal" />
                </div>
                <div v-if="variantMode === 'add'" class="field">
                  <label class="label" for="ve-stock">Opening stock</label>
                  <input id="ve-stock" v-model.number="variantDraft.stockQuantity" class="input" type="number" min="0" step="1" />
                </div>
                <div class="field">
                  <label class="label" for="ve-low">Low-stock threshold</label>
                  <input id="ve-low" v-model.number="variantDraft.lowStockThreshold" class="input" type="number" min="0" step="1" />
                </div>
                <div class="field">
                  <label class="label" for="ve-barcode">Barcode</label>
                  <input id="ve-barcode" v-model="variantDraft.barcode" class="input mono" type="text" maxlength="60" />
                </div>
                <label class="check" style="align-self: end; padding-bottom: 10px"><input v-model="variantDraft.isActive" type="checkbox" /> <span>Variant active</span></label>
              </div>
              <div class="flex gap-8" style="margin-top: 10px">
                <button type="button" class="btn btn-primary btn-sm" :disabled="variantSaving" @click="saveVariant">{{ variantSaving ? 'Saving…' : variantMode === 'edit' ? 'Save variant' : 'Add variant' }}</button>
                <button type="button" class="btn btn-ghost btn-sm" @click="variantMode = 'none'; resetVariantDraft()">Cancel</button>
              </div>
            </div>
          </div>

          <div class="flex gap-8" style="margin-top: 4px">
            <button type="submit" class="btn btn-primary" :disabled="saving">{{ saving ? 'Saving…' : editingId ? 'Save product details' : 'Create product' }}</button>
            <button type="button" class="btn btn-ghost" @click="formOpen = false">Close</button>
          </div>
        </form>
      </div>
    </ModalShell>

    <CategoryManager :open="categoryOpen" kind="products" @close="categoryOpen = false" @changed="onCategoriesChanged" />
  </div>
</template>
