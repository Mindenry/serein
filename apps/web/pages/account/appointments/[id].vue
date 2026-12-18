<script setup lang="ts">
import type { AppointmentDetail, AvailabilityResponse, AvailabilitySlot, PaymentSummary } from '@serein/types';

definePageMeta({ layout: 'account', middleware: 'auth' });

const route = useRoute();
const router = useRouter();
const api = useApi();
const fmt = useFormat();
const toast = useToast();
const runtime = useRuntimeConfig();
const { data: business } = await useSiteBusiness();

const id = computed(() => String(route.params.id));
const { data: appointment, pending, error, refresh } = await useAsyncData(
  () => `account:appointment:${id.value}`,
  () => api.get<AppointmentDetail>(`/appointments/${id.value}`),
  { watch: [id] },
);

const rescheduleOpen = ref(false);
const rescheduleDate = ref('');
const rescheduleSlots = ref<AvailabilitySlot[]>([]);
const rescheduleLoading = ref(false);
const rescheduleError = ref('');
const rescheduleSelected = ref<AvailabilitySlot | null>(null);
const rescheduling = ref(false);

const cancelOpen = ref(false);
const cancelReason = ref('');
const cancelling = ref(false);
const cancelError = ref('');

const hasSubmittedPayment = computed(() => Boolean(appointment.value?.payments.some((payment) => payment.status === 'SUBMITTED')));
const balanceAtStudioMinor = computed(() => {
  if (!appointment.value) return 0;
  const total = Math.round(Number(appointment.value.totalAmount) * 100);
  const paid = Math.round(Number(appointment.value.paidAmount) * 100);
  return Math.max(0, total - paid);
});
const timeline = computed(() => appointment.value?.history ?? []);

// service → public detail slug for the review deep link; resolved after
// hydration so the SSR markup stays identical on both sides.
const reviewSlug = ref<string | null>(null);
watch(
  () => (appointment.value?.status === 'COMPLETED' ? appointment.value.serviceId : null),
  async (serviceId) => {
    reviewSlug.value = serviceId ? await resolveServiceSlug(serviceId) : null;
  },
  { immediate: true },
);

let poll: ReturnType<typeof setInterval> | null = null;
watch(
  hasSubmittedPayment,
  (submitted) => {
    if (poll) {
      clearInterval(poll);
      poll = null;
    }
    if (submitted && import.meta.client) {
      poll = setInterval(() => void refresh(), 15_000);
    }
  },
  { immediate: true },
);
onBeforeUnmount(() => {
  if (poll) clearInterval(poll);
});

onMounted(async () => {
  if (route.query.created) {
    toast.success('Appointment reserved', 'Submit the demo deposit below to confirm your booking.');
    await router.replace({ path: route.path, query: {} });
  }
});

async function refreshStatus(): Promise<void> {
  await refresh();
  toast.info('Status refreshed');
}

async function onPaymentUpdated(payment: PaymentSummary): Promise<void> {
  if (!appointment.value) return;
  appointment.value = { ...appointment.value, payments: appointment.value.payments.map((item) => (item.id === payment.id ? payment : item)) };
  await refresh();
}

async function openReschedule(): Promise<void> {
  rescheduleOpen.value = true;
  rescheduleError.value = '';
  rescheduleSelected.value = null;
  rescheduleSlots.value = [];
  rescheduleDate.value = bangkokDateString(new Date(Date.now() + 86_400_000));
  await loadRescheduleSlots();
}

async function loadRescheduleSlots(): Promise<void> {
  if (!appointment.value || !rescheduleDate.value) return;
  rescheduleLoading.value = true;
  rescheduleError.value = '';
  rescheduleSelected.value = null;
  try {
    const result = await api.get<AvailabilityResponse>('/booking/availability', {
      serviceId: appointment.value.serviceId,
      date: rescheduleDate.value,
    });
    rescheduleSlots.value = result.slots;
  } catch (err) {
    rescheduleSlots.value = [];
    rescheduleError.value = err instanceof Error ? err.message : 'Could not load available times.';
  } finally {
    rescheduleLoading.value = false;
  }
}

async function submitReschedule(): Promise<void> {
  if (!rescheduleSelected.value || rescheduling.value) return;
  rescheduling.value = true;
  rescheduleError.value = '';
  try {
    await api.post<AppointmentDetail>(`/appointments/${id.value}/reschedule`, {
      staffId: rescheduleSelected.value.staffId,
      startAt: rescheduleSelected.value.startAt,
    });
    rescheduleOpen.value = false;
    toast.success('Appointment rescheduled', `${fmt.formatDate(rescheduleSelected.value.startAt)} at ${rescheduleSelected.value.localStart} with ${rescheduleSelected.value.staffName}.`);
    await refresh();
  } catch (err) {
    rescheduleError.value = err instanceof Error ? err.message : 'Could not reschedule. Please choose another time.';
    if (err instanceof ApiRequestError && err.code === 'SLOT_UNAVAILABLE') await loadRescheduleSlots();
  } finally {
    rescheduling.value = false;
  }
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
    await api.post<AppointmentDetail>(`/appointments/${id.value}/cancel`, { reason: cancelReason.value.trim() || undefined });
    cancelOpen.value = false;
    toast.success('Appointment cancelled', 'The time has been released.');
    await refresh();
  } catch (err) {
    cancelError.value = err instanceof Error ? err.message : 'Could not cancel this appointment.';
  } finally {
    cancelling.value = false;
  }
}

function icsEscape(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
}

function icsUtc(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function addToCalendar(): void {
  const appt = appointment.value;
  if (!appt) return;
  const site = String(runtime.public.siteUrl ?? '').replace(/\/$/, '');
  const location = business.value ? `${business.value.name}, ${business.value.address}` : 'SEREIN Studio, Bangkok';
  const description = [
    `Appointment ${appt.appointmentNumber}`,
    `Treatment: ${appt.serviceName}`,
    `Practitioner: ${appt.staffName}`,
    site ? `Manage booking: ${site}/account/appointments/${appt.id}` : '',
  ].filter(Boolean).join('\n');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//SEREIN Studio//Booking//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${appt.id}@serein-studio`,
    `DTSTAMP:${icsUtc(new Date())}`,
    `DTSTART:${icsUtc(new Date(appt.startAt))}`,
    `DTEND:${icsUtc(new Date(appt.endAt))}`,
    `SUMMARY:${icsEscape(`SEREIN: ${appt.serviceName}`)}`,
    `LOCATION:${icsEscape(location)}`,
    `DESCRIPTION:${icsEscape(description)}`,
    'STATUS:CONFIRMED',
    'BEGIN:VALARM',
    'TRIGGER:-PT60M',
    'ACTION:DISPLAY',
    'DESCRIPTION:SEREIN appointment reminder',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `serein-${appt.appointmentNumber}.ics`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  toast.success('Calendar file downloaded', 'Open the .ics file to add this visit to your calendar.');
}

async function copyNumber(): Promise<void> {
  if (!appointment.value) return;
  try {
    await navigator.clipboard.writeText(appointment.value.appointmentNumber);
    toast.success('Appointment number copied');
  } catch {
    toast.info('Appointment number', appointment.value.appointmentNumber);
  }
}

useHead({ title: computed(() => (appointment.value ? `Appointment ${appointment.value.appointmentNumber}` : 'Appointment')) });
</script>

<template>
  <div>
    <div class="flex between items-center wrap-flex gap-12" style="margin-bottom: 18px">
      <NuxtLink to="/account/appointments" class="btn-link"><UiIcon name="arrow-left" :size="15" /> All appointments</NuxtLink>
      <div class="flex gap-8 items-center wrap-flex">
        <button
          v-if="appointment && !['CANCELLED', 'EXPIRED', 'COMPLETED', 'NO_SHOW'].includes(appointment.status)"
          type="button"
          class="btn btn-ghost btn-sm"
          @click="addToCalendar"
        >
          <UiIcon name="calendar" :size="14" /> Add to calendar
        </button>
        <button type="button" class="btn btn-ghost btn-sm" @click="refreshStatus"><UiIcon name="refresh" :size="14" /> Refresh status</button>
      </div>
    </div>

    <div v-if="pending && !appointment" class="loading-block panel"><span class="spinner" /> Loading appointment…</div>
    <div v-else-if="error || !appointment" class="empty-state panel">
      <h3>We couldn't load this appointment.</h3>
      <p>{{ error?.message || 'It may not exist or belongs to another account.' }}</p>
      <NuxtLink to="/account/appointments" class="btn btn-primary btn-sm">Back to appointments</NuxtLink>
    </div>

    <template v-else>
      <div class="account-head">
        <div>
          <span class="eyebrow">Appointment {{ appointment.appointmentNumber }}</span>
          <h1>{{ appointment.serviceName }}</h1>
          <p>{{ fmt.formatWeekday(appointment.startAt) }} {{ fmt.formatDate(appointment.startAt) }} · {{ fmt.formatTime(appointment.startAt) }}–{{ fmt.formatTime(appointment.endAt) }} · {{ appointment.durationMinutes }} minutes</p>
        </div>
        <div class="flex gap-8 items-center wrap-flex">
          <StatusBadge :status="appointment.status" />
        </div>
      </div>

      <div v-if="appointment.status === 'CANCELLED' || appointment.status === 'EXPIRED'" class="notice" style="margin-bottom: 18px">
        <UiIcon name="info" :size="17" style="flex-shrink: 0; margin-top: 2px" />
        <span>
          <strong>{{ fmt.statusLabel(appointment.status) }}.</strong> {{ appointment.cancelReason || 'This appointment is no longer active.' }}
          <template v-if="Number(appointment.paidAmount) > 0"> A deposit of {{ fmt.money(appointment.paidAmount) }} was paid; our team will process its refund separately.</template>
        </span>
      </div>
      <div v-else-if="appointment.status === 'COMPLETED'" class="notice success" style="margin-bottom: 18px">
        <UiIcon name="check" :size="17" style="flex-shrink: 0; margin-top: 2px" />
        <span><strong>Treatment complete.</strong> Thank you for visiting SEREIN. We hope you enjoyed your {{ appointment.serviceName }}.</span>
      </div>

      <div class="review-grid">
        <div class="stack-lg">
          <section class="list-card" aria-labelledby="appt-details-title">
            <div class="list-card-head">
              <h2 id="appt-details-title" style="font-size: 26px">Visit details</h2>
              <button type="button" class="btn-link" @click="copyNumber"><UiIcon name="copy" :size="14" /> Copy number</button>
            </div>
            <div class="panel-pad">
              <div class="flex gap-16 wrap-flex" style="margin-bottom: 20px">
                <img :src="appointment.serviceImageUrl || '/images/services/facial.jpg'" :alt="appointment.serviceName" width="120" height="120" style="width: 120px; height: 120px; object-fit: cover; border-radius: 10px" />
                <div class="grow">
                  <span class="eyebrow no-rule">Your treatment</span>
                  <h3 class="serif" style="font-size: 30px; margin: 6px 0 4px">{{ appointment.serviceName }}</h3>
                  <p class="muted" style="font-size: 13.5px">{{ appointment.durationMinutes }} minutes in a private room, including consultation and aftercare advice.</p>
                  <NuxtLink
                    v-if="appointment.status === 'COMPLETED' && reviewSlug"
                    :to="`/services/${reviewSlug}#reviews?review=1`"
                    class="btn-link"
                    style="margin-top: 8px"
                  >
                    Write a review <UiIcon name="arrow-right" :size="14" />
                  </NuxtLink>
                </div>
              </div>
              <dl class="detail-list">
                <div><dt>Date</dt><dd>{{ fmt.formatWeekday(appointment.startAt) }} {{ fmt.formatDate(appointment.startAt) }}</dd></div>
                <div><dt>Time</dt><dd>{{ fmt.formatTime(appointment.startAt) }} – {{ fmt.formatTime(appointment.endAt) }} (Bangkok)</dd></div>
                <div><dt>Practitioner</dt><dd>{{ appointment.staffName }}</dd></div>
                <div><dt>Status</dt><dd>{{ fmt.statusLabel(appointment.status) }}</dd></div>
                <div><dt>Treatment value</dt><dd>{{ fmt.money(appointment.totalAmount) }} <span v-if="Number(appointment.discountAmount) > 0" class="muted">(coupon {{ appointment.couponCode }} saved {{ fmt.money(appointment.discountAmount) }})</span></dd></div>
                <div><dt>Paid online</dt><dd>{{ fmt.money(appointment.paidAmount) }}</dd></div>
                <div v-if="balanceAtStudioMinor > 0"><dt>Balance at studio</dt><dd>{{ fmt.minorToTHB(balanceAtStudioMinor) }}</dd></div>
                <div v-if="appointment.customerNotes"><dt>Your notes</dt><dd>{{ appointment.customerNotes }}</dd></div>
              </dl>
              <div v-if="appointment.canReschedule || appointment.canCancel" class="flex gap-8 wrap-flex" style="margin-top: 22px">
                <button v-if="appointment.canReschedule" type="button" class="btn btn-outline btn-sm" @click="openReschedule"><UiIcon name="calendar" :size="15" /> Reschedule</button>
                <button v-if="appointment.canCancel" type="button" class="btn btn-ghost btn-sm" style="color: var(--danger)" @click="openCancel">Cancel appointment</button>
              </div>
            </div>
          </section>

          <section v-if="appointment.payments.length" aria-labelledby="appt-payment-title">
            <div class="flex between items-center" style="margin-bottom: 12px">
              <h2 id="appt-payment-title" class="serif" style="font-size: 30px">Deposit &amp; payments</h2>
            </div>
            <div class="stack-md">
              <PaymentPanel v-for="payment in appointment.payments" :key="payment.id" :payment="payment" @updated="onPaymentUpdated" />
            </div>
          </section>
        </div>

        <aside class="stack-lg">
          <section class="panel panel-pad" aria-labelledby="appt-timeline-title">
            <h2 id="appt-timeline-title" class="serif" style="font-size: 28px; margin-bottom: 16px">Progress</h2>
            <ol class="timeline">
              <li v-for="entry in timeline" :key="entry.id">
                <strong>{{ fmt.statusLabel(entry.toStatus) }}</strong>
                <span>{{ fmt.formatDateTime(entry.createdAt) }}</span>
                <p v-if="entry.note">{{ entry.note }}</p>
              </li>
            </ol>
          </section>
          <section class="panel panel-pad">
            <h3 class="serif" style="font-size: 26px; margin-bottom: 10px">Before your visit</h3>
            <p class="muted" style="font-size: 13.5px; line-height: 1.75">Arrive about ten minutes early for tea and a short consultation. If anything changes — allergies, pregnancy, medication or running late — let us know as soon as you can.</p>
            <NuxtLink to="/contact" class="btn-link" style="margin-top: 12px">Contact the studio <UiIcon name="arrow-right" :size="14" /></NuxtLink>
          </section>
        </aside>
      </div>

      <ModalShell :open="rescheduleOpen" title="Reschedule appointment" :subtitle="`${appointment.serviceName} · choose a new date and time`" size="wide" @close="rescheduleOpen = false">
        <div class="form-stack">
          <div class="field" style="max-width: 240px">
            <label class="label" for="reschedule-date">New date</label>
            <input id="reschedule-date" v-model="rescheduleDate" class="input" type="date" :min="bangkokDateString()" @change="loadRescheduleSlots" />
          </div>
          <p v-if="rescheduleError" class="form-error" role="alert">{{ rescheduleError }}</p>
          <div v-if="rescheduleLoading" class="loading-block"><span class="spinner" /> Checking availability…</div>
          <div v-else-if="rescheduleSlots.length === 0" class="empty-state compact panel">
            <h3 style="font-size: 22px">No available times on this date.</h3>
            <p>Try another day, or contact the studio if you need help finding a time.</p>
          </div>
          <div v-else>
            <span class="label">Available times</span>
            <div class="slot-list" style="margin-top: 8px; max-height: 260px; overflow-y: auto">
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
            <p v-if="rescheduleSelected" class="hint" style="margin-top: 10px">
              New time: {{ fmt.formatDate(rescheduleSelected.startAt) }} at {{ rescheduleSelected.localStart }} with {{ rescheduleSelected.staffName }}.
            </p>
          </div>
        </div>
        <template #footer>
          <button type="button" class="btn btn-sm btn-ghost" @click="rescheduleOpen = false">Keep current time</button>
          <button type="button" class="btn btn-sm btn-primary" :disabled="!rescheduleSelected || rescheduling" @click="submitReschedule">
            {{ rescheduling ? 'Moving…' : 'Confirm new time' }}
          </button>
        </template>
      </ModalShell>

      <ModalShell :open="cancelOpen" title="Cancel this appointment?" :subtitle="`${appointment.serviceName} · ${fmt.formatDateTime(appointment.startAt)}`" @close="cancelOpen = false">
        <div class="form-stack">
          <p class="muted" style="font-size: 13.5px; line-height: 1.7">
            The time will be released immediately. Any online deposit already paid is not refunded automatically — our team will process a sandbox refund separately.
          </p>
          <div class="field">
            <label class="label" for="cancel-reason">Reason <span class="muted">(optional)</span></label>
            <textarea id="cancel-reason" v-model="cancelReason" class="textarea" rows="3" maxlength="500" placeholder="Let us know if you'd like to rebook another time." />
          </div>
          <p v-if="cancelError" class="form-error" role="alert">{{ cancelError }}</p>
        </div>
        <template #footer>
          <button type="button" class="btn btn-sm btn-ghost" @click="cancelOpen = false">Keep appointment</button>
          <button type="button" class="btn btn-sm btn-danger" :disabled="cancelling" @click="submitCancel">{{ cancelling ? 'Cancelling…' : 'Cancel appointment' }}</button>
        </template>
      </ModalShell>
    </template>
  </div>
</template>
