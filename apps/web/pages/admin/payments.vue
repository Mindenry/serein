<script setup lang="ts">
import type { Paginated, PaymentSummary } from '@serein/types';

definePageMeta({ layout: 'admin', middleware: 'admin' });

const api = useApi();
const fmt = useFormat();
const route = useRoute();

const searchInput = ref('');
const appliedSearch = ref('');
const status = ref(typeof route.query.status === 'string' ? route.query.status : '');
const method = ref('');
const purpose = ref('');
const page = ref(1);
const sortKey = ref<'createdAt' | 'amountMinor'>('createdAt');
const sortDesc = ref(true);

const query = computed(() => ({
  page: page.value,
  limit: 15,
  search: appliedSearch.value || undefined,
  status: status.value || undefined,
  method: method.value || undefined,
  purpose: purpose.value || undefined,
}));

const { data, pending, error, refresh } = await useAsyncData(
  'admin:payments',
  () => api.get<Paginated<PaymentSummary>>('/admin/payments', query.value),
  { watch: [query] },
);

watch([status, method, purpose], () => {
  page.value = 1;
});

const rows = computed(() => {
  const items = [...(data.value?.items ?? [])];
  items.sort((a, b) => {
    const direction = sortDesc.value ? -1 : 1;
    if (sortKey.value === 'amountMinor') return direction * (a.amountMinor - b.amountMinor);
    return direction * a.createdAt.localeCompare(b.createdAt);
  });
  return items;
});

function sortBy(key: 'createdAt' | 'amountMinor'): void {
  if (sortKey.value === key) sortDesc.value = !sortDesc.value;
  else {
    sortKey.value = key;
    sortDesc.value = true;
  }
}

function submitSearch(): void {
  appliedSearch.value = searchInput.value.trim();
  page.value = 1;
}

function clearFilters(): void {
  searchInput.value = '';
  appliedSearch.value = '';
  status.value = '';
  method.value = '';
  purpose.value = '';
  page.value = 1;
}

const paymentOpen = ref(false);
const paymentId = ref<string | null>(null);

function openPayment(id: string): void {
  paymentId.value = id;
  paymentOpen.value = true;
}

async function onChanged(): Promise<void> {
  await refresh();
}

function targetLabel(payment: PaymentSummary): string {
  if (payment.orderNumber) return `Order ${payment.orderNumber}`;
  if (payment.appointmentNumber) return `Appt ${payment.appointmentNumber}`;
  return '—';
}

useHead({ title: 'Payments' });
</script>

<template>
  <div>
    <div class="admin-page-head">
      <div>
        <h1>Payments &amp; deposits</h1>
        <p>Review submitted slips and references, approve or reject them, and record sandbox refunds. Every transition is written to the payment audit log.</p>
      </div>
      <div class="admin-page-actions">
        <NuxtLink to="/admin/payments" class="btn btn-ghost btn-sm" @click="status = 'SUBMITTED'; page = 1">Awaiting review</NuxtLink>
        <button type="button" class="btn btn-outline btn-sm" :disabled="pending" @click="refresh()"><UiIcon name="refresh" :size="15" /> Refresh</button>
      </div>
    </div>

    <div class="sandbox-banner" style="background: #fff; border: 1px solid var(--line); border-radius: 12px; padding: 13px 16px; margin-bottom: 14px">
      <UiIcon name="shield" :size="18" style="flex-shrink: 0; margin-top: 1px; color: var(--bronze-deep)" />
      <span><strong>DEMO / SANDBOX only.</strong> No payment gateway credentials are configured in this release. Approving a payment marks the linked order paid or appointment confirmed inside this application, but no real funds are captured. Replace the provider adapter before taking live payments.</span>
    </div>

    <div class="admin-card">
      <form class="admin-filters" @submit.prevent="submitSearch">
        <div class="search-input">
          <UiIcon name="search" :size="16" />
          <input v-model="searchInput" class="input" type="search" placeholder="Payment no., reference, customer, order…" aria-label="Search payments" />
        </div>
        <select v-model="status" class="select" aria-label="Filter by status">
          <option value="">Any status</option>
          <option value="PENDING">Pending</option>
          <option value="SUBMITTED">Awaiting review</option>
          <option value="APPROVED">Approved</option>
          <option value="REJECTED">Rejected</option>
          <option value="PARTIALLY_REFUNDED">Partially refunded</option>
          <option value="REFUNDED">Refunded</option>
        </select>
        <select v-model="method" class="select" aria-label="Filter by method">
          <option value="">Any method</option>
          <option value="PROMPTPAY_QR">PromptPay QR</option>
          <option value="BANK_TRANSFER">Bank transfer</option>
          <option value="SANDBOX_CARD">Sandbox card</option>
        </select>
        <select v-model="purpose" class="select" aria-label="Filter by purpose">
          <option value="">Orders &amp; services</option>
          <option value="ORDER">Order</option>
          <option value="DEPOSIT">Deposit</option>
          <option value="BALANCE">Balance</option>
        </select>
        <button type="submit" class="btn btn-primary btn-sm">Search</button>
        <button type="button" class="btn btn-ghost btn-sm" @click="clearFilters">Clear</button>
      </form>

      <div v-if="pending && !data" class="loading-block"><span class="spinner" /> Loading payments…</div>
      <div v-else-if="error" class="admin-empty">
        <strong>Payments could not be loaded.</strong>
        <p style="margin: 6px 0 12px">{{ error.message }}</p>
        <button type="button" class="btn btn-primary btn-sm" @click="refresh()">Try again</button>
      </div>
      <template v-else-if="data">
        <div v-if="data.items.length === 0" class="admin-empty">
          <strong>No payments match these filters.</strong>
          Try clearing the status or search term.
        </div>
        <div v-else class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th scope="col">Payment</th>
                <th scope="col">Customer</th>
                <th scope="col">For</th>
                <th scope="col">Method</th>
                <th scope="col">Status</th>
                <th class="num sortable" scope="col" @click="sortBy('amountMinor')">Amount <span class="sort-ind">{{ sortKey === 'amountMinor' ? (sortDesc ? '▼' : '▲') : '↕' }}</span></th>
                <th class="sortable" scope="col" @click="sortBy('createdAt')">Created <span class="sort-ind">{{ sortKey === 'createdAt' ? (sortDesc ? '▼' : '▲') : '↕' }}</span></th>
                <th class="actions" scope="col">Action</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="payment in rows" :key="payment.id">
                <td><span class="cell-main mono">{{ payment.paymentNumber }}</span><span class="cell-sub">{{ fmt.statusLabel(payment.purpose) }} · {{ payment.transferReference || payment.reference }}</span></td>
                <td><span class="cell-main">{{ payment.customerName }}</span><span class="cell-sub">{{ payment.customerEmail }}</span></td>
                <td><span class="cell-main">{{ targetLabel(payment) }}</span></td>
                <td>{{ fmt.statusLabel(payment.method) }}<span class="cell-sub">{{ payment.provider }} (sandbox)</span></td>
                <td><StatusBadge :status="payment.status" /></td>
                <td class="num">{{ fmt.minorToTHB(payment.amountMinor) }}</td>
                <td class="nowrap">{{ fmt.formatDateShort(payment.createdAt) }}<span class="cell-sub">{{ fmt.formatTime(payment.createdAt) }}</span></td>
                <td class="actions"><button type="button" class="btn btn-xs" :class="payment.status === 'SUBMITTED' ? 'btn-primary' : 'btn-outline'" @click="openPayment(payment.id)">{{ payment.status === 'SUBMITTED' ? 'Review' : 'Open' }}</button></td>
              </tr>
            </tbody>
          </table>
        </div>
        <PaginationBar v-if="data.totalPages > 1" :page="data.page" :total-pages="data.totalPages" :total="data.total" :limit="data.limit" @update:page="(value) => (page = value)" />
      </template>
    </div>

    <AdminPaymentDrawer :open="paymentOpen" :payment-id="paymentId" @close="paymentOpen = false" @changed="onChanged" />
  </div>
</template>
