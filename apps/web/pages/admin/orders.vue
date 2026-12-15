<script setup lang="ts">
import type { OrderDetail, OrderSummary, Paginated } from '@serein/types';

definePageMeta({ layout: 'admin', middleware: 'admin' });

const api = useApi();
const fmt = useFormat();
const toast = useToast();
const confirmDialog = useConfirm();
const auth = useAuth();

const searchInput = ref('');
const appliedSearch = ref('');
const status = ref('');
const fulfillmentType = ref('');
const from = ref('');
const to = ref('');
const page = ref(1);
const sortKey = ref<'createdAt' | 'totalMinor'>('createdAt');
const sortDesc = ref(true);

const query = computed(() => ({
  page: page.value,
  limit: 15,
  search: appliedSearch.value || undefined,
  status: status.value || undefined,
  fulfillmentType: fulfillmentType.value || undefined,
  from: from.value || undefined,
  to: to.value || undefined,
}));

const { data, pending, error, refresh } = await useAsyncData(
  'admin:orders',
  () => api.get<Paginated<OrderSummary>>('/admin/orders', query.value),
  { watch: [query] },
);

watch([status, fulfillmentType, from, to], () => {
  page.value = 1;
});

const rows = computed(() => {
  const items = [...(data.value?.items ?? [])];
  items.sort((a, b) => {
    const direction = sortDesc.value ? -1 : 1;
    if (sortKey.value === 'totalMinor') return direction * (a.totalMinor - b.totalMinor);
    return direction * a.createdAt.localeCompare(b.createdAt);
  });
  return items;
});

function sortBy(key: 'createdAt' | 'totalMinor'): void {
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
  fulfillmentType.value = '';
  from.value = '';
  to.value = '';
  page.value = 1;
}

const detailOpen = ref(false);
const detailId = ref<string | null>(null);
const detail = ref<OrderDetail | null>(null);
const detailLoading = ref(false);
const detailError = ref('');
const actionBusy = ref(false);
const actionError = ref('');
const cancelOpen = ref(false);
const cancelReason = ref('');
const paymentOpen = ref(false);
const paymentId = ref<string | null>(null);

const nextActions = computed(() => {
  const order = detail.value;
  if (!order) return [] as Array<{ target: string; label: string; tone: string }>;
  if (order.status === 'PAID') return [{ target: 'PROCESSING', label: 'Start processing', tone: 'btn-primary' }];
  if (order.status === 'PROCESSING') {
    return order.fulfillmentType === 'PICKUP'
      ? [{ target: 'READY_FOR_PICKUP', label: 'Mark ready for pickup', tone: 'btn-primary' }]
      : [{ target: 'SHIPPED', label: 'Mark as shipped', tone: 'btn-primary' }];
  }
  if (order.status === 'READY_FOR_PICKUP' || order.status === 'SHIPPED') {
    return [{ target: 'COMPLETED', label: 'Complete order', tone: 'btn-primary' }];
  }
  return [];
});

async function loadDetail(id: string): Promise<void> {
  detailLoading.value = true;
  detailError.value = '';
  actionError.value = '';
  try {
    detail.value = await api.get<OrderDetail>(`/admin/orders/${id}`);
  } catch (err) {
    detail.value = null;
    detailError.value = err instanceof Error ? err.message : 'Could not load the order.';
  } finally {
    detailLoading.value = false;
  }
}

async function openDetail(id: string): Promise<void> {
  detailId.value = id;
  detailOpen.value = true;
  cancelOpen.value = false;
  cancelReason.value = '';
  await loadDetail(id);
}

async function advance(target: string): Promise<void> {
  if (!detail.value || actionBusy.value) return;
  if (target === 'COMPLETED') {
    const points = Math.floor(Math.round(Number(detail.value.total) * 100) / 100 / 100);
    const ok = await confirmDialog.confirm({
      title: 'Complete this order?',
      message: `This closes ${detail.value.orderNumber} as completed and credits ${points} membership point(s) to the customer. This cannot be undone.`,
      confirmLabel: 'Complete order',
    });
    if (!ok) return;
  }
  actionBusy.value = true;
  actionError.value = '';
  try {
    detail.value = await api.patch<OrderDetail>(`/admin/orders/${detail.value.id}/status`, { status: target });
    toast.success('Order updated', `${detail.value.orderNumber} is now ${fmt.statusLabel(target).toLowerCase()}.`);
    await refresh();
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : 'Could not update the order.';
  } finally {
    actionBusy.value = false;
  }
}

async function submitCancel(): Promise<void> {
  if (!detail.value || actionBusy.value) return;
  const ok = await confirmDialog.confirm({
    title: 'Cancel this unpaid order?',
    message: `Reserved stock for ${detail.value.orderNumber} will be released and the unpaid payment record will be closed. This cannot be undone.`,
    confirmLabel: 'Cancel order',
    tone: 'danger',
  });
  if (!ok) return;
  actionBusy.value = true;
  actionError.value = '';
  try {
    detail.value = await api.post<OrderDetail>(`/admin/orders/${detail.value.id}/cancel`, { reason: cancelReason.value.trim() || undefined });
    cancelOpen.value = false;
    toast.success('Order cancelled');
    await refresh();
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : 'Could not cancel the order.';
  } finally {
    actionBusy.value = false;
  }
}

function openPayment(id: string): void {
  paymentId.value = id;
  paymentOpen.value = true;
}

async function onPaymentChanged(): Promise<void> {
  if (detailId.value) await loadDetail(detailId.value);
  await refresh();
}

function addressLines(): string[] {
  const address = detail.value?.shippingAddress;
  if (!address) return [];
  return [
    address.recipientName ?? '',
    `${address.line1 ?? ''}${address.line2 ? `, ${address.line2}` : ''}`,
    `${address.subdistrict ?? ''}, ${address.district ?? ''}, ${address.province ?? ''} ${address.postalCode ?? ''}`,
    address.phone ?? '',
  ];
}

useHead({ title: 'Orders' });
</script>

<template>
  <div>
    <div class="admin-page-head">
      <div>
        <h1>Orders</h1>
        <p>Process paid orders, track reservations and refunds. Orders only become paid when a submitted payment is approved.</p>
      </div>
      <div class="admin-page-actions">
        <button type="button" class="btn btn-outline btn-sm" :disabled="pending" @click="refresh()"><UiIcon name="refresh" :size="15" /> Refresh</button>
      </div>
    </div>

    <div class="admin-card">
      <form class="admin-filters" @submit.prevent="submitSearch">
        <div class="search-input">
          <UiIcon name="search" :size="16" />
          <input v-model="searchInput" class="input" type="search" placeholder="Order number, customer or email…" aria-label="Search orders" />
        </div>
        <select v-model="status" class="select" aria-label="Filter by status">
          <option value="">Any status</option>
          <option value="PENDING_PAYMENT">Pending payment</option>
          <option value="PAID">Paid</option>
          <option value="PROCESSING">Processing</option>
          <option value="READY_FOR_PICKUP">Ready for pickup</option>
          <option value="SHIPPED">Shipped</option>
          <option value="COMPLETED">Completed</option>
          <option value="CANCELLED">Cancelled</option>
          <option value="REFUNDED">Refunded</option>
        </select>
        <select v-model="fulfillmentType" class="select" aria-label="Filter by fulfilment">
          <option value="">Delivery &amp; pickup</option>
          <option value="DELIVERY">Delivery</option>
          <option value="PICKUP">Pickup</option>
        </select>
        <input v-model="from" class="input" type="date" aria-label="From date" />
        <input v-model="to" class="input" type="date" aria-label="To date" />
        <button type="submit" class="btn btn-primary btn-sm">Search</button>
        <button type="button" class="btn btn-ghost btn-sm" @click="clearFilters">Clear</button>
      </form>

      <div v-if="pending && !data" class="loading-block"><span class="spinner" /> Loading orders…</div>
      <div v-else-if="error" class="admin-empty">
        <strong>Orders could not be loaded.</strong>
        <p style="margin: 6px 0 12px">{{ error.message }}</p>
        <button type="button" class="btn btn-primary btn-sm" @click="refresh()">Try again</button>
      </div>
      <template v-else-if="data">
        <div v-if="data.items.length === 0" class="admin-empty">
          <strong>No orders match these filters.</strong>
          Clear the date range or status and try again.
        </div>
        <div v-else class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th class="sortable" scope="col" @click="sortBy('createdAt')">Order <span class="sort-ind">{{ sortKey === 'createdAt' ? (sortDesc ? '▼' : '▲') : '↕' }}</span></th>
                <th scope="col">Customer</th>
                <th scope="col">Fulfilment</th>
                <th scope="col">Status</th>
                <th scope="col">Payment</th>
                <th class="num sortable" scope="col" @click="sortBy('totalMinor')">Total <span class="sort-ind">{{ sortKey === 'totalMinor' ? (sortDesc ? '▼' : '▲') : '↕' }}</span></th>
                <th class="actions" scope="col">Action</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="order in rows" :key="order.id">
                <td><span class="cell-main mono">{{ order.orderNumber }}</span><span class="cell-sub">{{ fmt.formatDate(order.createdAt) }} · {{ order.itemCount }} item(s)</span></td>
                <td><span class="cell-main">{{ order.customerName }}</span><span class="cell-sub">{{ order.customerEmail }}</span></td>
                <td>{{ fmt.statusLabel(order.fulfillmentType) }}<span v-if="order.couponCode" class="cell-sub">Coupon {{ order.couponCode }}</span></td>
                <td><StatusBadge :status="order.status" /></td>
                <td>
                  <template v-if="order.status === 'PENDING_PAYMENT'"><StatusBadge status="PENDING_PAYMENT" label="Awaiting payment" /></template>
                  <template v-else-if="order.status === 'CANCELLED'"><span class="hint">No payment taken</span></template>
                  <template v-else-if="order.status === 'REFUNDED'"><StatusBadge status="REFUNDED" /></template>
                  <template v-else><StatusBadge status="PAID" /></template>
                </td>
                <td class="num">{{ fmt.minorToTHB(order.totalMinor) }}</td>
                <td class="actions"><button type="button" class="btn btn-outline btn-xs" @click="openDetail(order.id)">Open</button></td>
              </tr>
            </tbody>
          </table>
        </div>
        <PaginationBar v-if="data.totalPages > 1" :page="data.page" :total-pages="data.totalPages" :total="data.total" :limit="data.limit" @update:page="(value) => (page = value)" />
      </template>
    </div>

    <ModalShell :open="detailOpen" :title="detail ? `Order ${detail.orderNumber}` : 'Order'" :subtitle="detail ? `${detail.customerName} · ${fmt.statusLabel(detail.status)}` : undefined" size="xl" @close="detailOpen = false">
      <div v-if="detailLoading && !detail" class="loading-block"><span class="spinner" /> Loading order…</div>
      <div v-else-if="detailError" class="empty-state compact">
        <h3 style="font-size: 22px">Could not load this order.</h3>
        <p>{{ detailError }}</p>
        <button v-if="detailId" type="button" class="btn btn-primary btn-sm" @click="loadDetail(detailId)">Try again</button>
      </div>
      <template v-else-if="detail">
        <div class="drawer-summary">
          <div><span>Order total</span><strong>{{ fmt.money(detail.total) }}</strong></div>
          <div><span>Discount</span><strong>{{ fmt.money(detail.discountTotal) }}</strong></div>
          <div><span>Status</span><strong style="font-family: var(--sans); font-size: 14px; font-weight: 600; line-height: 1.5">{{ fmt.statusLabel(detail.status) }}</strong></div>
        </div>

        <p v-if="actionError" class="form-error" role="alert" style="margin-bottom: 14px">{{ actionError }}</p>

        <div class="admin-grid-2 even">
          <div>
            <h4 style="font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); margin-bottom: 4px">Items</h4>
            <div v-for="item in detail.items" :key="item.id" class="order-item-row">
              <img :src="item.imageUrl || '/images/products/serum.jpg'" :alt="item.productName" width="48" height="58" />
              <div class="oi-main"><strong>{{ item.productName }}</strong><span>{{ item.variantName }} · {{ item.sku }} · {{ item.quantity }} × {{ fmt.money(item.unitPrice) }}</span></div>
              <div class="oi-total">{{ fmt.money(item.lineTotal) }}</div>
            </div>
            <div class="subpanel" style="margin-top: 14px">
              <div class="summary-row"><span>Subtotal</span><span>{{ fmt.money(detail.subtotal) }}</span></div>
              <div v-if="Number(detail.discountTotal) > 0" class="summary-row discount"><span>Coupon {{ detail.couponCode }}</span><span>−{{ fmt.money(detail.discountTotal) }}</span></div>
              <div class="summary-row"><span>{{ fmt.statusLabel(detail.fulfillmentType) }}</span><span>{{ Number(detail.shippingTotal) === 0 ? 'Complimentary' : fmt.money(detail.shippingTotal) }}</span></div>
              <div class="summary-total"><span>Total</span><strong>{{ fmt.money(detail.total) }}</strong></div>
            </div>

            <dl class="detail-list" style="margin-top: 16px">
              <div><dt>Customer</dt><dd>{{ detail.customerName }}<br /><span class="muted">{{ detail.customerEmail }}</span></dd></div>
              <div><dt>Placed / paid</dt><dd>{{ fmt.formatDateTime(detail.createdAt) }}<br /><span class="muted">{{ detail.paidAt ? `Paid ${fmt.formatDateTime(detail.paidAt)}` : 'Not paid yet' }}</span></dd></div>
              <div v-if="detail.shippingAddress"><dt>Delivery address</dt><dd><template v-for="(line, i) in addressLines()" :key="i">{{ line }}<br /></template></dd></div>
              <div v-else><dt>Fulfilment</dt><dd>Studio pickup — Sukhumvit Soi 31, Bangkok</dd></div>
              <div v-if="detail.customerNote"><dt>Customer note</dt><dd>{{ detail.customerNote }}</dd></div>
              <div v-if="detail.cancelReason"><dt>Cancellation / refund reason</dt><dd>{{ detail.cancelReason }}</dd></div>
            </dl>

            <div class="flex gap-8 wrap-flex" style="margin-top: 18px">
              <button v-for="button in nextActions" :key="button.target" type="button" class="btn btn-sm" :class="button.tone" :disabled="actionBusy" @click="advance(button.target)">{{ button.label }}</button>
              <button v-if="detail.canCancel" type="button" class="btn btn-ghost btn-sm" style="color: var(--danger)" :disabled="actionBusy" @click="cancelOpen = !cancelOpen">Cancel unpaid order</button>
              <span v-if="nextActions.length === 0 && !detail.canCancel" class="hint">
                {{ detail.status === 'COMPLETED' ? 'Order completed — points credited if eligible.' : detail.status === 'REFUNDED' ? 'Fully refunded. No further order actions.' : ['PAID', 'PROCESSING', 'READY_FOR_PICKUP', 'SHIPPED'].includes(detail.status) ? 'Refund via the approved payment below to cancel a paid order.' : 'No actions available for this order.' }}
              </span>
            </div>

            <div v-if="cancelOpen && detail.canCancel" class="subpanel" style="margin-top: 14px">
              <h3>Cancel unpaid order</h3>
              <div class="field">
                <label class="label" for="order-admin-cancel">Reason <span class="muted">(optional)</span></label>
                <input id="order-admin-cancel" v-model="cancelReason" class="input input-sm" type="text" maxlength="500" placeholder="e.g. Customer asked by phone" />
              </div>
              <div class="flex gap-8" style="margin-top: 10px">
                <button type="button" class="btn btn-danger btn-sm" :disabled="actionBusy" @click="submitCancel">{{ actionBusy ? 'Cancelling…' : 'Confirm cancellation' }}</button>
                <button type="button" class="btn btn-ghost btn-sm" @click="cancelOpen = false">Keep order</button>
              </div>
            </div>
          </div>

          <div>
            <h4 style="font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); margin-bottom: 8px">Payments</h4>
            <div v-if="detail.payments.length === 0" class="hint">No payment record for this order.</div>
            <div v-else class="mini-list">
              <div v-for="payment in detail.payments" :key="payment.id" class="mini-list-item">
                <div class="mini-main">
                  <strong>{{ fmt.minorToTHB(payment.amountMinor) }} · {{ fmt.statusLabel(payment.method) }}</strong>
                  <span>{{ payment.paymentNumber }} · <StatusBadge :status="payment.status" /></span>
                </div>
                <button v-if="auth.can('payments:read')" type="button" class="btn btn-outline btn-xs" @click="openPayment(payment.id)">Review</button>
              </div>
            </div>

            <h4 style="font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); margin: 20px 0 8px">Status history</h4>
            <ol class="timeline">
              <li v-for="entry in detail.history" :key="entry.id">
                <strong>{{ fmt.statusLabel(entry.toStatus) }}</strong>
                <span>{{ fmt.formatDateTime(entry.createdAt) }}</span>
                <p v-if="entry.note">{{ entry.note }}</p>
              </li>
            </ol>
          </div>
        </div>
      </template>
    </ModalShell>

    <AdminPaymentDrawer :open="paymentOpen" :payment-id="paymentId" @close="paymentOpen = false" @changed="onPaymentChanged" />
  </div>
</template>
