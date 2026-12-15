<script setup lang="ts">
import type { StaffBreak, StaffSchedule, StaffSummary, StaffTimeOff } from '@serein/types';

definePageMeta({ layout: 'admin', middleware: 'admin' });

interface StaffDetail {
  id: string;
  displayName: string;
  title: string;
  color: string;
  isBookable: boolean;
  isActive: boolean;
  schedules: StaffSchedule[];
  breaks: StaffBreak[];
}

const api = useApi();
const fmt = useFormat();
const toast = useToast();
const confirmDialog = useConfirm();
const auth = useAuth();
const route = useRoute();

const staff = await api.get<StaffSummary[]>('/admin/staff');
const selectedId = ref(typeof route.query.staffId === 'string' ? route.query.staffId : staff[0]?.id ?? '');
const tab = ref<'rota' | 'timeoff'>('rota');
const detail = ref<StaffDetail | null>(null);
const detailLoading = ref(false);
const detailError = ref('');

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const ORDERED_DAYS = [1, 2, 3, 4, 5, 6, 0];

interface DayRow {
  dayOfWeek: number;
  working: boolean;
  startTime: string;
  endTime: string;
  breakEnabled: boolean;
  breakStart: string;
  breakEnd: string;
}
const rows = ref<DayRow[]>([]);
const savingRota = ref(false);
const rotaError = ref('');

const selectedStaff = computed(() => staff.find((member) => member.id === selectedId.value) ?? null);

function buildRows(source: StaffDetail): DayRow[] {
  return ORDERED_DAYS.map((dayOfWeek) => {
    const schedule = source.schedules.find((item) => item.dayOfWeek === dayOfWeek);
    const breakItem = source.breaks.find((item) => item.dayOfWeek === dayOfWeek);
    return {
      dayOfWeek,
      working: Boolean(schedule),
      startTime: (schedule?.startTime ?? '10:00').slice(0, 5),
      endTime: (schedule?.endTime ?? '19:00').slice(0, 5),
      breakEnabled: Boolean(breakItem),
      breakStart: (breakItem?.startTime ?? '13:00').slice(0, 5),
      breakEnd: (breakItem?.endTime ?? '14:00').slice(0, 5),
    };
  });
}

async function loadDetail(): Promise<void> {
  if (!selectedId.value) {
    detail.value = null;
    rows.value = [];
    return;
  }
  detailLoading.value = true;
  detailError.value = '';
  try {
    detail.value = await api.get<StaffDetail>(`/admin/staff/${selectedId.value}`);
    rows.value = buildRows(detail.value);
  } catch (err) {
    detail.value = null;
    detailError.value = err instanceof Error ? err.message : 'Could not load this rota.';
  } finally {
    detailLoading.value = false;
  }
}

watch(selectedId, () => {
  void loadDetail();
});
await loadDetail();

function toMinutes(value: string): number {
  const [hours = 0, minutes = 0] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

async function saveRota(): Promise<void> {
  if (!selectedId.value || savingRota.value) return;
  rotaError.value = '';
  const schedules = rows.value.filter((row) => row.working);
  const breaks = rows.value.filter((row) => row.working && row.breakEnabled);
  for (const row of schedules) {
    if (toMinutes(row.startTime) >= toMinutes(row.endTime)) return void (rotaError.value = `${DAY_NAMES[row.dayOfWeek]}: the shift must end after it starts.`);
  }
  for (const row of breaks) {
    if (toMinutes(row.breakStart) >= toMinutes(row.breakEnd)) return void (rotaError.value = `${DAY_NAMES[row.dayOfWeek]}: the break must end after it starts.`);
    if (toMinutes(row.breakStart) < toMinutes(row.startTime) || toMinutes(row.breakEnd) > toMinutes(row.endTime)) {
      return void (rotaError.value = `${DAY_NAMES[row.dayOfWeek]}: the break must sit inside the working hours.`);
    }
  }
  savingRota.value = true;
  try {
    await api.put(`/admin/staff/${selectedId.value}/schedule`, {
      schedules: schedules.map((row) => ({ dayOfWeek: row.dayOfWeek, startTime: row.startTime, endTime: row.endTime, isActive: true })),
      breaks: breaks.map((row) => ({ dayOfWeek: row.dayOfWeek, startTime: row.breakStart, endTime: row.breakEnd, label: 'Break' })),
    });
    toast.success('Rota saved', 'New bookings will follow the updated hours. Existing appointments are unchanged.');
    await loadDetail();
  } catch (err) {
    rotaError.value = err instanceof Error ? err.message : 'Could not save the rota.';
  } finally {
    savingRota.value = false;
  }
}

// Time off
const timeOff = ref<StaffTimeOff[]>([]);
const timeOffLoading = ref(false);
const timeOffError = ref('');
const timeOffFilter = ref('');
const decidingId = ref<string | null>(null);

async function loadTimeOff(): Promise<void> {
  timeOffLoading.value = true;
  timeOffError.value = '';
  try {
    timeOff.value = await api.get<StaffTimeOff[]>('/admin/time-off', { status: timeOffFilter.value || undefined });
  } catch (err) {
    timeOffError.value = err instanceof Error ? err.message : 'Could not load time-off requests.';
  } finally {
    timeOffLoading.value = false;
  }
}
watch(timeOffFilter, () => void loadTimeOff());
await loadTimeOff();

const addForm = reactive({ staffId: staff[0]?.id ?? '', type: 'LEAVE' as 'LEAVE' | 'BLOCKED' | 'TRAINING', startAt: '', endAt: '', reason: '' });
const addError = ref('');
const adding = ref(false);

async function addTimeOff(): Promise<void> {
  addError.value = '';
  if (!addForm.staffId) return void (addError.value = 'Choose a staff member.');
  if (!addForm.startAt || !addForm.endAt) return void (addError.value = 'Choose a start and end date/time.');
  const start = new Date(`${addForm.startAt}:00+07:00`);
  const end = new Date(`${addForm.endAt}:00+07:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) return void (addError.value = 'The end must be after the start.');
  if (addForm.reason.trim().length < 2) return void (addError.value = 'Add a short reason.');
  adding.value = true;
  try {
    await api.post(`/admin/staff/${addForm.staffId}/time-off`, {
      type: addForm.type,
      startAt: start.toISOString(),
      endAt: end.toISOString(),
      reason: addForm.reason.trim(),
    });
    toast.success('Calendar block added', 'New bookings cannot overlap this period. Review any existing appointments manually.');
    Object.assign(addForm, { type: 'LEAVE', startAt: '', endAt: '', reason: '' });
    await loadTimeOff();
    if (addForm.staffId === selectedId.value) await loadDetail();
  } catch (err) {
    addError.value = err instanceof Error ? err.message : 'Could not add the time off.';
  } finally {
    adding.value = false;
  }
}

async function decide(item: StaffTimeOff, status: 'APPROVED' | 'REJECTED'): Promise<void> {
  if (decidingId.value) return;
  const ok = await confirmDialog.confirm({
    title: status === 'APPROVED' ? `Approve ${fmt.statusLabel(item.type).toLowerCase()} for ${item.staffName}?` : `Reject ${item.staffName}'s request?`,
    message: status === 'APPROVED'
      ? `${fmt.formatDateTime(item.startAt)} – ${fmt.formatDateTime(item.endAt)} will be blocked in booking availability. Existing appointments in that period are not cancelled automatically.`
      : 'The staff member will be notified and the requested period stays open for bookings.',
    confirmLabel: status === 'APPROVED' ? 'Approve request' : 'Reject request',
    tone: status === 'APPROVED' ? 'primary' : 'danger',
  });
  if (!ok) return;
  decidingId.value = item.id;
  try {
    await api.patch(`/admin/time-off/${item.id}`, { status });
    toast.success(status === 'APPROVED' ? 'Request approved' : 'Request rejected');
    await loadTimeOff();
    if (item.staffId === selectedId.value) await loadDetail();
  } catch (err) {
    toast.error('Could not update the request', err instanceof Error ? err.message : undefined);
  } finally {
    decidingId.value = null;
  }
}

useHead({ title: 'Schedules' });
</script>

<template>
  <div>
    <div class="admin-page-head">
      <div>
        <h1>Schedules</h1>
        <p>Weekly rotas, breaks, leave requests and blocked time. Availability is calculated from these records on the server for every booking.</p>
      </div>
      <div class="admin-page-actions">
        <button type="button" class="btn btn-outline btn-sm" @click="loadTimeOff(); loadDetail()"><UiIcon name="refresh" :size="15" /> Refresh</button>
      </div>
    </div>

    <div class="admin-grid-2" style="grid-template-columns: 250px minmax(0, 1fr); align-items: start">
      <aside class="admin-card" style="padding: 10px">
        <h2 style="font-family: var(--sans); font-size: 11px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--muted); padding: 8px 10px 6px">Practitioners</h2>
        <div class="staff-pick-list">
          <button v-for="member in staff" :key="member.id" type="button" class="staff-pick" :class="{ active: selectedId === member.id }" @click="selectedId = member.id">
            <span class="staff-avatar" :style="{ borderColor: member.color, width: '28px', height: '28px', fontSize: '13px' }">{{ fmt.initials(member.displayName) }}</span>
            <span class="grow"><strong style="display: block; font-weight: 500">{{ member.displayName }}</strong><small class="hint">{{ member.title }}</small></span>
          </button>
        </div>
      </aside>

      <div>
        <div class="admin-tabs">
          <button type="button" class="admin-tab" :class="{ active: tab === 'rota' }" @click="tab = 'rota'">Weekly rota</button>
          <button type="button" class="admin-tab" :class="{ active: tab === 'timeoff' }" @click="tab = 'timeoff'">Time off &amp; leave <span v-if="timeOff.filter((item) => item.status === 'PENDING').length" class="badge warning" style="margin-left: 6px">{{ timeOff.filter((item) => item.status === 'PENDING').length }} pending</span></button>
        </div>

        <!-- Rota -->
        <div v-if="tab === 'rota'" class="admin-card">
          <div class="admin-card-head">
            <div>
              <h2>{{ selectedStaff ? `${selectedStaff.displayName} · weekly rota` : 'Weekly rota' }}</h2>
              <p>Times are Asia/Bangkok. One working window and one break per day; days off are simply unticked.</p>
            </div>
          </div>
          <div class="admin-card-body">
            <div v-if="detailLoading && !detail" class="loading-block"><span class="spinner" /> Loading rota…</div>
            <div v-else-if="detailError" class="form-error">{{ detailError }}</div>
            <template v-else>
              <p v-if="rotaError" class="form-error" role="alert" style="margin-bottom: 12px">{{ rotaError }}</p>
              <div class="schedule-grid" style="margin-bottom: 8px">
                <span class="label">Day</span><span class="label">Working hours</span><span class="label">Break (optional)</span>
                <template v-for="row in rows" :key="row.dayOfWeek">
                  <label class="schedule-day">
                    <input v-model="row.working" type="checkbox" style="width: 16px; height: 16px; accent-color: var(--forest)" />
                    <span>{{ DAY_NAMES[row.dayOfWeek] }}</span>
                    <span v-if="row.dayOfWeek === 0" class="badge neutral plain" style="font-size: 9px">Sun</span>
                  </label>
                  <div class="schedule-times">
                    <template v-if="row.working">
                      <label :for="`start-${row.dayOfWeek}`" class="sr-only">{{ DAY_NAMES[row.dayOfWeek] }} start</label>
                      <input :id="`start-${row.dayOfWeek}`" v-model="row.startTime" class="input" type="time" />
                      <span>to</span>
                      <label :for="`end-${row.dayOfWeek}`" class="sr-only">{{ DAY_NAMES[row.dayOfWeek] }} end</label>
                      <input :id="`end-${row.dayOfWeek}`" v-model="row.endTime" class="input" type="time" />
                    </template>
                    <span v-else class="hint">Day off</span>
                  </div>
                  <div class="schedule-times">
                    <template v-if="row.working">
                      <label class="check" style="margin-right: 4px"><input v-model="row.breakEnabled" type="checkbox" /> <span class="sr-only">Break on {{ DAY_NAMES[row.dayOfWeek] }}</span></label>
                      <template v-if="row.breakEnabled">
                        <label :for="`bstart-${row.dayOfWeek}`" class="sr-only">Break start</label>
                        <input :id="`bstart-${row.dayOfWeek}`" v-model="row.breakStart" class="input" type="time" />
                        <span>to</span>
                        <label :for="`bend-${row.dayOfWeek}`" class="sr-only">Break end</label>
                        <input :id="`bend-${row.dayOfWeek}`" v-model="row.breakEnd" class="input" type="time" />
                      </template>
                      <span v-else class="hint">No break</span>
                    </template>
                  </div>
                </template>
              </div>
              <div class="flex between items-center gap-12 wrap-flex" style="margin-top: 18px; padding-top: 16px; border-top: 1px solid var(--line)">
                <span class="hint">Saving revalidates all future availability. Pending holds that no longer fit fail safe when confirmed.</span>
                <button type="button" class="btn btn-primary btn-sm" :disabled="savingRota || !selectedId || !auth.can('schedules:write')" @click="saveRota">{{ savingRota ? 'Saving…' : 'Save rota' }}</button>
              </div>
              <p v-if="!auth.can('schedules:write')" class="hint" style="margin-top: 8px">Your role can view rotas but cannot change them.</p>
            </template>
          </div>
        </div>

        <!-- Time off -->
        <div v-else class="stack-lg">
          <div v-if="auth.can('schedules:write')" class="admin-card">
            <div class="admin-card-head"><div><h2>Add leave or blocked time</h2><p>Immediately approved · blocks new bookings in the period</p></div></div>
            <form class="admin-card-body form-stack" novalidate @submit.prevent="addTimeOff">
              <p v-if="addError" class="form-error" role="alert">{{ addError }}</p>
              <div class="form-grid">
                <div class="field">
                  <label class="label" for="to-staff">Staff member</label>
                  <select id="to-staff" v-model="addForm.staffId" class="select">
                    <option v-for="member in staff" :key="member.id" :value="member.id">{{ member.displayName }}</option>
                  </select>
                </div>
                <div class="field">
                  <label class="label" for="to-type">Type</label>
                  <select id="to-type" v-model="addForm.type" class="select">
                    <option value="LEAVE">Leave</option>
                    <option value="BLOCKED">Blocked time</option>
                    <option value="TRAINING">Training</option>
                  </select>
                </div>
                <div class="field">
                  <label class="label" for="to-start">Starts (Bangkok time)</label>
                  <input id="to-start" v-model="addForm.startAt" class="input" type="datetime-local" />
                </div>
                <div class="field">
                  <label class="label" for="to-end">Ends (Bangkok time)</label>
                  <input id="to-end" v-model="addForm.endAt" class="input" type="datetime-local" />
                </div>
                <div class="field span-2">
                  <label class="label" for="to-reason">Reason</label>
                  <input id="to-reason" v-model="addForm.reason" class="input" type="text" maxlength="500" placeholder="e.g. Annual leave, training workshop, personal appointment" />
                </div>
              </div>
              <div><button type="submit" class="btn btn-primary btn-sm" :disabled="adding">{{ adding ? 'Adding…' : 'Add to calendar' }}</button></div>
            </form>
          </div>

          <div class="admin-card">
            <div class="admin-card-head">
              <div><h2>Leave requests &amp; calendar blocks</h2><p>Staff-submitted requests need a manager decision; admin blocks are approved immediately.</p></div>
              <select v-model="timeOffFilter" class="select input-sm" style="width: auto; min-width: 150px" aria-label="Filter by request status">
                <option value="">All statuses</option>
                <option value="PENDING">Pending</option>
                <option value="APPROVED">Approved</option>
                <option value="REJECTED">Rejected</option>
              </select>
            </div>
            <div v-if="timeOffLoading && timeOff.length === 0" class="loading-block"><span class="spinner" /> Loading requests…</div>
            <div v-else-if="timeOffError" class="admin-empty"><strong>Requests could not be loaded.</strong><p>{{ timeOffError }}</p></div>
            <div v-else-if="timeOff.length === 0" class="admin-empty"><strong>Nothing here.</strong>No leave or blocked time for this filter.</div>
            <div v-else class="table-scroll">
              <table class="data-table">
                <thead><tr><th>Staff</th><th>Type</th><th>From → To (Bangkok)</th><th>Reason</th><th>Status</th><th class="actions">Decision</th></tr></thead>
                <tbody>
                  <tr v-for="item in timeOff" :key="item.id">
                    <td><span class="cell-main">{{ item.staffName }}</span></td>
                    <td>{{ fmt.statusLabel(item.type) }}</td>
                    <td class="nowrap">{{ fmt.formatDateTime(item.startAt) }}<span class="cell-sub">→ {{ fmt.formatDateTime(item.endAt) }}</span></td>
                    <td>{{ item.reason }}<span v-if="item.reviewNote" class="cell-sub">Note: {{ item.reviewNote }}</span></td>
                    <td><StatusBadge :status="item.status" /></td>
                    <td class="actions">
                      <template v-if="item.status === 'PENDING' && auth.can('schedules:write')">
                        <button type="button" class="btn btn-primary btn-xs" :disabled="decidingId === item.id" @click="decide(item, 'APPROVED')">Approve</button>
                        <button type="button" class="btn btn-ghost btn-xs" style="color: var(--danger); margin-left: 4px" :disabled="decidingId === item.id" @click="decide(item, 'REJECTED')">Reject</button>
                      </template>
                      <span v-else class="hint">—</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
