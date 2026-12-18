<script setup lang="ts">
import type { OrderDetail, PaymentSummary } from '@serein/types';

definePageMeta({ layout: 'account', middleware: 'auth' });

const route = useRoute();
const router = useRouter();
const api = useApi();
const fmt = useFormat();
const toast = useToast();

const id = computed(() => String(route.params.id));
const { data: order, pending, error, refresh } = await useAsyncData(
  () => `account:order:${id.value}`,
  () => api.get<OrderDetail>(`/orders/${id.value}`),
  { watch: [id] },
);

const cancelOpen = ref(false);
const cancelReason = ref('');
const cancelling = ref(false);
const cancelError = ref('');

// productId → shop slug for the review deep link; resolved after hydration so
// the SSR markup stays identical on both sides.
const reviewSlugs = ref<Record<string, string | null>>({});
watch(
  () => (order.value?.status === 'COMPLETED' ? order.value.items.map((item) => item.productId) : []),
  async (productIds) => {
    const missing = productIds.filter((productId) => !(productId in reviewSlugs.value));
    if (missing.length === 0) return;
    const slugs = await Promise.all(missing.map((productId) => resolveProductSlug(productId)));
    const resolved: Record<string, string | null> = {};
    missing.forEach((productId, index) => {
      resolved[productId] = slugs[index] ?? null;
    });
    reviewSlugs.value = { ...reviewSlugs.value, ...resolved };
  },
  { immediate: true },
);

const hasSubmittedPayment = computed(() => Boolean(order.value?.payments.some((payment) => payment.status === 'SUBMITTED')));
const shippingLines = computed(() => {
  if (!order.value?.shippingAddress) return [];
  const a = order.value.shippingAddress;
  return [
    `${a.line1}${a.line2 ? `, ${a.line2}` : ''}`,
    `${a.subdistrict}, ${a.district}, ${a.province} ${a.postalCode}`,
  ];
});

let poll: ReturnType<typeof setInterval> | null = null;
watch(
  hasSubmittedPayment,
  (submitted) => {
    if (poll) {
      clearInterval(poll);
      poll = null;
    }
    if (submitted && import.meta.client) poll = setInterval(() => void refresh(), 15_000);
  },
  { immediate: true },
);
onBeforeUnmount(() => {
  if (poll) clearInterval(poll);
});

onMounted(async () => {
  if (route.query.placed) {
    toast.success('Order placed', 'Your items are reserved. Submit the demo payment slip below to start processing.');
    await router.replace({ path: route.path, query: {} });
  }
});

async function onPaymentUpdated(payment: PaymentSummary): Promise<void> {
  if (!order.value) return;
  order.value = { ...order.value, payments: order.value.payments.map((item) => (item.id === payment.id ? payment : item)) };
  await refresh();
}

async function refreshOrder(): Promise<void> {
  await refresh();
  toast.info('Order refreshed');
}

function openCancel(): void {
  cancelReason.value = '';
  cancelError.value = '';
  cancelOpen.value = true;
}

async function submitCancel(): Promise<void> {
  if (cancelling.value) return;
  cancelling.value = true;
  cancelError.value = '';
  try {
    await api.post<OrderDetail>(`/orders/${id.value}/cancel`, { reason: cancelReason.value.trim() || undefined });
    cancelOpen.value = false;
    toast.success('Order cancelled', 'Reserved stock has been released.');
    await refresh();
  } catch (err) {
    cancelError.value = err instanceof Error ? err.message : 'Could not cancel this order.';
  } finally {
    cancelling.value = false;
  }
}

useHead({ title: computed(() => (order.value ? `Order ${order.value.orderNumber}` : 'Order')) });
</script>

<template>
  <div>
    <div class="flex between items-center wrap-flex gap-12" style="margin-bottom: 18px">
      <NuxtLink to="/account/orders" class="btn-link"><UiIcon name="arrow-left" :size="15" /> All orders</NuxtLink>
      <button type="button" class="btn btn-ghost btn-sm" @click="refreshOrder"><UiIcon name="refresh" :size="14" /> Refresh order</button>
    </div>

    <div v-if="pending && !order" class="loading-block panel"><span class="spinner" /> Loading order…</div>
    <div v-else-if="error || !order" class="empty-state panel">
      <h3>We couldn't load this order.</h3>
      <p>{{ error?.message || 'It may not exist or belongs to another account.' }}</p>
      <NuxtLink to="/account/orders" class="btn btn-primary btn-sm">Back to orders</NuxtLink>
    </div>

    <template v-else>
      <div class="account-head">
        <div>
          <span class="eyebrow">Order {{ order.orderNumber }}</span>
          <h1>Thank you for your order.</h1>
          <p>Placed {{ fmt.formatDateTime(order.createdAt) }} · {{ fmt.statusLabel(order.fulfillmentType) }} · {{ order.items.reduce((sum, item) => sum + item.quantity, 0) }} item{{ order.items.reduce((sum, item) => sum + item.quantity, 0) === 1 ? '' : 's' }}</p>
        </div>
        <StatusBadge :status="order.status" />
      </div>

      <div v-if="order.status === 'CANCELLED' || order.status === 'REFUNDED'" class="notice" style="margin-bottom: 18px">
        <UiIcon name="info" :size="17" style="flex-shrink: 0; margin-top: 2px" />
        <span><strong>{{ fmt.statusLabel(order.status) }}.</strong> {{ order.cancelReason || 'This order is no longer active.' }} Reserved stock has been released<template v-if="order.status === 'REFUNDED'">, and any loyalty points earned were reversed</template>.</span>
      </div>
      <div v-else-if="order.status === 'PENDING_PAYMENT'" class="notice" style="margin-bottom: 18px">
        <UiIcon name="clock" :size="17" style="flex-shrink: 0; margin-top: 2px" />
        <span><strong>Payment needed.</strong> Your items are reserved while you submit the demo payment slip below. A staff member will review it; the order becomes paid only after approval.</span>
      </div>
      <div v-else-if="order.status === 'COMPLETED'" class="notice success" style="margin-bottom: 18px">
        <UiIcon name="check" :size="17" style="flex-shrink: 0; margin-top: 2px" />
        <span><strong>Order complete.</strong> Thank you for choosing SEREIN. Loyalty points for this order have been credited to your membership.</span>
      </div>

      <div class="review-grid">
        <div class="stack-lg">
          <section class="list-card" aria-labelledby="order-items-title">
            <div class="list-card-head">
              <h2 id="order-items-title" style="font-size: 26px">Items in this order</h2>
              <span class="hint">{{ fmt.statusLabel(order.fulfillmentType) }}</span>
            </div>
            <div class="panel-pad" style="padding-block: 8px">
              <div v-for="item in order.items" :key="item.id" class="order-item-row">
                <img :src="item.imageUrl || '/images/products/serum.jpg'" :alt="item.productName" width="48" height="58" />
                <div class="oi-main">
                  <strong>{{ item.productName }}</strong>
                  <span>{{ item.variantName }} · Qty {{ item.quantity }} · {{ fmt.money(item.unitPrice) }} each</span>
                  <NuxtLink
                    v-if="order.status === 'COMPLETED' && reviewSlugs[item.productId]"
                    :to="`/shop/${reviewSlugs[item.productId]}#reviews?review=1`"
                    class="btn-link"
                  >
                    Write a review <UiIcon name="arrow-right" :size="14" />
                  </NuxtLink>
                </div>
                <div class="oi-total">{{ fmt.money(item.lineTotal) }}</div>
              </div>
            </div>
            <div class="panel-pad" style="border-top: 1px solid var(--line); padding-top: 14px">
              <div class="summary-row"><span>Subtotal</span><span>{{ fmt.money(order.subtotal) }}</span></div>
              <div v-if="Number(order.discountTotal) > 0" class="summary-row discount"><span>Discount ({{ order.couponCode }})</span><span>−{{ fmt.money(order.discountTotal) }}</span></div>
              <div class="summary-row"><span>{{ order.fulfillmentType === 'PICKUP' ? 'Pickup' : 'Delivery' }}</span><span>{{ Number(order.shippingTotal) === 0 ? 'Complimentary' : fmt.money(order.shippingTotal) }}</span></div>
              <div class="summary-total"><span>Total</span><strong>{{ fmt.money(order.total) }}</strong></div>
            </div>
          </section>

          <section v-if="order.payments.length" aria-labelledby="order-payments-title">
            <h2 id="order-payments-title" class="serif" style="font-size: 30px; margin-bottom: 12px">Payment</h2>
            <div class="stack-md">
              <PaymentPanel v-for="payment in order.payments" :key="payment.id" :payment="payment" @updated="onPaymentUpdated" />
            </div>
          </section>
        </div>

        <aside class="stack-lg">
          <section class="panel panel-pad" aria-labelledby="order-delivery-title">
            <h2 id="order-delivery-title" class="serif" style="font-size: 28px; margin-bottom: 14px">{{ order.fulfillmentType === 'PICKUP' ? 'Studio pickup' : 'Delivery address' }}</h2>
            <template v-if="order.fulfillmentType === 'PICKUP'">
              <p class="muted" style="font-size: 13.5px; line-height: 1.75">Collect from SEREIN Studio, Sukhumvit Soi 31, Watthana, Bangkok. Bring your order number — we'll let you know as soon as it is ready.</p>
            </template>
            <template v-else-if="order.shippingAddress">
              <p style="font-size: 13.5px; line-height: 1.75">
                <strong>{{ order.shippingAddress.recipientName }}</strong><br />
                <template v-for="(line, index) in shippingLines" :key="index">{{ line }}<br /></template>
                {{ order.shippingAddress.phone }}
              </p>
            </template>
            <p v-if="order.customerNote" class="hint" style="margin-top: 12px"><strong>Your note:</strong> {{ order.customerNote }}</p>
            <button v-if="order.canCancel" type="button" class="btn btn-ghost btn-sm" style="color: var(--danger); margin-top: 16px" @click="openCancel">Cancel order</button>
            <p v-else-if="order.status === 'PAID' || order.status === 'PROCESSING' || order.status === 'READY_FOR_PICKUP'" class="hint" style="margin-top: 14px">Need to cancel after paying? Contact the studio or use the order management team — a paid order is cancelled by recording a refund.</p>
          </section>

          <section class="panel panel-pad" aria-labelledby="order-timeline-title">
            <h2 id="order-timeline-title" class="serif" style="font-size: 28px; margin-bottom: 16px">Order progress</h2>
            <ol class="timeline">
              <li v-for="entry in order.history" :key="entry.id">
                <strong>{{ fmt.statusLabel(entry.toStatus) }}</strong>
                <span>{{ fmt.formatDateTime(entry.createdAt) }}</span>
                <p v-if="entry.note">{{ entry.note }}</p>
              </li>
            </ol>
          </section>
        </aside>
      </div>

      <ModalShell :open="cancelOpen" title="Cancel this order?" :subtitle="order.orderNumber" @close="cancelOpen = false">
        <div class="form-stack">
          <p class="muted" style="font-size: 13.5px; line-height: 1.7">Reserved stock will be released immediately and the unpaid payment will be closed. This cannot be undone — you would need to place a new order.</p>
          <div class="field">
            <label class="label" for="order-cancel-reason">Reason <span class="muted">(optional)</span></label>
            <textarea id="order-cancel-reason" v-model="cancelReason" class="textarea" rows="3" maxlength="500" placeholder="Changed my mind, wrong item, found something else…" />
          </div>
          <p v-if="cancelError" class="form-error" role="alert">{{ cancelError }}</p>
        </div>
        <template #footer>
          <button type="button" class="btn btn-sm btn-ghost" @click="cancelOpen = false">Keep order</button>
          <button type="button" class="btn btn-sm btn-danger" :disabled="cancelling" @click="submitCancel">{{ cancelling ? 'Cancelling…' : 'Cancel order' }}</button>
        </template>
      </ModalShell>
    </template>
  </div>
</template>
