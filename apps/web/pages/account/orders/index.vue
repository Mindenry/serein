<script setup lang="ts">
import type { OrderSummary, Paginated } from '@serein/types';

definePageMeta({ layout: 'account', middleware: 'auth' });

const api = useApi();
const fmt = useFormat();

const status = ref('');
const page = ref(1);

const { data, pending, error, refresh } = await useAsyncData(
  'account:orders',
  () => api.get<Paginated<OrderSummary>>('/me/orders', { page: page.value, limit: 10, status: status.value || undefined }),
  { watch: [status, page] },
);

watch(status, () => {
  page.value = 1;
});

useHead({ title: 'Orders' });
</script>

<template>
  <div>
    <div class="account-head">
      <div>
        <span class="eyebrow">Your collection</span>
        <h1>Orders</h1>
        <p>Track payments, delivery or pickup, and past orders.</p>
      </div>
      <NuxtLink to="/shop" class="btn btn-primary btn-sm"><UiIcon name="bag" :size="15" /> Continue shopping</NuxtLink>
    </div>

    <div class="flex between items-center gap-12 wrap-flex" style="margin-bottom: 16px">
      <p class="muted" style="font-size: 13px">{{ data ? `${data.total} order${data.total === 1 ? '' : 's'}` : 'Loading orders' }}</p>
      <div class="flex items-center gap-8">
        <label for="order-status" class="sr-only">Filter orders by status</label>
        <select id="order-status" v-model="status" class="select input-sm" style="width: auto; min-width: 180px">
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
      </div>
    </div>

    <div v-if="pending && !data" class="loading-block panel"><span class="spinner" /> Loading orders…</div>
    <div v-else-if="error" class="empty-state panel">
      <h3>We couldn't load your orders.</h3>
      <p>{{ error.message }}</p>
      <button type="button" class="btn btn-primary btn-sm" @click="refresh()">Try again</button>
    </div>
    <template v-else-if="data">
      <div v-if="data.items.length === 0" class="empty-state panel">
        <UiIcon name="bag" :size="28" />
        <h3>{{ status ? 'No orders with that status.' : 'No orders yet.' }}</h3>
        <p>{{ status ? 'Try another status filter.' : 'When you place an order it will appear here with its payment and delivery progress.' }}</p>
        <NuxtLink to="/shop" class="btn btn-primary btn-sm">Shop the collection</NuxtLink>
      </div>
      <div v-else class="list-card">
        <article v-for="order in data.items" :key="order.id" class="list-row">
          <div class="list-row-main">
            <StatusBadge :status="order.status" />
            <strong style="font-family: var(--serif); font-size: 24px; font-weight: 400; margin-top: 6px">{{ order.orderNumber }}</strong>
            <span>{{ fmt.formatDate(order.createdAt) }} · {{ order.itemCount }} item{{ order.itemCount === 1 ? '' : 's' }} · {{ fmt.statusLabel(order.fulfillmentType) }}<template v-if="order.couponCode"> · {{ order.couponCode }}</template></span>
          </div>
          <div class="text-right" style="min-width: 110px">
            <strong style="display: block; font-size: 14px">{{ fmt.minorToTHB(order.totalMinor) }}</strong>
            <span class="hint">{{ order.paidAt ? 'Paid' : 'Awaiting payment' }}</span>
          </div>
          <NuxtLink :to="`/account/orders/${order.id}`" class="btn btn-sm" :class="order.status === 'PENDING_PAYMENT' ? 'btn-primary' : 'btn-outline'">
            {{ order.status === 'PENDING_PAYMENT' ? 'Complete payment' : 'View order' }}
          </NuxtLink>
        </article>
        <PaginationBar v-if="data.totalPages > 1" :page="data.page" :total-pages="data.totalPages" :total="data.total" :limit="data.limit" @update:page="(value) => (page = value)" />
      </div>
    </template>
  </div>
</template>
