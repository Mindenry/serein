<script setup lang="ts">
import type { AppointmentDetail, AppointmentSummary, PaymentSummary, StaffBreak, StaffSchedule, StaffTimeOff } from '@serein/types';

definePageMeta({ layout: 'staff', middleware: 'staff' });

interface StaffProfile {
  id: string;
  displayName: string;
  title: string;
  email: string;
  phone: string | null;
  color: string;
  schedules: StaffSchedule[];
  breaks: StaffBreak[];
  services: Array<{ id: string; name: string; durationMinutes: number }>;
  timeOff: StaffTimeOff[];
}
interface Overview {
  date: string;
  today: AppointmentSummary[];
  counts: { today: number; checkedIn: number; inService: number; completed: number; upcoming: number };
  next: AppointmentSummary | null;
}

const api = useApi();
const fmt = useFormat();
const toast = useToast();
const confirmDialog = useConfirm();

const today = bangkokDateString();
const selectedDate = ref(today);
const overview = ref<Overview | null>(null);
const overviewLoading = ref(true);
const overviewError = ref('');

const { data: profile, refresh: refreshProfile } = await useAsyncData('staff:profile', () => api.get<StaffProfile>('/staff/me'));
const { data: week, refresh: refreshWeek } = await useAsyncData('staff:week', () => api.get<{ items: AppointmentSummary[] }>('/staff/calendar', { from: today, to: addDaysToDateString(today, 7) }));

async function loadOverview(): Promise<void> {
  overviewLoading.value = true;
  overviewError.value = '';
  try {
    overview.value = await api.get<Overview>('/staff/overview', { date: selectedDate.value });
  } catch (err) {
    overview.value = null;
    overviewError.value = err instanceof Error ? err.message : 'Could not load your schedule.';
  } finally {
    overviewLoading.value = false;
  }
}

await loadOverview();

watch(selectedDate, () => {
  void loadOverview();
});

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const rota = computed(() => {
  if (!profile.value) return [];
  return [1, 2, 3, 4, 5, 6, 0].map((dayOfWeek) => ({
    dayOfWeek,
    schedule: profile.value!.schedules.find((item) => item.dayOfWeek === dayOfWeek) ?? null,
    breakItem: profile.value!.breaks.find((item) => item.dayOfWeek === dayOfWeek) ?? null,
  }));
});

const upcomingWeek = computed(() => {
  const now = Date.now();
  return (week.value?.items ?? []).filter((item) => ['PENDING_PAYMENT', 'PENDING_CONFIRMATION', 'CONFIRMED', 'CHECKED_IN', 'IN_SERVICE'].includes(item.status) && new Date(item.endAt).getTime() >= now).slice(0, 8);
});

function shiftDate(days: number): void {
  selectedDate.value = addDaysToDateString(selectedDate.value, days);
}

// Detail modal
const detailOpen = ref(false);
const detail = ref<AppointmentDetail | null>(null);
const detailLoading = ref(false);
const detailError = ref('');
const actionBusy = ref(false);
const actionError = ref('');

async function openDetail(id: string): Promise<void> {
  detailOpen.value = true;
  detailLoading.value = true;
  detailError.value = '';
  actionError.value = '';
  try {
    detail.value = await api.get<AppointmentDetail>(`/staff/appointments/${id}`);
  } catch (err) {
    detail.value = null;
    detailError.value = err instanceof Error ? err.message : 'Could not load this appointment.';
  } finally {
    detailLoading.value = false;
  }
}

function actionsFor(status: string): Array<{ status: string; label: string; danger?: boolean }> {
  if (status === 'CONFIRMED') return [{ status: 'CHECKED_IN', label: 'Check in guest' }, { status: 'NO_SHOW', label: 'No-show', danger: true }];
  if (status === 'CHECKED_IN') return [{ status: 'IN_SERVICE', label: 'Start service' }];
  if (status === 'IN_SERVICE') return [{ status: 'COMPLETED', label: 'Complete service' }];
  return [];
}

async function advance(appointment: AppointmentSummary | AppointmentDetail, next: string): Promise<void> {
  if (actionBusy.value) return;
  if (next === 'COMPLETED' || next === 'NO_SHOW') {
    const ok = await confirmDialog.confirm({
      title: next === 'COMPLETED' ? 'Complete this service?' : 'Mark guest as no-show?',
      message: next === 'COMPLETED'
        ? `${appointment.serviceName} for ${appointment.customerName ?? 'the guest'} (${appointment.appointmentNumber}) will be closed as completed. This cannot be undone.`
        : `${appointment.appointmentNumber} will be recorded as a no-show. This cannot be undone.`,
      confirmLabel: next === 'COMPLETED' ? 'Complete service' : 'Mark no-show',
      tone: next === 'NO_SHOW' ? 'danger' : 'primary',
    });
    if (!ok) return;
  }
  actionBusy.value = true;
  actionError.value = '';
  try {
    const updated = await api.patch<AppointmentDetail>(`/staff/appointments/${appointment.id}/status`, { status: next });
    toast.success('Appointment updated', `${appointment.appointmentNumber} is now ${fmt.statusLabel(next).toLowerCase()}.`);
    if (detailOpen.value && detail.value?.id === appointment.id) detail.value = updated;
    await Promise.all([loadOverview(), refreshWeek()]);
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : 'Could not update the appointment.';
    toast.error('Could not update the appointment', actionError.value);
  } finally {
    actionBusy.value = false;
  }
}

// Time off request
const timeOffOpen = ref(false);
const timeOffSaving = ref(false);
const timeOffError = ref('');
const timeOffForm = reactive({ type: 'LEAVE' as 'LEAVE' | 'TRAINING', startAt: '', endAt: '', reason: '' });

function openTimeOff(): void {
  Object.assign(timeOffForm, { type: 'LEAVE', startAt: '', endAt: '', reason: '' });
  timeOffError.value = '';
  timeOffOpen.value = true;
}

async function submitTimeOff(): Promise<void> {
  timeOffError.value = '';
  if (!timeOffForm.startAt || !timeOffForm.endAt) return void (timeOffError.value = 'Choose when you are unavailable.');
  const start = new Date(`${timeOffForm.startAt}:00+07:00`);
  const end = new Date(`${timeOffForm.endAt}:00+07:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) return void (timeOffError.value = 'The end must be after the start.');
  if (timeOffForm.reason.trim().length < 2) return void (timeOffError.value = 'Add a short reason for your manager.');
  timeOffSaving.value = true;
  try {
    await api.post('/staff/time-off', { type: timeOffForm.type, startAt: start.toISOString(), endAt: end.toISOString(), reason: timeOffForm.reason.trim() });
    timeOffOpen.value = false;
    toast.success('Request sent', 'Your manager will review it under Schedules.');
    await refreshProfile();
  } catch (err) {
    timeOffError.value = err instanceof Error ? err.message : 'Could not send the request.';
  } finally {
    timeOffSaving.value = false;
  }
}

function paymentLabel(payments: PaymentSummary[] | undefined): string {
  if (!payments || payments.length === 0) return 'No online payment';
  return payments.map((payment) => `${fmt.statusLabel(payment.status)} · ${fmt.minorToTHB(payment.amountMinor)}`).join(' / ');
}

useHead({ title: 'My day' });
</script>

<template>
  <div>
    <div class="flex between items-end gap-16 wrap-flex" style="margin-bottom: 20px">
      <div>
        <span class="eyebrow">Staff studio</span>
        <h1 class="serif" style="font-size: clamp(34px, 4vw, 48px); margin-top: 8px">Good day, {{ profile?.displayName.split(' ')[0] ?? 'there' }}.</h1>
        <p class="muted" style="font-size: 13.5px">{{ profile?.title }} · {{ fmt.formatWeekday(`${selectedDate}T12:00:00+07:00`) }} {{ fmt.formatDate(`${selectedDate}T12:00:00+07:00`) }}</p>
      </div>
      <div class="week-nav">
        <button type="button" class="btn btn-outline btn-sm" aria-label="Previous day" @click="shiftDate(-1)"><UiIcon name="chevron-left" :size="15" /></button>
        <input v-model="selectedDate" class="input input-sm" type="date" style="width: auto" aria-label="Choose day" />
        <button type="button" class="btn btn-outline btn-sm" aria-label="Next day" @click="shiftDate(1)"><UiIcon name="chevron-right" :size="15" /></button>
        <button type="button" class="btn btn-ghost btn-sm" :disabled="selectedDate === today" @click="selectedDate = today">Today</button>
      </div>
    </div>

    <div v-if="overviewError" class="empty-state panel" style="margin-bottom: 16px">
      <h3 style="font-size: 24px">We couldn't load your day.</h3>
      <p>{{ overviewError }}</p>
      <button type="button" class="btn btn-primary btn-sm" @click="loadOverview">Try again</button>
    </div>

    <template v-else>
      <div class="stat-grid" style="margin-bottom: 18px">
        <div class="stat-card accent">
          <span class="stat-label">Appointments on this day</span>
          <div class="stat-value">{{ overview?.counts.today ?? '—' }}</div>
          <div class="stat-hint">{{ selectedDate === today ? 'Today' : fmt.formatDate(`${selectedDate}T12:00:00+07:00`) }}</div>
        </div>
        <div class="stat-card">
          <span class="stat-label">Waiting / in service</span>
          <div class="stat-value">{{ (overview?.counts.checkedIn ?? 0) + (overview?.counts.inService ?? 0) }}</div>
          <div class="stat-hint">{{ overview?.counts.checkedIn ?? 0 }} checked in · {{ overview?.counts.inService ?? 0 }} in service</div>
        </div>
        <div class="stat-card">
          <span class="stat-label">Completed</span>
          <div class="stat-value">{{ overview?.counts.completed ?? 0 }}</div>
          <div class="stat-hint">On this day</div>
        </div>
        <div class="stat-card">
          <span class="stat-label">Still upcoming</span>
          <div class="stat-value">{{ overview?.counts.upcoming ?? 0 }}</div>
          <div class="stat-hint">Confirmed or pending later today</div>
        </div>
      </div>

      <div class="admin-grid-2" style="align-items: start">
        <section class="admin-card">
          <div class="admin-card-head">
            <div>
              <h2>{{ selectedDate === today ? "Today's schedule" : 'Schedule' }}</h2>
              <p>Check guests in, start and complete services. Payment confirmation is handled by reception.</p>
            </div>
            <button type="button" class="btn btn-outline btn-sm" :disabled="overviewLoading" @click="loadOverview(); refreshWeek()"><UiIcon name="refresh" :size="14" /> Refresh</button>
          </div>
          <div class="admin-card-body">
            <div v-if="overviewLoading && !overview" class="loading-block"><span class="spinner" /> Loading schedule…</div>
            <div v-else-if="!overview || overview.today.length === 0" class="admin-empty" style="padding: 26px 10px">
              <strong>No appointments on this day.</strong>
              Use the arrows to look at another day, or request leave for time you need off.
            </div>
            <div v-else>
              <article v-for="appt in overview.today" :key="appt.id" class="appointment-card">
                <div class="appointment-time">
                  <strong>{{ fmt.formatTime(appt.startAt) }}</strong>
                  <span>to {{ fmt.formatTime(appt.endAt) }}</span>
                </div>
                <div class="appointment-info">
                  <strong>{{ appt.serviceName }} <StatusBadge :status="appt.status" style="margin-left: 6px" /></strong>
                  <span>{{ appt.customerName }} · {{ appt.durationMinutes }} min · {{ appt.appointmentNumber }}</span>
                </div>
                <div class="appointment-actions">
                  <button v-for="action in actionsFor(appt.status)" :key="action.status" type="button" class="btn btn-sm" :class="action.danger ? 'btn-ghost' : 'btn-primary'" :style="action.danger ? { color: 'var(--danger)' } : undefined" :disabled="actionBusy" @click="advance(appt, action.status)">{{ action.label }}</button>
                  <button type="button" class="btn btn-outline btn-sm" @click="openDetail(appt.id)">Details</button>
                </div>
              </article>
            </div>
          </div>
        </section>

        <div class="stack-lg">
          <section v-if="profile" class="admin-card">
            <div class="admin-card-head">
              <div><h2>My week</h2><p>Your rota and breaks in Asia/Bangkok</p></div>
              <button v-if="profile.timeOff.length === 0 || true" type="button" class="btn btn-outline btn-sm" @click="openTimeOff"><UiIcon name="plus" :size="14" /> Request leave</button>
            </div>
            <div class="admin-card-body" style="padding-block: 8px">
              <div v-for="row in rota" :key="row.dayOfWeek" class="mini-list-item">
                <div class="mini-main">
                  <strong>{{ DAY_NAMES[row.dayOfWeek] }}</strong>
                  <span v-if="row.schedule">{{ row.schedule.startTime.slice(0, 5) }} – {{ row.schedule.endTime.slice(0, 5) }}<template v-if="row.breakItem"> · break {{ row.breakItem.startTime.slice(0, 5) }}–{{ row.breakItem.endTime.slice(0, 5) }}</template></span>
                  <span v-else>Day off</span>
                </div>
                <span v-if="row.schedule" class="badge success">Working</span>
                <span v-else class="badge neutral">Off</span>
              </div>
            </div>
          </section>

          <section class="admin-card">
            <div class="admin-card-head"><div><h2>Coming up</h2><p>Next seven days</p></div></div>
            <div class="admin-card-body" style="padding-block: 6px">
              <div v-if="upcomingWeek.length === 0" class="admin-empty" style="padding: 20px 6px">Nothing else booked in the next seven days.</div>
              <div v-for="appt in upcomingWeek" :key="appt.id" class="mini-list-item">
                <div class="mini-main">
                  <strong>{{ fmt.formatDateShort(appt.startAt) }} · {{ fmt.formatTime(appt.startAt) }} · {{ appt.serviceName }}</strong>
                  <span>{{ appt.customerName }} · {{ fmt.statusLabel(appt.status) }}</span>
                </div>
                <button type="button" class="btn btn-outline btn-xs" @click="openDetail(appt.id)">Open</button>
              </div>
            </div>
          </section>

          <section v-if="profile" class="admin-card">
            <div class="admin-card-head"><div><h2>My time off</h2><p>Requests and approved blocks</p></div></div>
            <div class="admin-card-body" style="padding-block: 6px">
              <div v-if="profile.timeOff.length === 0" class="admin-empty" style="padding: 20px 6px">No leave or blocked time recorded.</div>
              <div v-for="item in profile.timeOff.slice(0, 6)" :key="item.id" class="mini-list-item">
                <div class="mini-main">
                  <strong>{{ fmt.statusLabel(item.type) }} · {{ fmt.formatDateShort(item.startAt) }} → {{ fmt.formatDateShort(item.endAt) }}</strong>
                  <span>{{ item.reason }}<template v-if="item.reviewNote"> · {{ item.reviewNote }}</template></span>
                </div>
                <StatusBadge :status="item.status" />
              </div>
            </div>
          </section>
        </div>
      </div>
    </template>

    <ModalShell :open="detailOpen" :title="detail ? detail.serviceName : 'Appointment'" :subtitle="detail ? `${detail.appointmentNumber} · ${fmt.statusLabel(detail.status)}` : undefined" size="wide" @close="detailOpen = false">
      <div v-if="detailLoading && !detail" class="loading-block"><span class="spinner" /> Loading appointment…</div>
      <div v-else-if="detailError" class="empty-state compact"><h3 style="font-size: 22px">Could not load this appointment.</h3><p>{{ detailError }}</p></div>
      <template v-else-if="detail">
        <p v-if="actionError" class="form-error" role="alert" style="margin-bottom: 12px">{{ actionError }}</p>
        <dl class="detail-list">
          <div><dt>Guest</dt><dd>{{ detail.customerName }}<br /><span class="muted">{{ detail.customerPhone || 'No phone on file' }}</span></dd></div>
          <div><dt>When</dt><dd>{{ fmt.formatDate(detail.startAt) }} · {{ fmt.formatTime(detail.startAt) }}–{{ fmt.formatTime(detail.endAt) }}</dd></div>
          <div><dt>Duration</dt><dd>{{ detail.durationMinutes }} minutes</dd></div>
          <div><dt>Payment status</dt><dd>{{ paymentLabel(detail.payments) }}</dd></div>
          <div><dt>Treatment value</dt><dd>{{ fmt.money(detail.totalAmount) }} (paid online {{ fmt.money(detail.paidAmount) }})</dd></div>
          <div><dt>Coupon</dt><dd>{{ detail.couponCode || 'None' }}</dd></div>
          <div v-if="detail.customerNotes" style="grid-column: 1 / -1"><dt>Guest notes</dt><dd>{{ detail.customerNotes }}</dd></div>
        </dl>
        <div v-if="actionsFor(detail.status).length" class="flex gap-8 wrap-flex" style="margin-top: 18px">
          <button v-for="action in actionsFor(detail.status)" :key="action.status" type="button" class="btn btn-sm" :class="action.danger ? 'btn-outline' : 'btn-primary'" :style="action.danger ? { color: 'var(--danger)', borderColor: 'var(--danger)' } : undefined" :disabled="actionBusy" @click="advance(detail, action.status)">{{ action.label }}</button>
        </div>
        <p v-else-if="detail.status === 'PENDING_PAYMENT'" class="notice" style="margin-top: 16px; font-size: 12.5px"><UiIcon name="info" :size="16" style="flex-shrink: 0; margin-top: 1px" /><span>This appointment is waiting for the guest's deposit to be approved by reception. It will appear as confirmed once payment is approved.</span></p>

        <h4 style="font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); margin: 20px 0 8px">History</h4>
        <ol class="timeline">
          <li v-for="entry in detail.history" :key="entry.id"><strong>{{ fmt.statusLabel(entry.toStatus) }}</strong><span>{{ fmt.formatDateTime(entry.createdAt) }}</span><p v-if="entry.note">{{ entry.note }}</p></li>
        </ol>
      </template>
    </ModalShell>

    <ModalShell :open="timeOffOpen" title="Request leave or blocked time" subtitle="Your manager reviews requests under Schedules. Approved time blocks new bookings." @close="timeOffOpen = false">
      <form class="form-stack" novalidate @submit.prevent="submitTimeOff">
        <p v-if="timeOffError" class="form-error" role="alert">{{ timeOffError }}</p>
        <div class="form-grid">
          <div class="field">
            <label class="label" for="staff-to-type">Type</label>
            <select id="staff-to-type" v-model="timeOffForm.type" class="select">
              <option value="LEAVE">Leave</option>
              <option value="TRAINING">Training</option>
            </select>
          </div>
          <div class="field">
            <label class="label" for="staff-to-reason">Reason</label>
            <input id="staff-to-reason" v-model="timeOffForm.reason" class="input" type="text" maxlength="500" placeholder="e.g. Family trip, professional course" />
          </div>
          <div class="field">
            <label class="label" for="staff-to-start">Starts (Bangkok time)</label>
            <input id="staff-to-start" v-model="timeOffForm.startAt" class="input" type="datetime-local" />
          </div>
          <div class="field">
            <label class="label" for="staff-to-end">Ends (Bangkok time)</label>
            <input id="staff-to-end" v-model="timeOffForm.endAt" class="input" type="datetime-local" />
          </div>
        </div>
        <p class="hint">Existing appointments in the requested period are not moved automatically — your manager will coordinate any changes with guests.</p>
      </form>
      <template #footer>
        <button type="button" class="btn btn-sm btn-ghost" @click="timeOffOpen = false">Cancel</button>
        <button type="button" class="btn btn-sm btn-primary" :disabled="timeOffSaving" @click="submitTimeOff">{{ timeOffSaving ? 'Sending…' : 'Send request' }}</button>
      </template>
    </ModalShell>
  </div>
</template>
