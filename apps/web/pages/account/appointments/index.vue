<script setup lang="ts">
import type { AppointmentSummary, Paginated } from '@serein/types';

definePageMeta({ layout: 'account', middleware: 'auth' });

const api = useApi();
const fmt = useFormat();

const tab = ref<'upcoming' | 'all'>('upcoming');
const status = ref('');
const page = ref(1);

const { data, pending, error, refresh } = await useAsyncData(
  'account:appointments',
  () =>
    api.get<Paginated<AppointmentSummary>>('/me/appointments', {
      page: page.value,
      limit: 10,
      upcoming: tab.value === 'upcoming' ? 'true' : undefined,
      status: tab.value === 'all' && status.value ? status.value : undefined,
    }),
  { watch: [tab, status, page] },
);

function setTab(next: 'upcoming' | 'all'): void {
  tab.value = next;
  page.value = 1;
  if (next === 'upcoming') status.value = '';
}

watch(status, () => {
  page.value = 1;
});

useHead({ title: 'Appointments' });
</script>

<template>
  <div>
    <div class="account-head">
      <div>
        <span class="eyebrow">Your visits</span>
        <h1>Appointments</h1>
        <p>Upcoming reservations, payment status and your treatment history.</p>
      </div>
      <NuxtLink to="/booking" class="btn btn-primary btn-sm"><UiIcon name="plus" :size="15" /> Book a treatment</NuxtLink>
    </div>

    <div class="flex between items-center gap-12 wrap-flex" style="margin-bottom: 16px">
      <div class="chip-row" role="tablist" aria-label="Appointment filter">
        <button type="button" role="tab" class="chip" :class="{ active: tab === 'upcoming' }" :aria-selected="tab === 'upcoming'" @click="setTab('upcoming')">Upcoming</button>
        <button type="button" role="tab" class="chip" :class="{ active: tab === 'all' }" :aria-selected="tab === 'all'" @click="setTab('all')">All appointments</button>
      </div>
      <div v-if="tab === 'all'" class="flex items-center gap-8">
        <label for="appt-status" class="sr-only">Filter by status</label>
        <select id="appt-status" v-model="status" class="select input-sm" style="width: auto; min-width: 170px">
          <option value="">Any status</option>
          <option value="PENDING_PAYMENT">Pending payment</option>
          <option value="CONFIRMED">Confirmed</option>
          <option value="COMPLETED">Completed</option>
          <option value="CANCELLED">Cancelled</option>
          <option value="NO_SHOW">No-show</option>
          <option value="EXPIRED">Expired</option>
        </select>
      </div>
    </div>

    <div v-if="pending && !data" class="loading-block panel"><span class="spinner" /> Loading appointments…</div>
    <div v-else-if="error" class="empty-state panel">
      <h3>We couldn't load your appointments.</h3>
      <p>{{ error.message }}</p>
      <button type="button" class="btn btn-primary btn-sm" @click="refresh()">Try again</button>
    </div>
    <template v-else-if="data">
      <div v-if="data.items.length === 0" class="empty-state panel">
        <UiIcon name="calendar" :size="28" />
        <h3>{{ tab === 'upcoming' ? 'Nothing coming up yet.' : 'No appointments found.' }}</h3>
        <p>{{ tab === 'upcoming' ? 'Book a treatment and your reservation will appear here.' : 'Try a different status filter, or book your first visit.' }}</p>
        <NuxtLink to="/booking" class="btn btn-primary btn-sm">Book a treatment</NuxtLink>
      </div>
      <div v-else class="list-card">
        <article v-for="appt in data.items" :key="appt.id" class="list-row">
          <img :src="appt.serviceImageUrl || '/images/services/facial.jpg'" :alt="appt.serviceName" width="72" height="72" style="width: 72px; height: 72px; object-fit: cover; border-radius: 8px; flex-shrink: 0" />
          <div class="list-row-main">
            <StatusBadge :status="appt.status" />
            <strong style="font-family: var(--serif); font-size: 24px; font-weight: 400; margin-top: 6px">{{ appt.serviceName }}</strong>
            <span>{{ fmt.formatWeekday(appt.startAt) }} {{ fmt.formatDate(appt.startAt) }} · {{ fmt.formatTime(appt.startAt) }}–{{ fmt.formatTime(appt.endAt) }} · {{ appt.staffName }}</span>
            <span class="mono">{{ appt.appointmentNumber }}</span>
          </div>
          <div class="text-right" style="min-width: 110px">
            <strong style="display: block; font-size: 14px">{{ fmt.money(appt.totalAmount) }}</strong>
            <span class="hint">{{ fmt.money(appt.paidAmount) }} paid</span>
          </div>
          <NuxtLink :to="`/account/appointments/${appt.id}`" class="btn btn-sm" :class="appt.status === 'PENDING_PAYMENT' ? 'btn-primary' : 'btn-outline'">
            {{ appt.status === 'PENDING_PAYMENT' ? 'Pay deposit' : 'View details' }}
          </NuxtLink>
        </article>
        <PaginationBar v-if="data.totalPages > 1" :page="data.page" :total-pages="data.totalPages" :total="data.total" :limit="data.limit" @update:page="(value) => (page = value)" />
      </div>
    </template>
  </div>
</template>
