<script setup lang="ts">
import type { DashboardOverview } from '@serein/types';

definePageMeta({ layout: 'admin', middleware: 'admin' });

const api = useApi();
const fmt = useFormat();

const { data, pending, error, refresh } = await useAsyncData('admin:dashboard', () => api.get<DashboardOverview>('/admin/dashboard'));

const paymentOpen = ref(false);
const paymentId = ref<string | null>(null);

function openPayment(id: string): void {
  paymentId.value = id;
  paymentOpen.value = true;
}

async function onPaymentChanged(): Promise<void> {
  await refresh();
}

const kpis = computed(() => {
  const d = data.value;
  if (!d) return [];
  return [
    { label: "Today's net revenue", value: fmt.minorToTHB(d.revenue.todayMinor), hint: 'Approved payments minus refunds today', icon: 'chart', primary: true },
    { label: 'Month to date', value: fmt.minorToTHB(d.revenue.monthMinor), hint: `Last ${d.revenueTrend.length} days: ${fmt.minorToTHB(d.revenue.rangeMinor)}`, icon: 'reports' },
    { label: 'Pending payments', value: String(d.revenue.pendingPaymentsCount), hint: `${fmt.minorToTHB(d.revenue.pendingPaymentsMinor)} awaiting review`, icon: 'payments' },
    { label: "Today's appointments", value: String(d.appointments.today), hint: `${d.appointments.upcoming} upcoming · ${d.appointments.pendingPayment} pending payment`, icon: 'calendar' },
    { label: 'Completed services', value: String(d.appointments.completedRange), hint: `In the last ${d.revenueTrend.length} days`, icon: 'services' },
    { label: 'Cancellation rate', value: `${d.appointments.cancellationRate}%`, hint: `No-show rate ${d.appointments.noShowRate}% (appointments in range)`, icon: 'alert' },
    { label: 'Orders to process', value: String(d.orders.toProcess), hint: `${d.orders.pendingPayment} pending payment · ${d.orders.range} orders in range`, icon: 'orders' },
    { label: 'Low-stock variants', value: String(d.lowStock.length), hint: 'At or below their stock threshold', icon: 'inventory' },
  ];
});
</script>

<template>
  <div>
    <div class="admin-page-head">
      <div>
        <h1>Dashboard</h1>
        <p>Live operational snapshot from the database. Revenue recognises approved payments (sandbox) and subtracts completed refunds by Asia/Bangkok date.</p>
      </div>
      <div class="admin-page-actions">
        <span v-if="data" class="hint">Range {{ fmt.formatDate(`${data.range.from}T12:00:00+07:00`) }} – {{ fmt.formatDate(`${data.range.to}T12:00:00+07:00`) }}</span>
        <button type="button" class="btn btn-outline btn-sm" :disabled="pending" @click="refresh()"><UiIcon name="refresh" :size="15" /> Refresh</button>
      </div>
    </div>

    <div v-if="pending && !data" class="admin-kpi-grid">
      <div v-for="n in 8" :key="n" class="skeleton" style="height: 118px; border-radius: 12px" />
    </div>
    <div v-else-if="error" class="admin-card admin-empty">
      <strong>Dashboard data could not be loaded.</strong>
      <p style="margin: 6px 0 12px">{{ error.message }}</p>
      <button type="button" class="btn btn-primary btn-sm" @click="refresh()">Try again</button>
    </div>

    <template v-else-if="data">
      <div class="admin-kpi-grid">
        <div v-for="kpi in kpis" :key="kpi.label" class="admin-kpi" :class="{ primary: kpi.primary }">
          <span class="admin-kpi-icon"><UiIcon :name="kpi.icon" :size="19" /></span>
          <div class="admin-kpi-label">{{ kpi.label }}</div>
          <div class="admin-kpi-value">{{ kpi.value }}</div>
          <div class="admin-kpi-hint">{{ kpi.hint }}</div>
        </div>
      </div>

      <div class="admin-grid-2" style="margin-top: 16px">
        <section class="admin-card">
          <div class="admin-card-head">
            <div>
              <h2>Revenue trend</h2>
              <p>Daily net revenue · orders vs services (THB)</p>
            </div>
            <NuxtLink to="/admin/reports?type=revenue" class="btn-link" style="min-height: 0; font-size: 12.5px">Revenue report <UiIcon name="arrow-right" :size="14" /></NuxtLink>
          </div>
          <div class="admin-card-body">
            <RevenueChart :data="data.revenueTrend" />
          </div>
        </section>

        <section class="admin-card">
          <div class="admin-card-head">
            <div>
              <h2>Payments awaiting review</h2>
              <p>Submitted slips and references</p>
            </div>
            <NuxtLink to="/admin/payments?status=SUBMITTED" class="btn-link" style="min-height: 0; font-size: 12.5px">All payments</NuxtLink>
          </div>
          <div class="admin-card-body" style="padding-block: 6px">
            <div v-if="data.pendingPayments.length === 0" class="admin-empty">
              <strong>Nothing waiting for review.</strong>
              Submitted payments will appear here.
            </div>
            <div v-for="payment in data.pendingPayments" :key="payment.id" class="mini-list-item">
              <div class="mini-main">
                <strong>{{ payment.customerName }} · {{ fmt.minorToTHB(payment.amountMinor) }}</strong>
                <span>{{ payment.orderNumber || payment.appointmentNumber }} · {{ fmt.statusLabel(payment.method) }} · {{ fmt.formatDateShort(payment.submittedAt) }}</span>
              </div>
              <button type="button" class="btn btn-outline btn-xs" @click="openPayment(payment.id)">Review</button>
            </div>
          </div>
        </section>
      </div>

      <div class="admin-grid-2" style="margin-top: 16px">
        <section class="admin-card">
          <div class="admin-card-head">
            <div>
              <h2>Today's appointments</h2>
              <p>{{ data.recentAppointments.length }} scheduled today (cancelled and expired excluded)</p>
            </div>
            <NuxtLink to="/admin/appointments" class="btn-link" style="min-height: 0; font-size: 12.5px">All appointments</NuxtLink>
          </div>
          <div class="admin-card-body flush">
            <div v-if="data.recentAppointments.length === 0" class="admin-empty">
              <strong>No appointments today.</strong>
              The calendar is clear — a good moment to review the week ahead.
            </div>
            <div v-else class="table-scroll">
              <table class="data-table">
                <thead><tr><th>Time</th><th>Guest &amp; treatment</th><th>Practitioner</th><th>Status</th><th class="num">Value</th></tr></thead>
                <tbody>
                  <tr v-for="appt in data.recentAppointments" :key="appt.id">
                    <td class="nowrap"><span class="cell-main">{{ fmt.formatTime(appt.startAt) }}</span><span class="cell-sub">{{ fmt.formatTime(appt.endAt) }}</span></td>
                    <td><span class="cell-main">{{ appt.customerName }}</span><span class="cell-sub">{{ appt.serviceName }} · {{ appt.appointmentNumber }}</span></td>
                    <td><span class="flex items-center gap-8"><span class="color-dot" :style="{ background: appt.staffColor }" />{{ appt.staffName }}</span></td>
                    <td><StatusBadge :status="appt.status" /></td>
                    <td class="num">{{ fmt.money(appt.totalAmount) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <section class="admin-card">
          <div class="admin-card-head">
            <div>
              <h2>Low stock</h2>
              <p>Available units at or below threshold</p>
            </div>
            <NuxtLink to="/admin/inventory?lowStock=true" class="btn-link" style="min-height: 0; font-size: 12.5px">Inventory</NuxtLink>
          </div>
          <div class="admin-card-body" style="padding-block: 6px">
            <div v-if="data.lowStock.length === 0" class="admin-empty">
              <strong>Stock levels look healthy.</strong>
              No variant is at or below its threshold.
            </div>
            <div v-for="item in data.lowStock" :key="item.variantId" class="mini-list-item">
              <div class="mini-main">
                <strong>{{ item.productName }} · {{ item.variantName }}</strong>
                <span>{{ item.sku }} · threshold {{ item.threshold }}</span>
              </div>
              <span class="badge" :class="item.available <= 0 ? 'danger' : 'warning'">{{ item.available }} available</span>
            </div>
          </div>
        </section>
      </div>

      <div class="admin-grid-3" style="margin-top: 16px">
        <section class="admin-card">
          <div class="admin-card-head"><div><h2>Top products</h2><p>Paid orders in range</p></div></div>
          <div class="admin-card-body" style="padding-block: 6px">
            <div v-if="data.topProducts.length === 0" class="admin-empty">No paid product sales in this period yet.</div>
            <div v-for="(product, index) in data.topProducts" :key="product.productName" class="mini-list-item">
              <div class="mini-main"><strong>{{ index + 1 }}. {{ product.productName }}</strong><span>{{ product.quantity }} unit(s) sold</span></div>
              <strong style="font-size: 13px">{{ fmt.minorToTHB(product.revenueMinor) }}</strong>
            </div>
          </div>
        </section>
        <section class="admin-card">
          <div class="admin-card-head"><div><h2>Popular services</h2><p>Appointments in range</p></div></div>
          <div class="admin-card-body" style="padding-block: 6px">
            <div v-if="data.popularServices.length === 0" class="admin-empty">No appointments in this period yet.</div>
            <div v-for="(service, index) in data.popularServices" :key="service.serviceName" class="mini-list-item">
              <div class="mini-main"><strong>{{ index + 1 }}. {{ service.serviceName }}</strong><span>{{ service.bookings }} booking(s)</span></div>
              <strong style="font-size: 13px">{{ fmt.minorToTHB(service.revenueMinor) }}</strong>
            </div>
          </div>
        </section>
        <section class="admin-card">
          <div class="admin-card-head"><div><h2>Orders snapshot</h2><p>Live counts</p></div></div>
          <div class="admin-card-body stack-md">
            <div class="flex between items-center"><span class="muted" style="font-size: 13px">Pending payment</span><strong>{{ data.orders.pendingPayment }}</strong></div>
            <div class="flex between items-center"><span class="muted" style="font-size: 13px">Paid or processing</span><strong>{{ data.orders.toProcess }}</strong></div>
            <div class="flex between items-center"><span class="muted" style="font-size: 13px">Placed today</span><strong>{{ data.orders.today }}</strong></div>
            <div class="flex between items-center"><span class="muted" style="font-size: 13px">Placed in range</span><strong>{{ data.orders.range }}</strong></div>
            <hr class="divider" />
            <div class="flex between items-center"><span class="muted" style="font-size: 13px">Order revenue (range)</span><strong>{{ fmt.minorToTHB(data.revenue.orderRevenueMinor) }}</strong></div>
            <div class="flex between items-center"><span class="muted" style="font-size: 13px">Service revenue (range)</span><strong>{{ fmt.minorToTHB(data.revenue.serviceRevenueMinor) }}</strong></div>
            <div class="flex between items-center"><span class="muted" style="font-size: 13px">Refunds in range</span><strong>−{{ fmt.minorToTHB(data.revenue.refundsMinor) }}</strong></div>
          </div>
        </section>
      </div>
    </template>

    <AdminPaymentDrawer :open="paymentOpen" :payment-id="paymentId" @close="paymentOpen = false" @changed="onPaymentChanged" />
  </div>
</template>
