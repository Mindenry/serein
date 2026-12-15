<script setup lang="ts">
import type { Category, ServiceSummary, StaffSummary } from '@serein/types';

definePageMeta({ layout: 'admin', middleware: 'admin' });

interface AdminService extends ServiceSummary {
  assignedStaff: number;
  createdAt?: string;
}
interface AdminServiceDetail extends ServiceSummary {
  description: string;
  staffIds: string[];
}

const api = useApi();
const fmt = useFormat();
const toast = useToast();

const searchInput = ref('');
const appliedSearch = ref('');
const categoryFilter = ref('');
const statusFilter = ref('');

const { data: lookups, refresh: refreshLookups } = await useAsyncData('admin:services:lookups', async () => {
  const [cats, members] = await Promise.all([
    api.get<Category[]>('/admin/service-categories').catch(() => [] as Category[]),
    api.get<StaffSummary[]>('/admin/staff').catch(() => [] as StaffSummary[]),
  ]);
  return { cats, members };
});
const categories = computed<Category[]>(() => lookups.value?.cats ?? []);
const staff = computed<StaffSummary[]>(() => lookups.value?.members ?? []);

const query = computed(() => ({
  search: appliedSearch.value || undefined,
  categoryId: categoryFilter.value || undefined,
  status: statusFilter.value || undefined,
}));

const { data: services, pending, error, refresh } = await useAsyncData(
  'admin:services',
  () => api.get<AdminService[]>('/admin/services', query.value),
  { watch: [query] },
);

function submitSearch(): void {
  appliedSearch.value = searchInput.value.trim();
}

function clearFilters(): void {
  searchInput.value = '';
  appliedSearch.value = '';
  categoryFilter.value = '';
  statusFilter.value = '';
}

const categoryOpen = ref(false);

async function onCategoriesChanged(): Promise<void> {
  await refreshLookups();
  await refresh();
}

const formOpen = ref(false);
const editingId = ref<string | null>(null);
const formLoading = ref(false);
const saving = ref(false);
const formError = ref('');
const form = reactive({
  name: '',
  categoryId: '',
  shortDescription: '',
  description: '',
  imageUrl: '',
  durationMinutes: 60,
  bufferMinutes: 15,
  price: '',
  depositAmount: '0.00',
  isFeatured: false,
  isActive: true,
  staffIds: [] as string[],
});

function resetForm(): void {
  Object.assign(form, {
    name: '',
    categoryId: categories.value[0]?.id ?? '',
    shortDescription: '',
    description: '',
    imageUrl: '',
    durationMinutes: 60,
    bufferMinutes: 15,
    price: '',
    depositAmount: '0.00',
    isFeatured: false,
    isActive: true,
    staffIds: [] as string[],
  });
  formError.value = '';
}

function openCreate(): void {
  editingId.value = null;
  resetForm();
  formOpen.value = true;
}

async function openEdit(service: AdminService): Promise<void> {
  editingId.value = service.id;
  resetForm();
  formOpen.value = true;
  formLoading.value = true;
  try {
    const detail = await api.get<AdminServiceDetail>(`/admin/services/${service.id}`);
    Object.assign(form, {
      name: detail.name,
      categoryId: detail.categoryId,
      shortDescription: detail.shortDescription,
      description: detail.description,
      imageUrl: detail.imageUrl ?? '',
      durationMinutes: detail.durationMinutes,
      bufferMinutes: detail.bufferMinutes,
      price: detail.price,
      depositAmount: detail.depositAmount,
      isFeatured: detail.isFeatured,
      isActive: detail.isActive,
      staffIds: detail.staffIds ?? [],
    });
  } catch (err) {
    formError.value = err instanceof Error ? err.message : 'Could not load the service.';
  } finally {
    formLoading.value = false;
  }
}

function toggleStaff(id: string): void {
  if (form.staffIds.includes(id)) form.staffIds = form.staffIds.filter((value) => value !== id);
  else form.staffIds = [...form.staffIds, id];
}

async function save(): Promise<void> {
  formError.value = '';
  if (form.name.trim().length < 2) return void (formError.value = 'Enter a service name.');
  if (!form.categoryId) return void (formError.value = 'Choose a category.');
  if (form.shortDescription.trim().length < 5) return void (formError.value = 'Add a short description (at least 5 characters).');
  if (form.description.trim().length < 10) return void (formError.value = 'Add a full description (at least 10 characters).');
  if (!/^\d+(\.\d{1,2})?$/.test(String(form.price))) return void (formError.value = 'Enter a valid price with up to two decimals.');
  if (!/^\d+(\.\d{1,2})?$/.test(String(form.depositAmount))) return void (formError.value = 'Enter a valid deposit with up to two decimals.');
  const payload = {
    name: form.name.trim(),
    categoryId: form.categoryId,
    shortDescription: form.shortDescription.trim(),
    description: form.description.trim(),
    imageUrl: form.imageUrl.trim(),
    durationMinutes: Number(form.durationMinutes),
    bufferMinutes: Number(form.bufferMinutes),
    price: String(form.price),
    depositAmount: String(form.depositAmount || '0.00'),
    isFeatured: form.isFeatured,
    isActive: form.isActive,
    staffIds: form.staffIds,
  };
  saving.value = true;
  try {
    if (editingId.value) await api.patch(`/admin/services/${editingId.value}`, payload);
    else await api.post('/admin/services', payload);
    toast.success(editingId.value ? 'Service updated' : 'Service created');
    formOpen.value = false;
    await refresh();
  } catch (err) {
    formError.value = err instanceof Error ? err.message : 'Could not save the service.';
  } finally {
    saving.value = false;
  }
}

useHead({ title: 'Services' });
</script>

<template>
  <div>
    <div class="admin-page-head">
      <div>
        <h1>Services</h1>
        <p>Manage the treatment menu: pricing, duration, reset buffers, deposits, assigned practitioners and storefront visibility.</p>
      </div>
      <div class="admin-page-actions">
        <button type="button" class="btn btn-outline btn-sm" @click="categoryOpen = true"><UiIcon name="filter" :size="15" /> Categories</button>
        <button type="button" class="btn btn-primary btn-sm" @click="openCreate"><UiIcon name="plus" :size="15" /> New service</button>
      </div>
    </div>

    <div class="admin-card">
      <form class="admin-filters" @submit.prevent="submitSearch">
        <div class="search-input">
          <UiIcon name="search" :size="16" />
          <input v-model="searchInput" class="input" type="search" placeholder="Search services…" aria-label="Search services" />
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

      <div v-if="pending && !services" class="loading-block"><span class="spinner" /> Loading services…</div>
      <div v-else-if="error" class="admin-empty">
        <strong>Services could not be loaded.</strong>
        <p style="margin: 6px 0 12px">{{ error.message }}</p>
        <button type="button" class="btn btn-primary btn-sm" @click="refresh()">Try again</button>
      </div>
      <template v-else-if="services">
        <div v-if="services.length === 0" class="admin-empty">
          <strong>No services match these filters.</strong>
          Clear the filters or create a new service.
        </div>
        <div v-else class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th scope="col">Service</th>
                <th scope="col">Category</th>
                <th class="num" scope="col">Duration</th>
                <th class="num" scope="col">Price</th>
                <th class="num" scope="col">Deposit</th>
                <th class="num" scope="col">Staff</th>
                <th scope="col">Visibility</th>
                <th class="actions" scope="col">Action</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="service in services" :key="service.id">
                <td>
                  <div class="flex items-center gap-12">
                    <img :src="service.imageUrl || '/images/services/facial.jpg'" :alt="service.name" width="44" height="44" style="width: 44px; height: 44px; object-fit: cover; border-radius: 7px; flex-shrink: 0" />
                    <div><span class="cell-main">{{ service.name }}</span><span class="cell-sub">/services/{{ service.slug }}</span></div>
                  </div>
                </td>
                <td>{{ service.categoryName }}</td>
                <td class="num">{{ service.durationMinutes }} min<span class="cell-sub">+{{ service.bufferMinutes }} buffer</span></td>
                <td class="num">{{ fmt.money(service.price) }}</td>
                <td class="num">{{ fmt.money(service.depositAmount) }}</td>
                <td class="num">{{ service.assignedStaff ?? 0 }}</td>
                <td>
                  <span class="badge" :class="service.isActive ? 'success' : 'neutral'">{{ service.isActive ? 'Active' : 'Inactive' }}</span>
                  <span v-if="service.isFeatured" class="badge bronze" style="margin-left: 4px">Featured</span>
                </td>
                <td class="actions"><button type="button" class="btn btn-outline btn-xs" @click="openEdit(service)">Edit</button></td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </div>

    <ModalShell :open="formOpen" :title="editingId ? 'Edit service' : 'New service'" :subtitle="editingId ? 'Changes apply to new bookings; existing appointments keep their price snapshot.' : 'A new treatment on the menu.'" size="xl" @close="formOpen = false">
      <div v-if="formLoading" class="loading-block"><span class="spinner" /> Loading service…</div>
      <form v-else class="form-stack" novalidate @submit.prevent="save">
        <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
        <div class="form-grid">
          <div class="field">
            <label class="label" for="svc-name">Name <span class="req">*</span></label>
            <input id="svc-name" v-model="form.name" class="input" type="text" maxlength="120" placeholder="e.g. Signature Radiance Facial" />
          </div>
          <div class="field">
            <label class="label" for="svc-cat">Category <span class="req">*</span></label>
            <select id="svc-cat" v-model="form.categoryId" class="select">
              <option value="" disabled>Choose a category</option>
              <option v-for="category in categories" :key="category.id" :value="category.id">{{ category.name }}</option>
            </select>
          </div>
          <div class="field span-2">
            <label class="label" for="svc-short">Short description <span class="req">*</span></label>
            <input id="svc-short" v-model="form.shortDescription" class="input" type="text" maxlength="240" placeholder="One line shown on cards and search results" />
          </div>
          <div class="field span-2">
            <label class="label" for="svc-desc">Full description <span class="req">*</span></label>
            <textarea id="svc-desc" v-model="form.description" class="textarea" rows="4" maxlength="5000" placeholder="What happens during the treatment, who it suits, aftercare…" />
          </div>
          <div class="field span-2">
            <label class="label" for="svc-image">Image URL</label>
            <input id="svc-image" v-model="form.imageUrl" class="input" type="text" maxlength="500" placeholder="/images/services/facial.jpg or https://…" />
            <span class="hint">Use a local path under /images/services/ or an https image URL.</span>
          </div>
          <div class="field">
            <label class="label" for="svc-duration">Duration (minutes) <span class="req">*</span></label>
            <input id="svc-duration" v-model.number="form.durationMinutes" class="input" type="number" min="15" max="480" step="5" />
          </div>
          <div class="field">
            <label class="label" for="svc-buffer">Reset buffer (minutes)</label>
            <input id="svc-buffer" v-model.number="form.bufferMinutes" class="input" type="number" min="0" max="120" step="5" />
            <span class="hint">Time blocked after the service so rooms and practitioners can reset.</span>
          </div>
          <div class="field">
            <label class="label" for="svc-price">Price (THB) <span class="req">*</span></label>
            <input id="svc-price" v-model="form.price" class="input" type="text" inputmode="decimal" placeholder="2800.00" />
          </div>
          <div class="field">
            <label class="label" for="svc-deposit">Deposit (THB)</label>
            <input id="svc-deposit" v-model="form.depositAmount" class="input" type="text" inputmode="decimal" placeholder="800.00" />
            <span class="hint">0 means the full price is paid online at booking. Cannot exceed the price.</span>
          </div>
          <div class="field span-2">
            <span class="label">Assigned practitioners</span>
            <div class="flex gap-8 wrap-flex" style="margin-top: 2px">
              <label v-for="member in staff" :key="member.id" class="check" style="border: 1px solid var(--line); border-radius: 8px; padding: 7px 10px; min-height: 38px">
                <input type="checkbox" :checked="form.staffIds.includes(member.id)" @change="toggleStaff(member.id)" />
                <span>{{ member.displayName }} <span class="muted">· {{ member.title }}</span></span>
              </label>
              <span v-if="staff.length === 0" class="hint">No staff profiles are available. Add staff first.</span>
            </div>
            <span class="hint">Only checked, active and bookable practitioners appear in online availability.</span>
          </div>
          <label class="check"><input v-model="form.isFeatured" type="checkbox" /> <span>Featured on the homepage</span></label>
          <label class="check"><input v-model="form.isActive" type="checkbox" /> <span>Active — bookable and visible on the storefront</span></label>
        </div>
        <div class="flex gap-8" style="margin-top: 6px">
          <button type="submit" class="btn btn-primary" :disabled="saving">{{ saving ? 'Saving…' : editingId ? 'Save changes' : 'Create service' }}</button>
          <button type="button" class="btn btn-ghost" @click="formOpen = false">Cancel</button>
        </div>
      </form>
    </ModalShell>

    <CategoryManager :open="categoryOpen" kind="services" @close="categoryOpen = false" @changed="onCategoriesChanged" />
  </div>
</template>
