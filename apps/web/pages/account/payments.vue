<script setup lang="ts">
import type { PaymentSummary } from '@serein/types';

definePageMeta({ layout: 'account', middleware: 'auth' });

const api = useApi();
const fmt = useFormat();

const { data: payments, pending, error, refresh } = await useAsyncData('account:payments', () => api.get<PaymentSummary[]>('/me/payments'));
const selected = ref<PaymentSummary | null>(null);
const modalOpen = ref(false);

function openPayment(payment: PaymentSummary): void {
  selected.value = payment;
  modalOpen.value = true;
}

function onUpdated(payment: PaymentSummary): void {
  if (payments.value) {
    payments.value = payments.value.map((item) => (item.id === payment.id ? payment : item));
    selected.value = payment;
  }
}

function relatedLink(payment: PaymentSummary): string | null {
  if (payment.orderId) return `/account/orders/${payment.orderId}`;
  if (payment.appointmentId) return `/account/appointments/${payment.appointmentId}`;
  return null;
}

function relatedLabel(payment: PaymentSummary): string {
  if (payment.orderNumber) return `Order ${payment.orderNumber}`;
  if (payment.appointmentNumber) return `Appointment ${payment.appointmentNumber}`;
  return '—';
}

useHead({ title: 'Payments' });
</script>

<template>
  <div>
    <div class="account-head">
      <div>
        <span class="eyebrow">Your records</span>
        <h1>Payments</h1>
        <p>Every deposit, order payment and refund on your account. All payments in this build are DEMO / SANDBOX.</p>
      </div>
    </div>

    <div class="loading-block panel" v-if="pending && !payments"><span class="spinner" /> Loading payments…</div>
    <div v-else-if="error" class="empty-state panel">
      <h3>We couldn't load your payments.</h3>
      <p>{{ error.message }}</p>
      <button type="button" class="btn btn-primary btn-sm" @click="refresh()">Try again</button>
    </div>
    <div v-else-if="!payments || payments.length === 0" class="empty-state panel">
      <UiIcon name="payments" :size="28" />
      <h3>No payments yet.</h3>
      <p>When you reserve a treatment or place an order, its payment record will appear here.</p>
      <div class="flex gap-8 wrap-flex">
        <NuxtLink to="/booking" class="btn btn-primary btn-sm">Book a treatment</NuxtLink>
        <NuxtLink to="/shop" class="btn btn-outline btn-sm">Shop the collection</NuxtLink>
      </div>
    </div>
    <div v-else class="list-card">
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th scope="col">Payment</th>
              <th scope="col">For</th>
              <th scope="col">Method</th>
              <th scope="col">Date</th>
              <th scope="col" class="num">Amount</th>
              <th scope="col">Status</th>
              <th scope="col" class="actions">Action</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="payment in payments" :key="payment.id">
              <td><span class="cell-main mono">{{ payment.paymentNumber }}</span><span class="cell-sub">Ref {{ payment.reference }}</span></td>
              <td>
                <NuxtLink v-if="relatedLink(payment)" :to="relatedLink(payment)!" class="cell-main" style="color: var(--forest)">{{ relatedLabel(payment) }}</NuxtLink>
                <span v-else class="cell-main">{{ relatedLabel(payment) }}</span>
                <span class="cell-sub">{{ fmt.statusLabel(payment.purpose) }}</span>
              </td>
              <td>{{ fmt.statusLabel(payment.method) }}</td>
              <td>{{ fmt.formatDate(payment.createdAt) }}</td>
              <td class="num">{{ fmt.minorToTHB(payment.amountMinor) }}</td>
              <td><StatusBadge :status="payment.status" /></td>
              <td class="actions"><button type="button" class="btn btn-outline btn-xs" @click="openPayment(payment)">View</button></td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <ModalShell :open="modalOpen" :title="selected ? `Payment ${selected.paymentNumber}` : 'Payment'" size="wide" @close="modalOpen = false">
      <PaymentPanel v-if="selected" :payment="selected" @updated="onUpdated" />
    </ModalShell>
  </div>
</template>
