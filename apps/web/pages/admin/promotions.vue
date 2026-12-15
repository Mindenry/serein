<script setup lang="ts">
import type { Paginated, ProductSummary, ServiceSummary } from '@serein/types';

definePageMeta({ layout: 'admin', middleware: 'admin' });

interface CouponRow {
  id: string;
  code: string;
  name: string;
  description: string | null;
  type: 'PERCENTAGE' | 'FIXED_AMOUNT';
  value: string;
  minSpend: string;
  maxDiscount: string | null;
  scope: 'ALL' | 'PRODUCT' | 'SERVICE';
  targetId: string | null;
  startsAt: string;
  endsAt: string;
  usageLimit: number | null;
  perCustomerLimit: number | null;
  membershipOnly: boolean;
  isActive: boolean;
  redeemedCount: number;
  computedStatus: 'active' | 'inactive' | 'expired' | 'scheduled';
}

const api = useApi();
const fmt = useFormat();
const toast = useToast();
const auth = useAuth();

const searchInput = ref('');
const appliedSearch = ref('');
const status = ref('');
const page = ref(1);
const query = computed(() => ({ page: page.value, limit: 12, search: appliedSearch.value || undefined, status: status.value || undefined }));
const { data, pending, error, refresh } = await useAsyncData(
  'admin:coupons',
  () => api.get<Paginated<CouponRow>>('/admin/coupons', query.value),
  { watch: [query] },
);
watch(status, () => {
  page.value = 1;
});
function submitSearch(): void {
  appliedSearch.value = searchInput.value.trim();
  page.value = 1;
}

const { data: targets } = await useAsyncData('admin:coupons:targets', async () => {
  const [productResult, serviceResult] = await Promise.all([
    api.get<Paginated<ProductSummary>>('/admin/products', { limit: 100 }).catch(() => null),
    api.get<ServiceSummary[]>('/admin/services').catch(() => [] as ServiceSummary[]),
  ]);
  return { products: productResult?.items ?? [], services: serviceResult };
});
const products = computed<ProductSummary[]>(() => targets.value?.products ?? []);
const services = computed<ServiceSummary[]>(() => targets.value?.services ?? []);

const targetOptions = computed(() =>
  form.scope === 'PRODUCT'
    ? products.value.map((product) => ({ id: product.id, name: product.name }))
    : form.scope === 'SERVICE'
      ? services.value.map((service) => ({ id: service.id, name: service.name }))
      : [],
);

function targetLabel(coupon: CouponRow): string {
  if (coupon.scope === 'ALL') return 'All items';
  const base = coupon.scope === 'PRODUCT' ? 'Products' : 'Services';
  if (!coupon.targetId) return `Any ${base.toLowerCase()}`;
  if (coupon.scope === 'PRODUCT') return products.value.find((p) => p.id === coupon.targetId)?.name ?? 'Specific product';
  return services.value.find((s) => s.id === coupon.targetId)?.name ?? 'Specific service';
}

const modalOpen = ref(false);
const editingId = ref<string | null>(null);
const saving = ref(false);
const formError = ref('');
const form = reactive({
  code: '',
  name: '',
  description: '',
  type: 'PERCENTAGE' as 'PERCENTAGE' | 'FIXED_AMOUNT',
  value: '',
  minSpend: '0.00',
  maxDiscount: '',
  scope: 'ALL' as 'ALL' | 'PRODUCT' | 'SERVICE',
  targetId: '',
  startsAt: '',
  endsAt: '',
  usageLimit: '',
  perCustomerLimit: '',
  membershipOnly: false,
  isActive: true,
});

function defaultStart(): string {
  return fmt.formatDateTimeInput(new Date());
}
function defaultEnd(): string {
  return fmt.formatDateTimeInput(new Date(Date.now() + 30 * 86_400_000));
}

function openCreate(): void {
  editingId.value = null;
  formError.value = '';
  Object.assign(form, {
    code: '',
    name: '',
    description: '',
    type: 'PERCENTAGE',
    value: '10.00',
    minSpend: '500.00',
    maxDiscount: '',
    scope: 'ALL',
    targetId: '',
    startsAt: defaultStart(),
    endsAt: defaultEnd(),
    usageLimit: '',
    perCustomerLimit: '',
    membershipOnly: false,
    isActive: true,
  });
  modalOpen.value = true;
}

function openEdit(coupon: CouponRow): void {
  editingId.value = coupon.id;
  formError.value = '';
  Object.assign(form, {
    code: coupon.code,
    name: coupon.name,
    description: coupon.description ?? '',
    type: coupon.type,
    value: coupon.value,
    minSpend: coupon.minSpend,
    maxDiscount: coupon.maxDiscount ?? '',
    scope: coupon.scope,
    targetId: coupon.targetId ?? '',
    startsAt: fmt.formatDateTimeInput(coupon.startsAt),
    endsAt: fmt.formatDateTimeInput(coupon.endsAt),
    usageLimit: coupon.usageLimit === null ? '' : String(coupon.usageLimit),
    perCustomerLimit: coupon.perCustomerLimit === null ? '' : String(coupon.perCustomerLimit),
    membershipOnly: coupon.membershipOnly,
    isActive: coupon.isActive,
  });
  modalOpen.value = true;
}

function nullableInt(value: string): number | null {
  if (!value.trim()) return null;
  return Number(value);
}

async function save(): Promise<void> {
  formError.value = '';
  if (form.name.trim().length < 2) return void (formError.value = 'Enter a campaign name.');
  if (form.code.trim().length < 3) return void (formError.value = 'Enter a coupon code (3–30 characters).');
  if (!/^\d+(\.\d{1,2})?$/.test(form.value.trim())) return void (formError.value = 'Value must be an amount with up to two decimals.');
  if (form.type === 'PERCENTAGE' && (Number(form.value) <= 0 || Number(form.value) > 100)) return void (formError.value = 'Percentage must be between 0 and 100.');
  if (!/^\d+(\.\d{1,2})?$/.test(form.minSpend.trim() || '0')) return void (formError.value = 'Minimum spend must be a valid amount (or blank for zero).');
  if (form.maxDiscount.trim() && !/^\d+(\.\d{1,2})?$/.test(form.maxDiscount.trim())) return void (formError.value = 'Maximum discount must be a valid amount or blank.');
  if (!form.startsAt || !form.endsAt) return void (formError.value = 'Choose the start and end date/times.');
  const startsAt = localDateTimeToIso(form.startsAt);
  const endsAt = localDateTimeToIso(form.endsAt);
  if (new Date(endsAt) <= new Date(startsAt)) return void (formError.value = 'The end must be after the start.');
  if (form.usageLimit.trim() && (!Number.isInteger(Number(form.usageLimit)) || Number(form.usageLimit) < 1)) return void (formError.value = 'Usage limit must be a positive whole number or blank for unlimited.');
  if (form.perCustomerLimit.trim() && (!Number.isInteger(Number(form.perCustomerLimit)) || Number(form.perCustomerLimit) < 1)) return void (formError.value = 'Per-customer limit must be a positive whole number or blank.');
  saving.value = true;
  try {
    if (editingId.value) {
      await api.patch(`/admin/coupons/${editingId.value}`, {
        name: form.name.trim(),
        description: form.description.trim(),
        isActive: form.isActive,
        startsAt,
        endsAt,
        usageLimit: nullableInt(form.usageLimit),
        perCustomerLimit: nullableInt(form.perCustomerLimit),
        maxDiscount: form.maxDiscount.trim() || null,
        minSpend: form.minSpend.trim() || '0.00',
      });
      toast.success('Coupon updated');
    } else {
      await api.post('/admin/coupons', {
        code: form.code.trim().toUpperCase(),
        name: form.name.trim(),
        description: form.description.trim(),
        type: form.type,
        value: form.value.trim(),
        minSpend: form.minSpend.trim() || '0.00',
        maxDiscount: form.maxDiscount.trim() || null,
        scope: form.scope,
        targetId: form.scope === 'ALL' ? null : form.targetId || null,
        startsAt,
        endsAt,
        usageLimit: nullableInt(form.usageLimit),
        perCustomerLimit: nullableInt(form.perCustomerLimit),
        membershipOnly: form.membershipOnly,
        isActive: form.isActive,
      });
      toast.success('Coupon created');
    }
    modalOpen.value = false;
    await refresh();
  } catch (err) {
    formError.value = err instanceof Error ? err.message : 'Could not save the coupon.';
  } finally {
    saving.value = false;
  }
}

useHead({ title: 'Promotions' });
</script>

<template>
  <div>
    <div class="admin-page-head">
      <div>
        <h1>Promotions</h1>
        <p>Percentage and fixed-amount coupons for products, services or both. Eligibility, limits and dates are validated on the server under a row lock to prevent over-redemption.</p>
      </div>
      <div class="admin-page-actions">
        <button type="button" class="btn btn-outline btn-sm" :disabled="pending" @click="refresh()"><UiIcon name="refresh" :size="15" /> Refresh</button>
        <button v-if="auth.can('promotions:write')" type="button" class="btn btn-primary btn-sm" @click="openCreate"><UiIcon name="plus" :size="15" /> New coupon</button>
      </div>
    </div>

    <div class="admin-card">
      <form class="admin-filters" @submit.prevent="submitSearch">
        <div class="search-input">
          <UiIcon name="search" :size="16" />
          <input v-model="searchInput" class="input" type="search" placeholder="Coupon code or campaign name…" aria-label="Search coupons" />
        </div>
        <select v-model="status" class="select" aria-label="Filter by status">
          <option value="">Any state</option>
          <option value="active">Active now</option>
          <option value="inactive">Inactive</option>
          <option value="expired">Expired</option>
        </select>
        <button type="submit" class="btn btn-primary btn-sm">Search</button>
      </form>

      <div v-if="pending && !data" class="loading-block"><span class="spinner" /> Loading promotions…</div>
      <div v-else-if="error" class="admin-empty"><strong>Promotions could not be loaded.</strong><p style="margin: 6px 0 12px">{{ error.message }}</p><button type="button" class="btn btn-primary btn-sm" @click="refresh()">Try again</button></div>
      <template v-else-if="data">
        <div v-if="data.items.length === 0" class="admin-empty"><strong>No coupons match these filters.</strong>Create a campaign to offer a discount at checkout or booking.</div>
        <div v-else class="table-scroll">
          <table class="data-table">
            <thead><tr><th>Campaign</th><th>Discount</th><th>Applies to</th><th>Valid window (Bangkok)</th><th class="num">Used / limit</th><th class="num">Per customer</th><th>State</th><th class="actions">Action</th></tr></thead>
            <tbody>
              <tr v-for="coupon in data.items" :key="coupon.id">
                <td><span class="cell-main mono">{{ coupon.code }}</span><span class="cell-sub">{{ coupon.name }}<template v-if="coupon.membershipOnly"> · members only</template></span></td>
                <td>{{ coupon.type === 'PERCENTAGE' ? `${Number(coupon.value)}%` : fmt.money(coupon.value) }}<span class="cell-sub">Min {{ fmt.money(coupon.minSpend) }}<template v-if="coupon.maxDiscount"> · cap {{ fmt.money(coupon.maxDiscount) }}</template></span></td>
                <td>{{ targetLabel(coupon) }}</td>
                <td class="nowrap">{{ fmt.formatDate(coupon.startsAt) }}<span class="cell-sub">→ {{ fmt.formatDate(coupon.endsAt) }}</span></td>
                <td class="num">{{ coupon.redeemedCount }} / {{ coupon.usageLimit ?? '∞' }}</td>
                <td class="num">{{ coupon.perCustomerLimit ?? '∞' }}</td>
                <td><span class="badge" :class="coupon.computedStatus === 'active' ? 'success' : coupon.computedStatus === 'scheduled' ? 'warning' : coupon.computedStatus === 'expired' ? 'danger' : 'neutral'">{{ coupon.computedStatus }}</span></td>
                <td class="actions"><button v-if="auth.can('promotions:write')" type="button" class="btn btn-outline btn-xs" @click="openEdit(coupon)">Edit</button><span v-else class="hint">Read only</span></td>
              </tr>
            </tbody>
          </table>
        </div>
        <PaginationBar v-if="data.totalPages > 1" :page="data.page" :total-pages="data.totalPages" :total="data.total" :limit="data.limit" @update:page="(value) => (page = value)" />
      </template>
    </div>

    <ModalShell :open="modalOpen" :title="editingId ? 'Edit coupon' : 'New coupon'" :subtitle="editingId ? 'Code, type, value and scope are immutable once created — create a new coupon to change them.' : 'Define the discount, eligibility and limits.'" size="wide" @close="modalOpen = false">
      <form class="form-stack" novalidate @submit.prevent="save">
        <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
        <div class="form-grid">
          <div class="field">
            <label class="label" for="cp-code">Coupon code <span class="req">*</span></label>
            <input id="cp-code" v-model="form.code" class="input mono" style="text-transform: uppercase" type="text" maxlength="30" :disabled="Boolean(editingId)" placeholder="e.g. SPRING15" />
            <span class="hint">3–30 letters, numbers, hyphen or underscore. Stored uppercase.</span>
          </div>
          <div class="field">
            <label class="label" for="cp-name">Campaign name <span class="req">*</span></label>
            <input id="cp-name" v-model="form.name" class="input" type="text" maxlength="120" placeholder="Shown in the bag and offers page" />
          </div>
          <div class="field span-2">
            <label class="label" for="cp-desc">Description</label>
            <input id="cp-desc" v-model="form.description" class="input" type="text" maxlength="500" placeholder="Short public description of the offer" />
          </div>
          <div class="field">
            <label class="label" for="cp-type">Discount type <span v-if="!editingId" class="req">*</span></label>
            <select id="cp-type" v-model="form.type" class="select" :disabled="Boolean(editingId)">
              <option value="PERCENTAGE">Percentage</option>
              <option value="FIXED_AMOUNT">Fixed amount</option>
            </select>
          </div>
          <div class="field">
            <label class="label" for="cp-value">{{ form.type === 'PERCENTAGE' ? 'Percentage (%)' : 'Amount (THB)' }} <span v-if="!editingId" class="req">*</span></label>
            <input id="cp-value" v-model="form.value" class="input" type="text" inputmode="decimal" :disabled="Boolean(editingId)" placeholder="10.00" />
          </div>
          <div class="field">
            <label class="label" for="cp-min">Minimum spend (THB)</label>
            <input id="cp-min" v-model="form.minSpend" class="input" type="text" inputmode="decimal" placeholder="0.00" />
          </div>
          <div class="field">
            <label class="label" for="cp-max">Maximum discount (THB) <span class="muted">(optional cap)</span></label>
            <input id="cp-max" v-model="form.maxDiscount" class="input" type="text" inputmode="decimal" placeholder="e.g. 300.00" />
          </div>
          <div class="field">
            <label class="label" for="cp-scope">Applies to <span v-if="!editingId" class="req">*</span></label>
            <select id="cp-scope" v-model="form.scope" class="select" :disabled="Boolean(editingId)">
              <option value="ALL">Products &amp; services (all items)</option>
              <option value="PRODUCT">Products only</option>
              <option value="SERVICE">Services only</option>
            </select>
          </div>
          <div class="field">
            <label class="label" for="cp-target">Specific item <span class="muted">(optional)</span></label>
            <select v-if="form.scope !== 'ALL'" id="cp-target" v-model="form.targetId" class="select" :disabled="Boolean(editingId)">
              <option value="">Any {{ form.scope === 'PRODUCT' ? 'product' : 'service' }}</option>
              <option v-for="option in targetOptions" :key="option.id" :value="option.id">{{ option.name }}</option>
            </select>
            <input v-else class="input" type="text" value="All products and services" disabled />
          </div>
          <div class="field">
            <label class="label" for="cp-start">Starts (Bangkok time) <span class="req">*</span></label>
            <input id="cp-start" v-model="form.startsAt" class="input" type="datetime-local" />
          </div>
          <div class="field">
            <label class="label" for="cp-end">Ends (Bangkok time) <span class="req">*</span></label>
            <input id="cp-end" v-model="form.endsAt" class="input" type="datetime-local" />
          </div>
          <div class="field">
            <label class="label" for="cp-usage">Total usage limit <span class="muted">(blank = unlimited)</span></label>
            <input id="cp-usage" v-model="form.usageLimit" class="input" type="number" min="1" step="1" placeholder="Unlimited" />
          </div>
          <div class="field">
            <label class="label" for="cp-per">Per-customer limit <span class="muted">(blank = unlimited)</span></label>
            <input id="cp-per" v-model="form.perCustomerLimit" class="input" type="number" min="1" step="1" placeholder="Unlimited" />
          </div>
          <label class="check"><input v-model="form.membershipOnly" type="checkbox" :disabled="Boolean(editingId)" /> <span>Members only (requires a signed-in member account)</span></label>
          <label class="check"><input v-model="form.isActive" type="checkbox" /> <span>Active — eligible for validation inside its date window</span></label>
        </div>
        <div class="flex gap-8">
          <button type="submit" class="btn btn-primary" :disabled="saving">{{ saving ? 'Saving…' : editingId ? 'Save changes' : 'Create coupon' }}</button>
          <button type="button" class="btn btn-ghost" @click="modalOpen = false">Cancel</button>
        </div>
      </form>
    </ModalShell>
  </div>
</template>
