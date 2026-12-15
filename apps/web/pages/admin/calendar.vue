<script setup lang="ts">
import type { AppointmentSummary, StaffSummary } from '@serein/types';

definePageMeta({ layout: 'admin', middleware: 'admin' });

const api = useApi();
const fmt = useFormat();
const route = useRoute();

const today = bangkokDateString();
const todayDow = dayOfWeekForDateString(today);
const initialMonday = addDaysToDateString(today, -((todayDow + 6) % 7));
const weekStart = ref(initialMonday);
const staffFilter = ref(typeof route.query.staffId === 'string' ? route.query.staffId : '');

const staff = await api.get<StaffSummary[]>('/admin/staff').catch(() => [] as StaffSummary[]);

const days = computed(() => Array.from({ length: 7 }, (_, index) => addDaysToDateString(weekStart.value, index)));
const weekEnd = computed(() => days.value[6]);
const weekLabel = computed(() => {
  const from = new Date(`${weekStart.value}T12:00:00+07:00`);
  const to = new Date(`${weekEnd.value}T12:00:00+07:00`);
  const fromLabel = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short' }).format(from);
  const toLabel = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: 'numeric' }).format(to);
  return `${fromLabel} – ${toLabel}`;
});

const { data, pending, error, refresh } = await useAsyncData(
  'admin:calendar',
  () => api.get<{ items: AppointmentSummary[]; from: string; to: string; total: number }>('/admin/calendar', { from: weekStart.value, to: weekEnd.value, staffId: staffFilter.value || undefined }),
  { watch: [weekStart, staffFilter] },
);

const byDay = computed(() => {
  const map = new Map<string, AppointmentSummary[]>();
  for (const day of days.value) map.set(day, []);
  for (const appt of data.value?.items ?? []) {
    const key = bangkokDateString(new Date(appt.startAt));
    map.get(key)?.push(appt);
  }
  for (const list of map.values()) list.sort((a, b) => a.startAt.localeCompare(b.startAt));
  return map;
});

function shiftWeek(amount: number): void {
  weekStart.value = addDaysToDateString(weekStart.value, amount * 7);
}

function goToday(): void {
  weekStart.value = initialMonday;
}

function eventClass(status: string): string {
  return status.toLowerCase();
}

useHead({ title: 'Calendar' });
</script>

<template>
  <div>
    <div class="admin-page-head">
      <div>
        <h1>Calendar</h1>
        <p>Week-at-a-glance across every practitioner. Select an appointment to open it in the appointments workspace.</p>
      </div>
      <div class="admin-page-actions">
        <div class="week-nav">
          <button type="button" class="btn btn-outline btn-sm" aria-label="Previous week" @click="shiftWeek(-1)"><UiIcon name="chevron-left" :size="15" /></button>
          <strong>{{ weekLabel }}</strong>
          <button type="button" class="btn btn-outline btn-sm" aria-label="Next week" @click="shiftWeek(1)"><UiIcon name="chevron-right" :size="15" /></button>
          <button type="button" class="btn btn-ghost btn-sm" @click="goToday">This week</button>
        </div>
        <label for="calendar-staff" class="sr-only">Filter by practitioner</label>
        <select id="calendar-staff" v-model="staffFilter" class="select input-sm" style="width: auto; min-width: 170px">
          <option value="">All practitioners</option>
          <option v-for="member in staff" :key="member.id" :value="member.id">{{ member.displayName }}</option>
        </select>
      </div>
    </div>

    <div v-if="error" class="admin-card admin-empty">
      <strong>Calendar could not be loaded.</strong>
      <p style="margin: 6px 0 12px">{{ error.message }}</p>
      <button type="button" class="btn btn-primary btn-sm" @click="refresh()">Try again</button>
    </div>
    <div v-else class="admin-card" style="padding: 14px">
      <div v-if="pending && !data" class="loading-block"><span class="spinner" /> Loading the week…</div>
      <div v-else class="calendar-week" :style="{ opacity: pending ? 0.6 : 1 }">
        <div v-for="day in days" :key="day" class="calendar-day" :class="{ today: day === today }">
          <div class="calendar-day-head">
            <small>{{ fmt.formatWeekday(`${day}T12:00:00+07:00`) }}<template v-if="day === today"> · Today</template></small>
            <strong>{{ day.slice(8, 10) }} <span style="font-family: var(--sans); font-size: 11px; color: var(--muted)">{{ fmt.formatDateShort(`${day}T12:00:00+07:00`).split(' ')[1] }}</span></strong>
          </div>
          <div class="calendar-day-list">
            <div v-if="(byDay.get(day) ?? []).length === 0" class="hint" style="padding: 8px 4px; font-size: 11.5px">No appointments</div>
            <button
              v-for="appt in byDay.get(day) ?? []"
              :key="appt.id"
              type="button"
              class="calendar-event"
              :class="eventClass(appt.status)"
              :style="{ borderLeftColor: appt.status === 'CANCELLED' || appt.status === 'NO_SHOW' || appt.status === 'EXPIRED' ? undefined : appt.staffColor }"
              :title="`${appt.serviceName} · ${appt.customerName} · ${fmt.statusLabel(appt.status)}`"
              @click="navigateTo({ path: '/admin/appointments', query: { open: appt.id } })"
            >
              <span>{{ fmt.formatTime(appt.startAt) }}–{{ fmt.formatTime(appt.endAt) }}</span>
              <strong>{{ appt.serviceName }}</strong>
              <span>{{ appt.customerName }} · {{ appt.staffName.split(' ')[0] }} · {{ fmt.statusLabel(appt.status) }}</span>
            </button>
          </div>
        </div>
      </div>
      <p v-if="data" class="hint" style="margin-top: 12px">{{ data.items.length }} appointment{{ data.items.length === 1 ? '' : 's' }} this week{{ staffFilter ? ' for the selected practitioner' : '' }}. Cancelled, completed, no-show and expired appointments remain visible for context.</p>
    </div>
  </div>
</template>
