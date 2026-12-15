<script setup lang="ts">
import type { AppointmentDetail, AppointmentSummary, AvailabilityResponse, AvailabilitySlot, Paginated, StaffSummary } from '@serein/types';

definePageMeta({ layout: 'admin', middleware: 'admin' });

const api = useApi();
const fmt = useFormat();
const toast = useToast();
const confirmDialog = useConfirm();
const route = useRoute();
const auth = useAuth();

const staff = await api.get<StaffSummary[]>('/admin/staff').catch(() => [] as StaffSummary[]);

const searchInput = ref('');
const appliedSearch = ref('');
const status = ref('');
const date = ref('');
const staffId = ref('');
const page = ref(1);
const sortAsc = ref(true);

const query = computed(() => ({
  page: page.value,
  limit: 15,
  search: appliedSearch.value || undefined,
  status: status.value || undefined,
  date: date.value || undefined,
  staffId: staffId.value || undefined,
}));

const { data, pending, error, refresh } = await useAsyncData(
  'admin:appointments',
  () => api.get<Paginated<AppointmentSummary>>('/admin/appointments', query.value),
  { watch: [query] },
);

watch([status, date, staffId], () => {
  page.value = 1;
});

const rows = computed(() => {
  const items = [...(data.value?.items ?? [])];
  items.sort((a, b) => (sortAsc.value ? 1 : -1) * a.startAt.localeCompare(b.startAt));
  return items;
});

function submitSearch(): void {
  appliedSearch.value = searchInput.value.trim();
  page.value = 1;
}

function clearFilters(): void {
  searchInput.value = '';
  appliedSearch.value = '';
  status.value = '';
  date.value = '';
  staffId.value = '';
  page.value = 1;
}

// Detail drawer state
const detailOpen = ref(false);
const detailId = ref<string | null>(null);
const detail = ref<AppointmentDetail | null>(null);
const detailLoading = ref(false);
const detailError = ref('');
const actionBusy = ref(false);
const actionError = ref('');
const panels = ref<'none' | 'cancel' | 'reschedule'>('none');
const cancelReason = ref('');

const rescheduleDate = ref('');
const rescheduleSlots = ref<AvailabilitySlot[]>([]);
const rescheduleLoading = ref(false);
const rescheduleSelected = ref<AvailabilitySlot | null>(null);
const rescheduleError = ref('');

const paymentOpen = ref(false);
const paymentId = ref<string | null>(null);

const advanceButtons = computed(() => {
  const current = detail.value;
  if (!current) return [] as Array<{ status: string; label: string; tone: string }>;
  const labels: Record<string, { label: string; tone: string }> = {
    CONFIRMED: { label: 'Confirm', tone: 'btn-primary' },
    CHECKED_IN: { label: 'Check in guest', tone: 'btn-primary' },
    IN_SERVICE: { label: 'Start service', tone: 'btn-primary' },
    COMPLETED: { label: 'Complete service', tone: 'btn-primary' },
    NO_SHOW: { label: 'Mark no-show', tone: 'btn-outline' },
  };
  return current.allowedTransitions
    .filter((next) => !['CANCELLED', 'EXPIRED'].includes(next))
    .filter((next) => !(current.status === 'PENDING_PAYMENT' && next === 'CONFIRMED'))
    .map((next) => ({ status: next, ...(labels[next] ?? { label: fmt.statusLabel(next), tone: 'btn-outline' }) }));
});

async function loadDetail(id: string): Promise<void> {
  detailLoading.value = true;
  detailError.value = '';
  actionError.value = '';
  try {
    detail.value = await api.get<AppointmentDetail>(`/admin/appointments/${id}`);
  } catch (err) {
    detail.value = null;
    detailError.value = err instanceof Error ? err.message : 'Could not load the appointment.';
  } finally {
    detailLoading.value = false;
  }
}

async function openDetail(id: string): Promise<void> {
  detailId.value = id;
  detailOpen.value = true;
  panels.value = 'none';
  cancelReason.value = '';
  rescheduleSlots.value = [];
  rescheduleSelected.value = null;
  await loadDetail(id);
}

function closeDetail(): void {
  detailOpen.value = false;
}

async function refreshAll(): Promise<void> {
  if (detailId.value) await loadDetail(detailId.value);
  await refresh();
}

async function advance(next: string, label: string): Promise<void> {
  if (!detail.value || actionBusy.value) return;
  if (['COMPLETED', 'NO_SHOW'].includes(next)) {
    const ok = await confirmDialog.confirm({
      title: next === 'COMPLETED' ? 'Complete this service?' : 'Mark as no-show?',
      message: next === 'COMPLETED'
        ? `This closes ${detail.value.appointmentNumber} as completed. Any remaining balance is treated as settled at the studio and is not recorded as an online payment.`
        : `${detail.value.appointmentNumber} will be recorded as a no-show. This cannot be undone.`,
      confirmLabel: label,
      tone: next === 'NO_SHOW' ? 'danger' : 'primary',
    });
    if (!ok) return;
  }
  actionBusy.value = true;
  actionError.value = '';
  try {
    detail.value = await api.patch<AppointmentDetail>(`/admin/appointments/${detail.value.id}/status`, { status: next });
    toast.success('Appointment updated', `${detail.value.appointmentNumber} is now ${fmt.statusLabel(next).toLowerCase()}.`);
    await refresh();
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : 'Could not update the appointment.';
  } finally {
    actionBusy.value = false;
  }
}

async function submitCancel(): Promise<void> {
  if (!detail.value || actionBusy.value) return;
  const ok = await confirmDialog.confirm({
    title: 'Cancel this appointment?',
    message: `The slot for ${detail.value.appointmentNumber} will be released. Any unpaid payment is closed; an approved deposit stays recorded until you refund it from Payments.`,
    confirmLabel: 'Cancel appointment',
    tone: 'danger',
  });
  if (!ok) return;
  actionBusy.value = true;
  actionError.value = '';
  try {
    detail.value = await api.post<AppointmentDetail>(`/admin/appointments/${detail.value.id}/cancel`, { reason: cancelReason.value.trim() || undefined });
    panels.value = 'none';
    toast.success('Appointment cancelled');
    await refresh();
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : 'Could not cancel the appointment.';
  } finally {
    actionBusy.value = false;
  }
}

function toggleReschedule(): void {
  if (panels.value === 'reschedule') {
    panels.value = 'none';
    return;
  }
  void openReschedule();
}

async function openReschedule(): Promise<void> {
  if (!detail.value) return;
  panels.value = 'reschedule';
  rescheduleError.value = '';
  rescheduleSelected.value = null;
  rescheduleSlots.value = [];
  rescheduleDate.value = bangkokDateString(new Date(new Date(detail.value.startAt).getTime() + 86_400_000)) || bangkokDateString();
  await loadRescheduleSlots();
}

async function loadRescheduleSlots(): Promise<void> {
  if (!detail.value || !rescheduleDate.value) return;
  rescheduleLoading.value = true;
  rescheduleError.value = '';
  rescheduleSelected.value = null;
  try {
    const result = await api.get<AvailabilityResponse>('/booking/availability', { serviceId: detail.value.serviceId, date: rescheduleDate.value });
    rescheduleSlots.value = result.slots;
  } catch (err) {
    rescheduleSlots.value = [];
    rescheduleError.value = err instanceof Error ? err.message : 'Could not check availability.';
  } finally {
    rescheduleLoading.value = false;
  }
}

async function submitReschedule(): Promise<void> {
  if (!detail.value || !rescheduleSelected.value || actionBusy.value) return;
  actionBusy.value = true;
  rescheduleError.value = '';
  try {
    const slot = rescheduleSelected.value;
    detail.value = await api.post<AppointmentDetail>(`/admin/appointments/${detail.value.id}/reschedule`, { staffId: slot.staffId, startAt: slot.startAt });
    panels.value = 'none';
    toast.success('Appointment rescheduled', `${fmt.formatDate(slot.startAt)} at ${slot.localStart} with ${slot.staffName}.`);
    await refresh();
  } catch (err) {
    rescheduleError.value = err instanceof Error ? err.message : 'Could not reschedule. Please choose another slot.';
    if (err instanceof ApiRequestError && err.code === 'SLOT_UNAVAILABLE') await loadRescheduleSlots();
  } finally {
    actionBusy.value = false;
  }
}

function openPayment(id: string): void {
  paymentId.value = id;
  paymentOpen.value = true;
}

async function onPaymentChanged(): Promise<void> {
  await refreshAll();
}

onMounted(() => {
  const open = route.query.open;
  if (typeof open === 'string' && open) void openDetail(open);
});

useHead({ title: 'Appointments' });
</script>

<template>
  <div>
    <div class="admin-page-head">
      <div>
        <h1>Appointments</h1>
        <p>Review bookings, approve deposits from the Payments module, check guests in, manage the service lifecycle and reschedule or cancel.</p>
      </div>
      <div class="admin-page-actions">
        <NuxtLink to="/admin/calendar" class="btn btn-outline btn-sm"><UiIcon name="calendar" :size="15" /> Week calendar</NuxtLink>
        <button type="button" class="btn btn-outline btn-sm" :disabled="pending" @click="refresh()"><UiIcon name="refresh" :size="15" /> Refresh</button>
      </div>
    </div>

    <div class="admin-card">
      <form class="admin-filters" @submit.prevent="submitSearch">
        <div class="search-input">
          <UiIcon name="search" :size="16" />
          <input v-model="searchInput" class="input" type="search" placeholder="Number, guest, email or treatment…" aria-label="Search appointments" />
        </div>
        <select v-model="status" class="select" aria-label="Filter by status">
          <option value="">Any status</option>
          <option value="PENDING_PAYMENT">Pending payment</option>
          <option value="PENDING_CONFIRMATION">Pending confirmation</option>
          <option value="CONFIRMED">Confirmed</option>
          <option value="CHECKED_IN">Checked in</option>
          <option value="IN_SERVICE">In service</option>
          <option value="COMPLETED">Completed</option>
          <option value="CANCELLED">Cancelled</option>
          <option value="NO_SHOW">No-show</option>
          <option value="EXPIRED">Expired</option>
        </select>
        <input v-model="date" class="input" type="date" aria-label="Filter by date" />
        <select v-model="staffId" class="select" aria-label="Filter by practitioner">
          <option value="">All practitioners</option>
          <option v-for="member in staff" :key="member.id" :value="member.id">{{ member.displayName }}</option>
        </select>
        <button type="submit" class="btn btn-primary btn-sm">Search</button>
        <button type="button" class="btn btn-ghost btn-sm" @click="clearFilters">Clear</button>
      </form>

      <div v-if="pending && !data" class="loading-block"><span class="spinner" /> Loading appointments…</div>
      <div v-else-if="error" class="admin-empty">
        <strong>Appointments could not be loaded.</strong>
        <p style="margin: 6px 0 12px">{{ error.message }}</p>
        <button type="button" class="btn btn-primary btn-sm" @click="refresh()">Try again</button>
      </div>
      <template v-else-if="data">
        <div v-if="data.items.length === 0" class="admin-empty">
          <strong>No appointments match these filters.</strong>
          Try clearing the date or status, or search by guest name.
        </div>
        <div v-else class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th class="sortable" scope="col" @click="sortAsc = !sortAsc">When <span class="sort-ind">{{ sortAsc ? '▲' : '▼' }}</span></th>
                <th scope="col">Guest</th>
                <th scope="col">Treatment</th>
                <th scope="col">Practitioner</th>
                <th scope="col">Status</th>
                <th class="num" scope="col">Value</th>
                <th class="num" scope="col">Paid</th>
                <th class="actions" scope="col">Action</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="appt in rows" :key="appt.id">
                <td class="nowrap"><span class="cell-main">{{ fmt.formatDateShort(appt.startAt) }}</span><span class="cell-sub">{{ fmt.formatTime(appt.startAt) }}–{{ fmt.formatTime(appt.endAt) }}</span></td>
                <td><span class="cell-main">{{ appt.customerName }}</span><span class="cell-sub">{{ appt.appointmentNumber }}</span></td>
                <td><span class="cell-main">{{ appt.serviceName }}</span><span class="cell-sub">{{ appt.durationMinutes }} min</span></td>
                <td><span class="flex items-center gap-8"><span class="color-dot" :style="{ background: appt.staffColor }" />{{ appt.staffName }}</span></td>
                <td><StatusBadge :status="appt.status" /></td>
                <td class="num">{{ fmt.money(appt.totalAmount) }}</td>
                <td class="num">{{ fmt.money(appt.paidAmount) }}</td>
                <td class="actions"><button type="button" class="btn btn-outline btn-xs" @click="openDetail(appt.id)">Open</button></td>
              </tr>
            </tbody>
          </table>
        </div>
        <PaginationBar v-if="data.totalPages > 1" :page="data.page" :total-pages="data.totalPages" :total="data.total" :limit="data.limit" @update:page="(value) => (page = value)" />
      </template>
    </div>

    <ModalShell :open="detailOpen" :title="detail ? detail.serviceName : 'Appointment'" :subtitle="detail ? `${detail.appointmentNumber} · ${fmt.statusLabel(detail.status)}` : undefined" size="xl" @close="closeDetail">
      <div v-if="detailLoading && !detail" class="loading-block"><span class="spinner" /> Loading appointment…</div>
      <div v-else-if="detailError" class="empty-state compact">
        <h3 style="font-size: 22px">Could not load this appointment.</h3>
        <p>{{ detailError }}</p>
        <button v-if="detailId" type="button" class="btn btn-primary btn-sm" @click="loadDetail(detailId)">Try again</button>
      </div>
      <template v-else-if="detail">
        <div class="drawer-summary">
          <div><span>Treatment value</span><strong>{{ fmt.money(detail.totalAmount) }}</strong></div>
          <div><span>Paid online</span><strong>{{ fmt.money(detail.paidAmount) }}</strong></div>
          <div><span>Due at studio</span><strong>{{ fmt.minorToTHB(Math.max(0, Math.round(Number(detail.totalAmount) * 100) - Math.round(Number(detail.paidAmount) * 100))) }}</strong></div>
        </div>

        <p v-if="actionError" class="form-error" role="alert" style="margin-bottom: 14px">{{ actionError }}</p>

        <div class="admin-grid-2 even">
          <div>
            <dl class="detail-list">
              <div><dt>Guest</dt><dd>{{ detail.customerName }}<br /><span class="muted">{{ detail.customerEmail }}</span><br /><span class="muted">{{ detail.customerPhone || 'No phone on file' }}</span></dd></div>
              <div><dt>When (Bangkok)</dt><dd>{{ fmt.formatWeekday(detail.startAt) }} {{ fmt.formatDate(detail.startAt) }}<br />{{ fmt.formatTime(detail.startAt) }} – {{ fmt.formatTime(detail.endAt) }} · {{ detail.durationMinutes }} min</dd></div>
              <div><dt>Practitioner</dt><dd><span class="flex items-center gap-8"><span class="color-dot" :style="{ background: detail.staffColor }" />{{ detail.staffName }}</span></dd></div>
              <div><dt>Coupon</dt><dd>{{ detail.couponCode ? `${detail.couponCode} (−${fmt.money(detail.discountAmount)})` : 'None' }}</dd></div>
              <div><dt>Payment due</dt><dd>{{ detail.paymentDueAt ? fmt.formatDateTime(detail.paymentDueAt) : '—' }}</dd></div>
              <div><dt>Checked in / started / completed</dt><dd>{{ fmt.formatTime(detail.checkedInAt) }} / {{ fmt.formatTime(detail.startedAt) }} / {{ fmt.formatTime(detail.completedAt) }}</dd></div>
              <div v-if="detail.customerNotes"><dt>Guest notes</dt><dd>{{ detail.customerNotes }}</dd></div>
              <div v-if="detail.cancelReason"><dt>Cancellation reason</dt><dd>{{ detail.cancelReason }}</dd></div>
            </dl>

            <div class="flex gap-8 wrap-flex" style="margin-top: 18px">
              <button v-for="button in advanceButtons" :key="button.status" type="button" class="btn btn-sm" :class="button.tone" :disabled="actionBusy" @click="advance(button.status, button.label)">
                {{ button.label }}
              </button>
              <button v-if="detail.canReschedule" type="button" class="btn btn-outline btn-sm" :disabled="actionBusy" @click="toggleReschedule"><UiIcon name="calendar" :size="15" /> Reschedule</button>
              <button v-if="detail.canCancel" type="button" class="btn btn-ghost btn-sm" style="color: var(--danger)" :disabled="actionBusy" @click="panels = panels === 'cancel' ? 'none' : 'cancel'">Cancel appointment</button>
            </div>
            <p v-if="detail.status === 'PENDING_PAYMENT'" class="notice" style="margin-top: 12px; font-size: 12.5px">
              <UiIcon name="info" :size="16" style="flex-shrink: 0; margin-top: 1px" />
              <span>Pending-payment appointments become confirmed only when the submitted deposit is approved in the payment review panel.</span>
            </p>

            <div v-if="panels === 'cancel'" class="subpanel" style="margin-top: 14px">
              <h3>Cancel appointment</h3>
              <div class="field">
                <label class="label" for="admin-cancel-reason">Reason <span class="muted">(optional, visible to the guest)</span></label>
                <textarea id="admin-cancel-reason" v-model="cancelReason" class="textarea" rows="2" maxlength="500" placeholder="e.g. Guest requested by phone, practitioner sick leave" />
              </div>
              <div class="flex gap-8" style="margin-top: 10px">
                <button type="button" class="btn btn-danger btn-sm" :disabled="actionBusy" @click="submitCancel">{{ actionBusy ? 'Cancelling…' : 'Confirm cancellation' }}</button>
                <button type="button" class="btn btn-ghost btn-sm" @click="panels = 'none'">Keep appointment</button>
              </div>
            </div>

            <div v-if="panels === 'reschedule'" class="subpanel" style="margin-top: 14px">
              <h3>Reschedule appointment</h3>
              <p v-if="rescheduleError" class="form-error" role="alert" style="margin-bottom: 10px">{{ rescheduleError }}</p>
              <div class="flex gap-10 items-end wrap-flex gap-12">
                <div class="field" style="max-width: 200px">
                  <label class="label" for="admin-resched-date">New date</label>
                  <input id="admin-resched-date" v-model="rescheduleDate" class="input input-sm" type="date" :min="bangkokDateString()" @change="loadRescheduleSlots" />
                </div>
                <span class="hint">Times in Bangkok · {{ detail.durationMinutes }} min</span>
              </div>
              <div v-if="rescheduleLoading" class="loading-block" style="padding: 16px"><span class="spinner" /> Checking availability…</div>
              <div v-else-if="rescheduleSlots.length === 0" class="hint" style="margin-top: 10px">No available times on this date. Try another day.</div>
              <div v-else class="slot-list" style="margin-top: 10px; max-height: 180px; overflow-y: auto">
                <button
                  v-for="slot in rescheduleSlots"
                  :key="`${slot.staffId}-${slot.startAt}`"
                  type="button"
                  class="slot-btn"
                  :class="{ active: rescheduleSelected?.startAt === slot.startAt && rescheduleSelected?.staffId === slot.staffId }"
                  @click="rescheduleSelected = slot"
                >
                  {{ slot.localStart }} <span style="font-size: 11px; opacity: 0.72">· {{ slot.staffName.split(' ')[0] }}</span>
                </button>
              </div>
              <div class="flex gap-8" style="margin-top: 12px">
                <button type="button" class="btn btn-primary btn-sm" :disabled="!rescheduleSelected || actionBusy" @click="submitReschedule">{{ actionBusy ? 'Moving…' : 'Move appointment' }}</button>
                <button type="button" class="btn btn-ghost btn-sm" @click="panels = 'none'">Back</button>
              </div>
            </div>
          </div>

          <div>
            <h4 style="font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); margin-bottom: 8px">Payments</h4>
            <div v-if="detail.payments.length === 0" class="hint">No payment record for this appointment.</div>
            <div v-else class="mini-list">
              <div v-for="payment in detail.payments" :key="payment.id" class="mini-list-item">
                <div class="mini-main">
                  <strong>{{ fmt.minorToTHB(payment.amountMinor) }} · {{ fmt.statusLabel(payment.purpose) }}</strong>
                  <span>{{ payment.paymentNumber }} · {{ fmt.statusLabel(payment.method) }} · <StatusBadge :status="payment.status" /></span>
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
