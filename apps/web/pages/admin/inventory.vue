<script setup lang="ts">
import type { Category, InventoryMovement, InventoryVariantRow, Paginated, Supplier } from '@serein/types';

definePageMeta({ layout: 'admin', middleware: 'admin' });

const api = useApi();
const fmt = useFormat();
const toast = useToast();
const auth = useAuth();
const route = useRoute();

const tab = ref<'stock' | 'movements' | 'suppliers'>('stock');
const categories = await api.get<Category[]>('/admin/product-categories').catch(() => [] as Category[]);

// Stock tab
const stockSearchInput = ref('');
const stockSearch = ref('');
const lowStockOnly = ref(route.query.lowStock === 'true');
const stockCategory = ref('');
const stockPage = ref(1);
const stockQuery = computed(() => ({
  page: stockPage.value,
  limit: 12,
  search: stockSearch.value || undefined,
  lowStock: lowStockOnly.value ? 'true' : undefined,
  categoryId: stockCategory.value || undefined,
}));
const { data: stock, pending: stockPending, error: stockError, refresh: refreshStock } = await useAsyncData(
  'admin:inventory',
  () => api.get<Paginated<InventoryVariantRow>>('/admin/inventory', stockQuery.value),
  { watch: [stockQuery] },
);
watch([lowStockOnly, stockCategory], () => {
  stockPage.value = 1;
});

function submitStockSearch(): void {
  stockSearch.value = stockSearchInput.value.trim();
  stockPage.value = 1;
}

// Movements tab
const movementSearchInput = ref('');
const movementSearch = ref('');
const movementType = ref('');
const movementPage = ref(1);
const movementQuery = computed(() => ({
  page: movementPage.value,
  limit: 15,
  search: movementSearch.value || undefined,
  type: movementType.value || undefined,
}));
const { data: movements, pending: movementsPending, error: movementsError, refresh: refreshMovements } = await useAsyncData(
  'admin:inventory:movements',
  () => api.get<Paginated<InventoryMovement>>('/admin/inventory/movements', movementQuery.value),
  { watch: [movementQuery] },
);
watch(movementType, () => {
  movementPage.value = 1;
});
function submitMovementSearch(): void {
  movementSearch.value = movementSearchInput.value.trim();
  movementPage.value = 1;
}

// Suppliers tab
const { data: suppliers, pending: suppliersPending, error: suppliersError, refresh: refreshSuppliers } = await useAsyncData(
  'admin:suppliers',
  () => api.get<Supplier[]>('/admin/suppliers'),
);
const supplierModalOpen = ref(false);
const supplierEditingId = ref<string | null>(null);
const supplierSaving = ref(false);
const supplierError = ref('');
const supplierForm = reactive({ name: '', contactName: '', email: '', phone: '', address: '', notes: '', isActive: true });

function openSupplierCreate(): void {
  supplierEditingId.value = null;
  Object.assign(supplierForm, { name: '', contactName: '', email: '', phone: '', address: '', notes: '', isActive: true });
  supplierError.value = '';
  supplierModalOpen.value = true;
}
function openSupplierEdit(supplier: Supplier): void {
  supplierEditingId.value = supplier.id;
  Object.assign(supplierForm, { name: supplier.name, contactName: supplier.contactName ?? '', email: supplier.email ?? '', phone: supplier.phone ?? '', address: supplier.address ?? '', notes: supplier.notes ?? '', isActive: supplier.isActive });
  supplierError.value = '';
  supplierModalOpen.value = true;
}
async function saveSupplier(): Promise<void> {
  supplierError.value = '';
  if (supplierForm.name.trim().length < 2) return void (supplierError.value = 'Enter the supplier name.');
  if (supplierForm.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supplierForm.email.trim())) return void (supplierError.value = 'Enter a valid email address or leave it blank.');
  supplierSaving.value = true;
  try {
    const payload = { ...supplierForm, name: supplierForm.name.trim(), contactName: supplierForm.contactName.trim(), email: supplierForm.email.trim(), phone: supplierForm.phone.trim(), address: supplierForm.address.trim(), notes: supplierForm.notes.trim() };
    if (supplierEditingId.value) await api.patch(`/admin/suppliers/${supplierEditingId.value}`, payload);
    else await api.post('/admin/suppliers', payload);
    supplierModalOpen.value = false;
    toast.success(supplierEditingId.value ? 'Supplier updated' : 'Supplier added');
    await refreshSuppliers();
  } catch (err) {
    supplierError.value = err instanceof Error ? err.message : 'Could not save the supplier.';
  } finally {
    supplierSaving.value = false;
  }
}

// Adjust stock modal
const adjustOpen = ref(false);
const adjustRow = ref<InventoryVariantRow | null>(null);
const adjustError = ref('');
const adjusting = ref(false);
const adjustForm = reactive({ type: 'PURCHASE_IN' as 'PURCHASE_IN' | 'RETURN_IN' | 'ADJUSTMENT', quantity: 1, note: '', unitCost: '', supplierId: '' });

function openAdjust(row: InventoryVariantRow, type: 'PURCHASE_IN' | 'RETURN_IN' | 'ADJUSTMENT' = 'PURCHASE_IN'): void {
  adjustRow.value = row;
  adjustError.value = '';
  Object.assign(adjustForm, { type, quantity: type === 'ADJUSTMENT' ? -1 : 1, note: '', unitCost: '', supplierId: '' });
  adjustOpen.value = true;
}

async function submitAdjust(): Promise<void> {
  if (!adjustRow.value || adjusting.value) return;
  adjustError.value = '';
  const quantity = Number(adjustForm.quantity);
  if (!Number.isInteger(quantity) || quantity === 0) return void (adjustError.value = 'Quantity must be a non-zero whole number.');
  if ((adjustForm.type === 'PURCHASE_IN' || adjustForm.type === 'RETURN_IN') && quantity < 0) return void (adjustError.value = 'Purchases and returns must use a positive quantity.');
  if (adjustForm.note.trim().length < 3) return void (adjustError.value = 'Add a short note (at least 3 characters) for the audit trail.');
  if (adjustForm.unitCost.trim() && !/^\d+(\.\d{1,2})?$/.test(adjustForm.unitCost.trim())) return void (adjustError.value = 'Unit cost must be a valid amount with up to two decimals.');
  adjusting.value = true;
  try {
    const result = await api.post<{ stockBefore: number; stockAfter: number }>(`/admin/inventory/${adjustRow.value.id}/adjust`, {
      type: adjustForm.type,
      quantity,
      note: adjustForm.note.trim(),
      unitCost: adjustForm.unitCost.trim() || undefined,
      supplierId: adjustForm.type === 'PURCHASE_IN' && adjustForm.supplierId ? adjustForm.supplierId : undefined,
    });
    adjustOpen.value = false;
    toast.success('Stock adjusted', `${adjustRow.value.productName} — ${adjustRow.value.variantName}: ${result.stockBefore} → ${result.stockAfter}. Movement recorded.`);
    await Promise.all([refreshStock(), refreshMovements()]);
  } catch (err) {
    adjustError.value = err instanceof Error ? err.message : 'Could not adjust stock.';
  } finally {
    adjusting.value = false;
  }
}

function movementTone(type: string): string {
  if (type === 'PURCHASE_IN' || type === 'RETURN_IN') return 'success';
  if (type === 'SALE_OUT') return 'info';
  if (type === 'ADJUSTMENT') return 'warning';
  return 'neutral';
}

useHead({ title: 'Inventory' });
</script>

<template>
  <div>
    <div class="admin-page-head">
      <div>
        <h1>Inventory</h1>
        <p>Every stock change is recorded as a movement. Available stock is on hand minus units reserved by unpaid orders; negative stock is blocked.</p>
      </div>
      <div class="admin-page-actions">
        <button type="button" class="btn btn-outline btn-sm" @click="tab = 'stock'; refreshStock()"><UiIcon name="refresh" :size="15" /> Refresh</button>
      </div>
    </div>

    <div class="admin-tabs" role="tablist" aria-label="Inventory sections">
      <button type="button" role="tab" class="admin-tab" :class="{ active: tab === 'stock' }" :aria-selected="tab === 'stock'" @click="tab = 'stock'">Stock levels</button>
      <button type="button" role="tab" class="admin-tab" :class="{ active: tab === 'movements' }" :aria-selected="tab === 'movements'" @click="tab = 'movements'">Movement history</button>
      <button type="button" role="tab" class="admin-tab" :class="{ active: tab === 'suppliers' }" :aria-selected="tab === 'suppliers'" @click="tab = 'suppliers'">Suppliers</button>
    </div>

    <!-- Stock -->
    <div v-if="tab === 'stock'" class="admin-card">
      <form class="admin-filters" @submit.prevent="submitStockSearch">
        <div class="search-input">
          <UiIcon name="search" :size="16" />
          <input v-model="stockSearchInput" class="input" type="search" placeholder="Product, variant, SKU or barcode…" aria-label="Search inventory" />
        </div>
        <select v-model="stockCategory" class="select" aria-label="Filter by category">
          <option value="">All categories</option>
          <option v-for="category in categories" :key="category.id" :value="category.id">{{ category.name }}</option>
        </select>
        <label class="check" style="padding: 0 4px"><input v-model="lowStockOnly" type="checkbox" /> <span>Low stock only</span></label>
        <button type="submit" class="btn btn-primary btn-sm">Search</button>
      </form>

      <div v-if="stockPending && !stock" class="loading-block"><span class="spinner" /> Loading stock…</div>
      <div v-else-if="stockError" class="admin-empty">
        <strong>Inventory could not be loaded.</strong>
        <p style="margin: 6px 0 12px">{{ stockError.message }}</p>
        <button type="button" class="btn btn-primary btn-sm" @click="refreshStock()">Try again</button>
      </div>
      <template v-else-if="stock">
        <div v-if="stock.items.length === 0" class="admin-empty">
          <strong>No inventory items match these filters.</strong>
          Add products with variants under Products to start tracking stock.
        </div>
        <div v-else class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th scope="col">Product / variant</th>
                <th scope="col">SKU</th>
                <th scope="col">Category</th>
                <th class="num" scope="col">On hand</th>
                <th class="num" scope="col">Reserved</th>
                <th class="num" scope="col">Available</th>
                <th class="num" scope="col">Threshold</th>
                <th class="num" scope="col">Cost</th>
                <th class="num" scope="col">Stock value</th>
                <th scope="col">Status</th>
                <th v-if="auth.can('inventory:write')" class="actions" scope="col">Action</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in stock.items" :key="row.id">
                <td>
                  <div class="flex items-center gap-12">
                    <img :src="row.imageUrl || '/images/products/serum.jpg'" :alt="row.productName" width="36" height="42" style="width: 36px; height: 42px; object-fit: cover; border-radius: 5px; flex-shrink: 0" />
                    <div><span class="cell-main">{{ row.productName }}</span><span class="cell-sub">{{ row.variantName }}{{ !row.isActive ? ' · inactive' : '' }}</span></div>
                  </div>
                </td>
                <td class="mono">{{ row.sku }}</td>
                <td>{{ row.categoryName }}</td>
                <td class="num">{{ row.stockQuantity }}</td>
                <td class="num">{{ row.reservedQuantity }}</td>
                <td class="num"><strong :style="{ color: row.isLowStock ? 'var(--danger)' : 'var(--ink)' }">{{ row.availableQuantity }}</strong></td>
                <td class="num">{{ row.lowStockThreshold }}</td>
                <td class="num">{{ fmt.money(row.costPrice) }}</td>
                <td class="num">{{ fmt.minorToTHB(row.stockValueMinor) }}</td>
                <td>
                  <span class="badge" :class="row.availableQuantity <= 0 ? 'danger' : row.isLowStock ? 'warning' : 'success'">
                    {{ row.availableQuantity <= 0 ? 'Out of stock' : row.isLowStock ? 'Low stock' : 'Healthy' }}
                  </span>
                </td>
                <td v-if="auth.can('inventory:write')" class="actions">
                  <button type="button" class="btn btn-outline btn-xs" @click="openAdjust(row, 'PURCHASE_IN')">Adjust</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <PaginationBar v-if="stock.totalPages > 1" :page="stock.page" :total-pages="stock.totalPages" :total="stock.total" :limit="stock.limit" @update:page="(value) => (stockPage = value)" />
      </template>
    </div>

    <!-- Movements -->
    <div v-else-if="tab === 'movements'" class="admin-card">
      <form class="admin-filters" @submit.prevent="submitMovementSearch">
        <div class="search-input">
          <UiIcon name="search" :size="16" />
          <input v-model="movementSearchInput" class="input" type="search" placeholder="Product, SKU or note…" aria-label="Search movements" />
        </div>
        <select v-model="movementType" class="select" aria-label="Filter by movement type">
          <option value="">All movement types</option>
          <option value="PURCHASE_IN">Purchase in</option>
          <option value="SALE_OUT">Sale out</option>
          <option value="RETURN_IN">Return in</option>
          <option value="ADJUSTMENT">Adjustment</option>
          <option value="RESERVED">Reserved</option>
          <option value="RELEASED">Released</option>
        </select>
        <button type="submit" class="btn btn-primary btn-sm">Search</button>
      </form>
      <div v-if="movementsPending && !movements" class="loading-block"><span class="spinner" /> Loading movements…</div>
      <div v-else-if="movementsError" class="admin-empty">
        <strong>Movements could not be loaded.</strong>
        <p style="margin: 6px 0 12px">{{ movementsError.message }}</p>
        <button type="button" class="btn btn-primary btn-sm" @click="refreshMovements()">Try again</button>
      </div>
      <template v-else-if="movements">
        <div v-if="movements.items.length === 0" class="admin-empty">
          <strong>No stock movements found.</strong>
          Movements are created by orders, payments, inventory adjustments and product creation.
        </div>
        <div v-else class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">Item</th>
                <th scope="col">Type</th>
                <th class="num" scope="col">On hand</th>
                <th class="num" scope="col">Reserved</th>
                <th scope="col">Reference / note</th>
                <th scope="col">By</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="movement in movements.items" :key="movement.id">
                <td class="nowrap">{{ fmt.formatDateShort(movement.createdAt) }}<span class="cell-sub">{{ fmt.formatTime(movement.createdAt) }}</span></td>
                <td><span class="cell-main">{{ movement.productName }}</span><span class="cell-sub">{{ movement.variantName }} · {{ movement.sku }}</span></td>
                <td><span class="badge" :class="movementTone(movement.type)">{{ fmt.statusLabel(movement.type) }}</span></td>
                <td class="num">{{ movement.stockBefore }} → <strong>{{ movement.stockAfter }}</strong><span class="cell-sub">{{ movement.quantity > 0 ? '+' : '' }}{{ movement.quantity }}</span></td>
                <td class="num">{{ movement.reservedBefore }} → <strong>{{ movement.reservedAfter }}</strong><span class="cell-sub">{{ movement.reservedDelta > 0 ? '+' : '' }}{{ movement.reservedDelta }}</span></td>
                <td><span class="cell-sub" style="margin-top: 0">{{ movement.referenceType || '—' }}</span><span style="font-size: 12.5px">{{ movement.note || '—' }}</span></td>
                <td>{{ movement.createdByName || 'System' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <PaginationBar v-if="movements.totalPages > 1" :page="movements.page" :total-pages="movements.totalPages" :total="movements.total" :limit="movements.limit" @update:page="(value) => (movementPage = value)" />
      </template>
    </div>

    <!-- Suppliers -->
    <div v-else class="admin-card">
      <div class="admin-card-head">
        <div><h2>Suppliers</h2><p>Used for purchase-in stock movements</p></div>
        <button v-if="auth.can('inventory:write')" type="button" class="btn btn-primary btn-sm" @click="openSupplierCreate"><UiIcon name="plus" :size="14" /> New supplier</button>
      </div>
      <div v-if="suppliersPending && !suppliers" class="loading-block"><span class="spinner" /> Loading suppliers…</div>
      <div v-else-if="suppliersError" class="admin-empty"><strong>Suppliers could not be loaded.</strong><p>{{ suppliersError.message }}</p></div>
      <div v-else-if="!suppliers || suppliers.length === 0" class="admin-empty"><strong>No suppliers yet.</strong>Add the studios and labs you purchase from.</div>
      <div v-else class="table-scroll">
        <table class="data-table">
          <thead><tr><th>Supplier</th><th>Contact</th><th>Email</th><th>Phone</th><th>Address</th><th>Status</th><th v-if="auth.can('inventory:write')" class="actions">Action</th></tr></thead>
          <tbody>
            <tr v-for="supplier in suppliers" :key="supplier.id">
              <td><span class="cell-main">{{ supplier.name }}</span><span class="cell-sub">{{ supplier.notes || '—' }}</span></td>
              <td>{{ supplier.contactName || '—' }}</td>
              <td>{{ supplier.email || '—' }}</td>
              <td>{{ supplier.phone || '—' }}</td>
              <td>{{ supplier.address || '—' }}</td>
              <td><span class="badge" :class="supplier.isActive ? 'success' : 'neutral'">{{ supplier.isActive ? 'Active' : 'Inactive' }}</span></td>
              <td v-if="auth.can('inventory:write')" class="actions"><button type="button" class="btn btn-outline btn-xs" @click="openSupplierEdit(supplier)">Edit</button></td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <ModalShell :open="adjustOpen" title="Adjust stock" :subtitle="adjustRow ? `${adjustRow.productName} — ${adjustRow.variantName} (${adjustRow.sku})` : undefined" @close="adjustOpen = false">
      <form v-if="adjustRow" class="form-stack" novalidate @submit.prevent="submitAdjust">
        <div class="drawer-summary">
          <div><span>On hand</span><strong>{{ adjustRow.stockQuantity }}</strong></div>
          <div><span>Reserved</span><strong>{{ adjustRow.reservedQuantity }}</strong></div>
          <div><span>Available</span><strong>{{ adjustRow.availableQuantity }}</strong></div>
        </div>
        <p v-if="adjustError" class="form-error" role="alert">{{ adjustError }}</p>
        <div class="form-grid">
          <div class="field">
            <label class="label" for="adj-type">Movement type <span class="req">*</span></label>
            <select id="adj-type" v-model="adjustForm.type" class="select">
              <option value="PURCHASE_IN">Purchase in — stock from a supplier</option>
              <option value="RETURN_IN">Return in — customer return</option>
              <option value="ADJUSTMENT">Adjustment — count correction (may be negative)</option>
            </select>
          </div>
          <div class="field">
            <label class="label" for="adj-qty">Quantity {adjustForm.type === 'ADJUSTMENT' ? '(negative or positive)' : '(positive)'} <span class="req">*</span></label>
            <input id="adj-qty" v-model.number="adjustForm.quantity" class="input" type="number" step="1" />
            <span class="hint">New on-hand level will be {{ adjustRow.stockQuantity + Number(adjustForm.quantity || 0) }}.</span>
          </div>
          <div class="field span-2">
            <label class="label" for="adj-note">Note for the audit trail <span class="req">*</span></label>
            <input id="adj-note" v-model="adjustForm.note" class="input" type="text" maxlength="300" placeholder="e.g. Stock count correction, delivery from supplier…" />
          </div>
          <template v-if="adjustForm.type === 'PURCHASE_IN'">
            <div class="field">
              <label class="label" for="adj-supplier">Supplier <span class="muted">(optional)</span></label>
              <select id="adj-supplier" v-model="adjustForm.supplierId" class="select">
                <option value="">Not specified</option>
                <option v-for="supplier in suppliers ?? []" :key="supplier.id" :value="supplier.id">{{ supplier.name }}</option>
              </select>
            </div>
            <div class="field">
              <label class="label" for="adj-cost">Update unit cost <span class="muted">(optional, THB)</span></label>
              <input id="adj-cost" v-model="adjustForm.unitCost" class="input" type="text" inputmode="decimal" :placeholder="adjustRow.costPrice" />
            </div>
          </template>
        </div>
        <p class="hint">Stock can never go below zero through this form. Existing reservations are untouched; negative adjustments reduce on-hand units and may make some of them unavailable.</p>
      </form>
      <template #footer>
        <button type="button" class="btn btn-sm btn-ghost" @click="adjustOpen = false">Cancel</button>
        <button type="button" class="btn btn-sm btn-primary" :disabled="adjusting" @click="submitAdjust">{{ adjusting ? 'Recording…' : 'Record movement' }}</button>
      </template>
    </ModalShell>

    <ModalShell :open="supplierModalOpen" :title="supplierEditingId ? 'Edit supplier' : 'New supplier'" @close="supplierModalOpen = false">
      <form class="form-stack" novalidate @submit.prevent="saveSupplier">
        <p v-if="supplierError" class="form-error" role="alert">{{ supplierError }}</p>
        <div class="form-grid">
          <div class="field span-2">
            <label class="label" for="sup-name">Supplier name <span class="req">*</span></label>
            <input id="sup-name" v-model="supplierForm.name" class="input" type="text" maxlength="120" />
          </div>
          <div class="field">
            <label class="label" for="sup-contact">Contact person</label>
            <input id="sup-contact" v-model="supplierForm.contactName" class="input" type="text" maxlength="100" />
          </div>
          <div class="field">
            <label class="label" for="sup-phone">Phone</label>
            <input id="sup-phone" v-model="supplierForm.phone" class="input" type="tel" maxlength="30" />
          </div>
          <div class="field span-2">
            <label class="label" for="sup-email">Email</label>
            <input id="sup-email" v-model="supplierForm.email" class="input" type="email" maxlength="254" />
          </div>
          <div class="field span-2">
            <label class="label" for="sup-address">Address</label>
            <input id="sup-address" v-model="supplierForm.address" class="input" type="text" maxlength="300" />
          </div>
          <div class="field span-2">
            <label class="label" for="sup-notes">Notes</label>
            <textarea id="sup-notes" v-model="supplierForm.notes" class="textarea" rows="2" maxlength="500" />
          </div>
          <label class="check span-2"><input v-model="supplierForm.isActive" type="checkbox" /> <span>Active supplier</span></label>
        </div>
      </form>
      <template #footer>
        <button type="button" class="btn btn-sm btn-ghost" @click="supplierModalOpen = false">Cancel</button>
        <button type="button" class="btn btn-sm btn-primary" :disabled="supplierSaving" @click="saveSupplier">{{ supplierSaving ? 'Saving…' : 'Save supplier' }}</button>
      </template>
    </ModalShell>
  </div>
</template>
