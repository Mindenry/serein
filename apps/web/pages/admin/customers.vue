<script setup lang="ts">
import type { Address, Paginated } from '@serein/types';

definePageMeta({ layout: 'admin', middleware: 'admin' });

interface CustomerRow {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  isActive: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  tier: string;
  pointsBalance: number;
  lifetimePoints: number;
  orderCount: number;
  appointmentCount: number;
  totalSpent: string;
  totalSpentMinor: number;
}
interface CustomerDetail extends CustomerRow {
  dateOfBirth: string | null;
  marketingOptIn: boolean;
  notes: string | null;
  addresses: Address[];
  orders: Array<{ id: string; orderNumber: string; status: string; total: string; createdAt: string; fulfillmentType: string }>;
  appointments: Array<{ id: string; appointmentNumber: string; serviceName: string; status: string; startAt: string; totalAmount: string }>;
  payments: Array<{ id: string; paymentNumber: string; status: string; amount: string; method: string; createdAt: string }>;
}

const api = useApi();
const fmt = useFormat();
const toast = useToast();
const auth = useAuth();

const searchInput = ref('');
const appliedSearch = ref('');
const status = ref('');
const page = ref(1);

const query = computed(() => ({ page: page.value, limit: 15, search: appliedSearch.value || undefined, status: status.value || undefined }));
const { data, pending, error, refresh } = await useAsyncData(
  'admin:customers',
  () => api.get<Paginated<CustomerRow>>('/admin/customers', query.value),
  { watch: [query] },
);

watch(status, () => {
  page.value = 1;
});

function submitSearch(): void {
  appliedSearch.value = searchInput.value.trim();
  page.value = 1;
}

function clearFilters(): void {
  searchInput.value = '';
  appliedSearch.value = '';
  status.value = '';
  page.value = 1;
}

const detailOpen = ref(false);
const detailId = ref<string | null>(null);
const detail = ref<CustomerDetail | null>(null);
const detailLoading = ref(false);
const detailError = ref('');
const saving = ref(false);
const saveError = ref('');
const saveSuccess = ref(false);
const editForm = reactive({ fullName: '', phone: '', notes: '', marketingOptIn: false, isActive: true });

async function openDetail(id: string): Promise<void> {
  detailId.value = id;
  detailOpen.value = true;
  detailLoading.value = true;
  detailError.value = '';
  saveError.value = '';
  saveSuccess.value = false;
  try {
    const result = await api.get<CustomerDetail>(`/admin/customers/${id}`);
    detail.value = result;
    Object.assign(editForm, { fullName: result.fullName, phone: result.phone ?? '', notes: result.notes ?? '', marketingOptIn: result.marketingOptIn, isActive: result.isActive });
  } catch (err) {
    detail.value = null;
    detailError.value = err instanceof Error ? err.message : 'Could not load this customer.';
  } finally {
    detailLoading.value = false;
  }
}

async function save(): Promise<void> {
  if (!detail.value || saving.value) return;
  saving.value = true;
  saveError.value = '';
  saveSuccess.value = false;
  try {
    if (editForm.isActive === false && detail.value.id === auth.user.value?.id) {
      saveError.value = 'You cannot deactivate your own account here.';
      return;
    }
    const updated = await api.patch<CustomerDetail>(`/admin/customers/${detail.value.id}`, {
      fullName: editForm.fullName.trim(),
      phone: editForm.phone.trim(),
      notes: editForm.notes.trim(),
      marketingOptIn: editForm.marketingOptIn,
      isActive: editForm.isActive,
    });
    detail.value = updated;
    saveSuccess.value = true;
    toast.success('Customer updated', editForm.isActive ? undefined : 'The account is disabled and sessions were revoked.');
    await refresh();
  } catch (err) {
    saveError.value = err instanceof Error ? err.message : 'Could not update this customer.';
  } finally {
    saving.value = false;
  }
}

useHead({ title: 'Customers' });
</script>

<template>
  <div>
    <div class="admin-page-head">
      <div>
        <h1>Customers</h1>
        <p>Customer accounts, membership balances, order history and internal notes. Disabling an account immediately revokes its sessions.</p>
      </div>
      <div class="admin-page-actions">
        <button type="button" class="btn btn-outline btn-sm" :disabled="pending" @click="refresh()"><UiIcon name="refresh" :size="15" /> Refresh</button>
      </div>
    </div>

    <div class="admin-card">
      <form class="admin-filters" @submit.prevent="submitSearch">
        <div class="search-input">
          <UiIcon name="search" :size="16" />
          <input v-model="searchInput" class="input" type="search" placeholder="Name, email or phone…" aria-label="Search customers" />
        </div>
        <select v-model="status" class="select" aria-label="Filter by account status">
          <option value="">All accounts</option>
          <option value="active">Active</option>
          <option value="inactive">Disabled</option>
        </select>
        <button type="submit" class="btn btn-primary btn-sm">Search</button>
        <button type="button" class="btn btn-ghost btn-sm" @click="clearFilters">Clear</button>
      </form>

      <div v-if="pending && !data" class="loading-block"><span class="spinner" /> Loading customers…</div>
      <div v-else-if="error" class="admin-empty">
        <strong>Customers could not be loaded.</strong>
        <p style="margin: 6px 0 12px">{{ error.message }}</p>
        <button type="button" class="btn btn-primary btn-sm" @click="refresh()">Try again</button>
      </div>
      <template v-else-if="data">
        <div v-if="data.items.length === 0" class="admin-empty">
          <strong>No customers match these filters.</strong>
          Try another name, email or clear the account status.
        </div>
        <div v-else class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th scope="col">Customer</th>
                <th scope="col">Membership</th>
                <th class="num" scope="col">Orders</th>
                <th class="num" scope="col">Appointments</th>
                <th class="num" scope="col">Total spent</th>
                <th scope="col">Joined</th>
                <th scope="col">Account</th>
                <th class="actions" scope="col">Action</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="customer in data.items" :key="customer.id">
                <td><span class="cell-main">{{ customer.fullName }}</span><span class="cell-sub">{{ customer.email }}<template v-if="customer.phone"> · {{ customer.phone }}</template></span></td>
                <td><StatusBadge :status="customer.tier" /> <span class="cell-sub" style="display: inline">{{ customer.pointsBalance }} pts</span></td>
                <td class="num">{{ customer.orderCount }}</td>
                <td class="num">{{ customer.appointmentCount }}</td>
                <td class="num">{{ fmt.minorToTHB(customer.totalSpentMinor) }}</td>
                <td class="nowrap">{{ fmt.formatDate(customer.createdAt) }}</td>
                <td><span class="badge" :class="customer.isActive ? 'success' : 'danger'">{{ customer.isActive ? 'Active' : 'Disabled' }}</span></td>
                <td class="actions"><button type="button" class="btn btn-outline btn-xs" @click="openDetail(customer.id)">Open</button></td>
              </tr>
            </tbody>
          </table>
        </div>
        <PaginationBar v-if="data.totalPages > 1" :page="data.page" :total-pages="data.totalPages" :total="data.total" :limit="data.limit" @update:page="(value) => (page = value)" />
      </template>
    </div>

    <ModalShell :open="detailOpen" :title="detail ? detail.fullName : 'Customer'" :subtitle="detail ? `${detail.email} · ${fmt.statusLabel(detail.tier)} member · ${detail.pointsBalance} points` : undefined" size="xl" @close="detailOpen = false">
      <div v-if="detailLoading && !detail" class="loading-block"><span class="spinner" /> Loading customer…</div>
      <div v-else-if="detailError" class="empty-state compact">
        <h3 style="font-size: 22px">Could not load this customer.</h3>
        <p>{{ detailError }}</p>
        <button v-if="detailId" type="button" class="btn btn-primary btn-sm" @click="openDetail(detailId)">Try again</button>
      </div>
      <template v-else-if="detail">
        <div class="admin-grid-2 even">
          <div>
            <form class="subpanel" novalidate @submit.prevent="save">
              <h3>Customer record</h3>
              <p v-if="saveError" class="form-error" role="alert" style="margin-bottom: 10px">{{ saveError }}</p>
              <p v-if="saveSuccess" class="form-success" style="margin-bottom: 10px">Customer record saved.</p>
              <div class="form-grid">
                <div class="field">
                  <label class="label" for="cust-name">Full name</label>
                  <input id="cust-name" v-model="editForm.fullName" class="input input-sm" type="text" maxlength="100" />
                </div>
                <div class="field">
                  <label class="label" for="cust-phone">Phone</label>
                  <input id="cust-phone" v-model="editForm.phone" class="input input-sm" type="tel" maxlength="20" />
                </div>
                <div class="field span-2">
                  <label class="label" for="cust-notes">Internal notes <span class="muted">(not shown to the customer)</span></label>
                  <textarea id="cust-notes" v-model="editForm.notes" class="textarea" rows="3" maxlength="1000" placeholder="Preferences, allergies, follow-up notes…" />
                </div>
              </div>
              <label class="check" style="margin-top: 10px"><input v-model="editForm.marketingOptIn" type="checkbox" /> <span>Marketing opt-in recorded</span></label>
              <label class="check" style="margin-top: 8px"><input v-model="editForm.isActive" type="checkbox" /> <span>Account active (unticking disables sign-in and revokes sessions)</span></label>
              <div class="flex gap-8" style="margin-top: 12px">
                <button type="submit" class="btn btn-primary btn-sm" :disabled="saving">{{ saving ? 'Saving…' : 'Save customer' }}</button>
                <NuxtLink to="/admin/membership" class="btn btn-ghost btn-sm">Adjust points in Membership</NuxtLink>
              </div>
            </form>

            <dl class="detail-list" style="margin-top: 16px">
              <div><dt>Joined / last login</dt><dd>{{ fmt.formatDate(detail.createdAt) }}<br /><span class="muted">{{ detail.lastLoginAt ? fmt.formatDateTime(detail.lastLoginAt) : 'Never signed in' }}</span></dd></div>
              <div><dt>Lifetime points</dt><dd>{{ detail.lifetimePoints.toLocaleString('en-US') }} ({{ fmt.statusLabel(detail.tier) }})</dd></div>
              <div><dt>Date of birth</dt><dd>{{ detail.dateOfBirth ? fmt.formatDate(`${detail.dateOfBirth}T12:00:00+07:00`) : 'Not provided' }}</dd></div>
              <div><dt>Addresses</dt><dd>{{ detail.addresses.length === 0 ? 'None saved' : detail.addresses.map((a) => `${a.label}: ${a.line1}, ${a.district}`).join(' · ') }}</dd></div>
            </dl>
          </div>

          <div>
            <h4 style="font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); margin-bottom: 4px">Recent orders</h4>
            <div v-if="detail.orders.length === 0" class="hint">No orders yet.</div>
            <div v-else class="mini-list">
              <div v-for="order in detail.orders" :key="order.id" class="mini-list-item">
                <div class="mini-main"><strong>{{ order.orderNumber }} · {{ fmt.money(order.total) }}</strong><span>{{ fmt.formatDate(order.createdAt) }} · {{ fmt.statusLabel(order.fulfillmentType) }}</span></div>
                <StatusBadge :status="order.status" />
              </div>
            </div>

            <h4 style="font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); margin: 18px 0 4px">Recent appointments</h4>
            <div v-if="detail.appointments.length === 0" class="hint">No appointments yet.</div>
            <div v-else class="mini-list">
              <div v-for="appt in detail.appointments" :key="appt.id" class="mini-list-item">
                <div class="mini-main"><strong>{{ appt.serviceName }}</strong><span>{{ fmt.formatDate(appt.startAt) }} {{ fmt.formatTime(appt.startAt) }} · {{ appt.appointmentNumber }}</span></div>
                <StatusBadge :status="appt.status" />
              </div>
            </div>

            <h4 style="font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); margin: 18px 0 4px">Recent payments</h4>
            <div v-if="detail.payments.length === 0" class="hint">No payments yet.</div>
            <div v-else class="mini-list">
              <div v-for="payment in detail.payments" :key="payment.id" class="mini-list-item">
                <div class="mini-main"><strong>{{ fmt.money(payment.amount) }} · {{ fmt.statusLabel(payment.method) }}</strong><span>{{ payment.paymentNumber }} · {{ fmt.formatDate(payment.createdAt) }}</span></div>
                <StatusBadge :status="payment.status" />
              </div>
            </div>
          </div>
        </div>
      </template>
    </ModalShell>
  </div>
</template>
