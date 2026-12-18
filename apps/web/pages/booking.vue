<script setup lang="ts">
import type {
  AppointmentDetail,
  AvailabilityResponse,
  AvailabilitySlot,
  BookingQuote,
  HoldResult,
  ServiceDetail,
  ServiceSummary,
} from '@serein/types';

definePageMeta({ middleware: 'auth' });

const api = useApi();
const route = useRoute();
const auth = useAuth();
const fmt = useFormat();
const toast = useToast();
const { data: business } = await useSiteBusiness();

const allServices = await api.get<ServiceSummary[]>('/public/services').catch(() => [] as ServiceSummary[]);

const step = ref(1);
const selectedServiceId = ref<string>('');
const serviceDetail = ref<ServiceDetail | null>(null);
const detailLoading = ref(false);
const staffChoice = ref<string>('any');
const today = bangkokDateString();
const dates = computed(() => Array.from({ length: 14 }, (_, index) => addDaysToDateString(today, index + 1)));
const selectedDate = ref(dates.value[0] ?? '');
const availability = ref<AvailabilityResponse | null>(null);
const availabilityLoading = ref(false);
const availabilityError = ref('');
const selectedSlot = ref<AvailabilitySlot | null>(null);
const selectedGroupKey = ref('');

const quote = ref<BookingQuote | null>(null);
const quoteLoading = ref(false);
const couponDraft = ref('');
const appliedCoupon = ref('');
const notes = ref('');
const paymentMethod = ref<'BANK_TRANSFER' | 'PROMPTPAY_QR' | 'SANDBOX_CARD'>('BANK_TRANSFER');
const hold = ref<HoldResult | null>(null);
const holdKey = ref('');
const apptKey = ref('');
const bookingError = ref('');
const holding = ref(false);
const confirming = ref(false);
const confirmed = ref(false);
const nowMs = ref(Date.now());
let timer: ReturnType<typeof setInterval> | null = null;

const selectedService = computed(() => allServices.find((service) => service.id === selectedServiceId.value) ?? null);
const staffOptions = computed(() => serviceDetail.value?.staff ?? []);
const times = computed(() => {
  const groups = new Map<string, AvailabilitySlot[]>();
  for (const slot of availability.value?.slots ?? []) {
    const list = groups.get(slot.localStart) ?? [];
    list.push(slot);
    groups.set(slot.localStart, list);
  }
  return [...groups.entries()].map(([time, slots]) => ({ time, slots })).sort((a, b) => a.time.localeCompare(b.time));
});
const selectedTimeLabel = computed(() => {
  if (hold.value) {
    const d = new Date(hold.value.startAt);
    return `${fmt.formatTime(d)} – ${fmt.formatTime(hold.value.endAt)}`;
  }
  return selectedSlot.value?.localStart ?? '—';
});
const effectiveStaffName = computed(() => {
  if (hold.value) return hold.value.staffName;
  if (selectedSlot.value) return staffChoice.value === 'any' ? selectedSlot.value.staffName : selectedSlot.value.staffName;
  if (staffChoice.value !== 'any') return staffOptions.value.find((member) => member.id === staffChoice.value)?.displayName ?? 'Selected practitioner';
  return 'Any available practitioner';
});
const secondsLeft = computed(() => (hold.value ? Math.max(0, Math.floor((new Date(hold.value.expiresAt).getTime() - nowMs.value) / 1000)) : 0));
const holdExpired = computed(() => Boolean(hold.value && secondsLeft.value <= 0));
const countdownLabel = computed(() => {
  const s = secondsLeft.value;
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
});
const depositHint = computed(() => {
  if (!quote.value) return '';
  if (quote.value.payableNowMinor < quote.value.totalMinor) {
    return `Pay ${fmt.minorToTHB(quote.value.payableNowMinor)} now to reserve; the balance of ${fmt.minorToTHB(quote.value.totalMinor - quote.value.payableNowMinor)} is settled at the studio.`;
  }
  return 'The full treatment price is paid online for this booking.';
});
const stepLabels = ['Treatment', 'Practitioner', 'Date & time', 'Review & confirm'];

function genKey(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return `${prefix}-${crypto.randomUUID()}`;
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

function scrollTop(): void {
  if (import.meta.client) window.scrollTo({ top: 160, behavior: 'smooth' });
}

async function chooseService(service: ServiceSummary, advance = true): Promise<void> {
  if (selectedServiceId.value === service.id && serviceDetail.value && advance) {
    step.value = 2;
    return;
  }
  selectedServiceId.value = service.id;
  serviceDetail.value = null;
  staffChoice.value = 'any';
  selectedSlot.value = null;
  selectedGroupKey.value = '';
  hold.value = null;
  couponDraft.value = '';
  appliedCoupon.value = '';
  quote.value = null;
  detailLoading.value = true;
  try {
    serviceDetail.value = await api.get<ServiceDetail>(`/public/services/${service.slug}`);
    if (advance) {
      step.value = 2;
    }
  } catch (error) {
    toast.error('Could not load that treatment', error instanceof Error ? error.message : undefined);
  } finally {
    detailLoading.value = false;
  }
}

function goToStep(target: number): void {
  if (target === 1) {
    step.value = 1;
    return;
  }
  if (!selectedServiceId.value) return;
  if (target === 2) {
    step.value = 2;
    return;
  }
  if (target === 3) {
    if (staffChoice.value !== 'any' && !staffOptions.value.some((member) => member.id === staffChoice.value)) staffChoice.value = 'any';
    step.value = 3;
    return;
  }
  if (target === 4) {
    if (!selectedSlot.value) return;
    void enterReview();
  }
}

function selectStaff(id: string): void {
  staffChoice.value = id;
  selectedSlot.value = null;
  selectedGroupKey.value = '';
}

async function loadAvailability(): Promise<void> {
  availabilityError.value = '';
  selectedSlot.value = null;
  selectedGroupKey.value = '';
  if (!selectedServiceId.value || !selectedDate.value) {
    availability.value = null;
    return;
  }
  availabilityLoading.value = true;
  try {
    availability.value = await api.get<AvailabilityResponse>('/booking/availability', {
      serviceId: selectedServiceId.value,
      date: selectedDate.value,
      staffId: staffChoice.value === 'any' ? undefined : staffChoice.value,
    });
  } catch (error) {
    availability.value = null;
    availabilityError.value = error instanceof Error ? error.message : 'Could not load available times.';
  } finally {
    availabilityLoading.value = false;
  }
}

watch(
  () => [step.value, selectedDate.value, staffChoice.value, selectedServiceId.value],
  () => {
    if (step.value === 3) void loadAvailability();
  },
);

function pickTime(time: string, slots: AvailabilitySlot[]): void {
  const first = slots[0];
  if (!first) return;
  selectedGroupKey.value = time;
  selectedSlot.value = staffChoice.value === 'any' ? first : slots.find((slot) => slot.staffId === staffChoice.value) ?? first;
}

async function fetchQuote(): Promise<void> {
  if (!selectedServiceId.value) return;
  quoteLoading.value = true;
  try {
    quote.value = await api.post<BookingQuote>('/booking/quote', {
      serviceId: selectedServiceId.value,
      couponCode: appliedCoupon.value || undefined,
    });
  } catch (error) {
    toast.error('Could not calculate the price', error instanceof Error ? error.message : undefined);
  } finally {
    quoteLoading.value = false;
  }
}

async function enterReview(): Promise<void> {
  step.value = 4;
  bookingError.value = '';
  hold.value = null;
  holdKey.value = genKey('hold');
  apptKey.value = genKey('appt');
  await fetchQuote();
  scrollTop();
}

function applyCoupon(): void {
  appliedCoupon.value = couponDraft.value.trim().toUpperCase();
  couponDraft.value = appliedCoupon.value;
  void fetchQuote();
}

function removeCoupon(): void {
  couponDraft.value = '';
  appliedCoupon.value = '';
  void fetchQuote();
}

async function createHold(): Promise<void> {
  if (!selectedSlot.value || holding.value) return;
  bookingError.value = '';
  holding.value = true;
  try {
    const result = await api.post<HoldResult>('/booking/holds', {
      serviceId: selectedServiceId.value,
      staffId: selectedSlot.value.staffId,
      startAt: selectedSlot.value.startAt,
      idempotencyKey: holdKey.value,
    });
    if (result.status !== 'ACTIVE') {
      bookingError.value = 'That hold is no longer active. Please choose a time again.';
      return;
    }
    hold.value = result;
    nowMs.value = Date.now();
    if (timer) clearInterval(timer);
    timer = setInterval(() => {
      nowMs.value = Date.now();
      if (holdExpired.value && timer) {
        clearInterval(timer);
        timer = null;
      }
    }, 1000);
  } catch (error) {
    bookingError.value = error instanceof Error ? error.message : 'Could not hold that time.';
    if (error instanceof ApiRequestError && error.code === 'SLOT_UNAVAILABLE') {
      await loadAvailability();
    }
  } finally {
    holding.value = false;
  }
}

async function confirmAppointment(): Promise<void> {
  if (!hold.value || holdExpired.value || confirming.value) return;
  bookingError.value = '';
  confirming.value = true;
  try {
    const appointment = await api.post<AppointmentDetail>('/appointments', {
      holdId: hold.value.id,
      couponCode: appliedCoupon.value || undefined,
      customerNotes: notes.value.trim() || undefined,
      paymentMethod: paymentMethod.value,
      idempotencyKey: apptKey.value,
    });
    confirmed.value = true;
    if (timer) clearInterval(timer);
    toast.success('Appointment reserved', 'Complete the demo deposit to confirm your booking.');
    await navigateTo({ path: `/account/appointments/${appointment.id}`, query: { created: '1' } });
  } catch (error) {
    bookingError.value = error instanceof Error ? error.message : 'Could not confirm the appointment.';
    if (error instanceof ApiRequestError && ['HOLD_EXPIRED', 'HOLD_NOT_ACTIVE', 'SLOT_UNAVAILABLE', 'HOLD_NOT_FOUND'].includes(error.code)) {
      hold.value = null;
      nowMs.value = Date.now();
    }
  } finally {
    confirming.value = false;
  }
}

function backToTimes(): void {
  if (hold.value && !confirmed.value) {
    const id = hold.value.id;
    hold.value = null;
    if (timer) clearInterval(timer);
    void api.post(`/booking/holds/${id}/release`).catch(() => undefined);
  }
  step.value = 3;
  scrollTop();
}

onBeforeUnmount(() => {
  if (timer) clearInterval(timer);
  if (hold.value && !confirmed.value) {
    const id = hold.value.id;
    void api.post(`/booking/holds/${id}/release`).catch(() => undefined);
  }
});

// Deep link: /booking?service=<id> starts at practitioner selection.
const preset = typeof route.query.service === 'string' ? allServices.find((service) => service.id === route.query.service) : null;
if (preset) await chooseService(preset, true);

useHead({ title: 'Book a treatment' });
</script>

<template>
  <div>
    <section class="page-hero" style="padding-bottom: 32px">
      <div class="wrap page-hero-grid" data-reveal>
        <div>
          <nav class="breadcrumbs" aria-label="Breadcrumbs">
            <NuxtLink to="/">Home</NuxtLink><UiIcon name="chevron-right" :size="11" /><span aria-current="page">Booking</span>
          </nav>
          <span class="eyebrow" style="margin-top: 20px">Reserve your time</span>
          <h1 style="font-size: clamp(42px, 5.4vw, 74px); margin-top: 12px">Book a treatment.</h1>
        </div>
        <p class="lead">Choose a treatment, practitioner and a time that suits you. We hold your slot for 10 minutes while you submit the deposit (sandbox demo).</p>
      </div>
    </section>

    <section class="section-tight" style="padding-top: 26px">
      <div class="wrap">
        <div class="booking-steps" aria-label="Booking progress">
          <button
            v-for="(label, index) in stepLabels"
            :key="label"
            type="button"
            class="booking-step-pill"
            :class="{ active: step === index + 1, done: step > index + 1 }"
            :disabled="index + 1 >= step"
            @click="goToStep(index + 1)"
          >
            <span>{{ step > index + 1 ? '✓' : index + 1 }}</span>{{ label }}
          </button>
        </div>

        <div class="booking-layout">
          <div>
            <!-- Step 1: treatment -->
            <section v-if="step === 1" class="booking-panel" aria-labelledby="step-service-title">
              <h2 id="step-service-title">Choose your treatment</h2>
              <p>Every visit begins with a short consultation, so your practitioner can tailor the details on the day.</p>
              <div v-if="allServices.length === 0" class="empty-state compact">
                <h3>No treatments are bookable right now.</h3>
                <p>Please check back soon or contact the studio.</p>
              </div>
              <div v-else class="booking-service-list">
                <button
                  v-for="service in allServices"
                  :key="service.id"
                  type="button"
                  class="booking-service"
                  :class="{ active: selectedServiceId === service.id }"
                  :disabled="detailLoading"
                  @click="chooseService(service)"
                >
                  <img :src="service.imageUrl || '/images/services/facial.jpg'" :alt="service.name" width="76" height="76" loading="lazy" />
                  <div>
                    <strong>{{ service.name }}</strong>
                    <small>{{ service.categoryName }} · {{ service.durationMinutes }} min · {{ service.shortDescription }}</small>
                  </div>
                  <div class="price">{{ fmt.minorToTHB(service.priceMinor) }}<small>{{ service.depositMinor > 0 ? `฿${(service.depositMinor / 100).toLocaleString('en-US')} deposit` : 'pay online' }}</small></div>
                </button>
              </div>
              <div v-if="detailLoading" class="loading-block" style="padding-bottom: 0"><span class="spinner" /> Loading practitioners…</div>
            </section>

            <!-- Step 2: practitioner -->
            <section v-else-if="step === 2" class="booking-panel" aria-labelledby="step-staff-title">
              <h2 id="step-staff-title">Who would you like to see?</h2>
              <p>{{ selectedService?.name }} · {{ selectedService?.durationMinutes }} minutes. Choose a specific practitioner or let us match you with the right person.</p>
              <div class="staff-picker" role="radiogroup" aria-labelledby="step-staff-title">
                <button type="button" role="radio" class="staff-option" :class="{ active: staffChoice === 'any' }" :aria-checked="staffChoice === 'any'" @click="selectStaff('any')">
                  <span class="staff-avatar">S</span>
                  <span><strong>Any available practitioner</strong><small>We'll assign the best match for your time.</small></span>
                </button>
                <button
                  v-for="member in staffOptions"
                  :key="member.id"
                  type="button"
                  role="radio"
                  class="staff-option"
                  :class="{ active: staffChoice === member.id }"
                  :aria-checked="staffChoice === member.id"
                  @click="selectStaff(member.id)"
                >
                  <span class="staff-avatar" :style="{ borderColor: member.color }">{{ fmt.initials(member.displayName) }}</span>
                  <span><strong>{{ member.displayName }}</strong><small>{{ member.title }}</small></span>
                </button>
              </div>
              <div v-if="staffOptions.length === 0" class="notice" style="margin-top: 14px">No practitioners are currently listed for this treatment. Choose "Any available practitioner" and our team will follow up.</div>
              <div class="flex between gap-12 wrap-flex" style="margin-top: 24px">
                <button type="button" class="btn btn-ghost" @click="step = 1"><UiIcon name="arrow-left" :size="15" /> Treatment</button>
                <button type="button" class="btn btn-primary" @click="goToStep(3)">Choose a date &amp; time <UiIcon name="arrow-right" :size="15" /></button>
              </div>
            </section>

            <!-- Step 3: date & time -->
            <section v-else-if="step === 3" class="booking-panel" aria-labelledby="step-time-title">
              <h2 id="step-time-title">Pick a date and time</h2>
              <p>{{ selectedService?.name }} with {{ staffChoice === 'any' ? 'any available practitioner' : staffOptions.find((m) => m.id === staffChoice)?.displayName }}. Times are shown in Bangkok time.</p>

              <div class="date-strip" role="group" aria-label="Choose a date">
                <button
                  v-for="date in dates"
                  :key="date"
                  type="button"
                  class="date-pill"
                  :class="{ active: selectedDate === date }"
                  :aria-pressed="selectedDate === date"
                  @click="selectedDate = date"
                >
                  <small>{{ fmt.formatWeekday(`${date}T12:00:00+07:00`) }}</small>
                  <strong>{{ date.slice(8, 10) }}</strong>
                  <small>{{ fmt.formatDateShort(`${date}T12:00:00+07:00`).split(' ')[1] }}</small>
                </button>
              </div>

              <div v-if="availabilityLoading" class="loading-block"><span class="spinner" /> Finding available times…</div>
              <div v-else-if="availabilityError" class="form-error" role="alert">
                <span>{{ availabilityError }} <button type="button" class="btn-link" style="min-height: 0" @click="loadAvailability">Try again</button></span>
              </div>
              <div v-else-if="times.length === 0" class="empty-state compact panel">
                <UiIcon name="calendar" :size="26" />
                <h3>No times on this day.</h3>
                <p>Try another date or choose "Any available practitioner" for more options.</p>
              </div>
              <div v-else>
                <div class="slot-list" role="radiogroup" aria-label="Available times">
                  <button
                    v-for="group in times"
                    :key="group.time"
                    type="button"
                    role="radio"
                    class="slot-btn"
                    :class="{ active: selectedGroupKey === group.time }"
                    :aria-checked="selectedGroupKey === group.time"
                    @click="pickTime(group.time, group.slots)"
                  >
                    {{ group.time }}
                    <span v-if="staffChoice === 'any' && group.slots.length === 1" style="font-size: 11px; opacity: 0.7"> · {{ group.slots[0]?.staffName?.split(' ')[0] }}</span>
                  </button>
                </div>
                <p v-if="selectedSlot" class="hint" style="margin-top: 12px">
                  {{ fmt.formatWeekday(selectedSlot.startAt) }} {{ fmt.formatDate(selectedSlot.startAt) }} · {{ selectedSlot.localStart }}–{{ selectedSlot.localEnd }} with {{ selectedSlot.staffName }} ({{ selectedSlot.staffTitle }})
                </p>
              </div>

              <div class="flex between gap-12 wrap-flex" style="margin-top: 24px">
                <button type="button" class="btn btn-ghost" @click="step = 2"><UiIcon name="arrow-left" :size="15" /> Practitioner</button>
                <button type="button" class="btn btn-primary" :disabled="!selectedSlot" @click="goToStep(4)">Review &amp; confirm <UiIcon name="arrow-right" :size="15" /></button>
              </div>
            </section>

            <!-- Step 4: review & hold -->
            <section v-else class="booking-panel" aria-labelledby="step-review-title">
              <h2 id="step-review-title">{{ hold ? 'Confirm your appointment' : 'Review your booking' }}</h2>
              <p>{{ hold ? 'Your time is held. Confirm the appointment and then submit the sandbox deposit to lock it in.' : 'Check the details, add a coupon if you have one, and hold your time for 10 minutes.' }}</p>

              <div v-if="selectedService" class="subpanel">
                <div class="order-item-row" style="border: 0; padding: 0">
                  <img :src="selectedService.imageUrl || '/images/services/facial.jpg'" :alt="selectedService.name" width="56" height="64" />
                  <div class="oi-main">
                    <strong>{{ selectedService.name }}</strong>
                    <span>{{ fmt.formatWeekday(selectedSlot?.startAt) }} {{ fmt.formatDate(selectedSlot?.startAt) }} · {{ selectedTimeLabel }} · with {{ effectiveStaffName }}</span>
                    <span>{{ selectedService.durationMinutes }} minutes · {{ selectedService.categoryName }}</span>
                  </div>
                  <div class="oi-total">{{ fmt.minorToTHB(selectedService.priceMinor) }}</div>
                </div>
              </div>

              <div class="form-stack" style="margin-top: 18px">
                <div v-if="!hold" class="field">
                  <label class="label" for="booking-coupon">Coupon code <span class="muted">(optional)</span></label>
                  <div class="flex gap-8 wrap-flex">
                    <input id="booking-coupon" v-model="couponDraft" class="input" style="flex: 1; min-width: 160px; text-transform: uppercase" type="text" placeholder="e.g. SERENITY200" maxlength="40" autocomplete="off" />
                    <button type="button" class="btn btn-outline btn-sm" :disabled="quoteLoading || !couponDraft.trim()" @click="applyCoupon">Apply</button>
                  </div>
                  <p v-if="quote?.couponError" class="error-text" role="alert">{{ quote.couponError }}</p>
                  <p v-else-if="quote?.coupon" class="form-success" style="margin-top: 4px">
                    <UiIcon name="check" :size="15" style="flex-shrink: 0; margin-top: 2px" /> {{ quote.coupon.code }} applied — you save {{ fmt.minorToTHB(quote.coupon.discountMinor) }}.
                    <button type="button" class="btn-link" style="min-height: 0; margin-left: 4px; font-size: 12px" @click="removeCoupon">Remove</button>
                  </p>
                  <p v-else class="hint">Service coupons such as <strong>SERENITY200</strong> work on bookings over ฿1,500.</p>
                </div>

                <template v-if="!hold">
                  <div class="field">
                    <label class="label" for="booking-notes">Notes for your practitioner <span class="muted">(optional)</span></label>
                    <textarea id="booking-notes" v-model="notes" class="textarea" rows="3" maxlength="500" placeholder="Allergies, pregnancy, skin concerns or anything that helps us prepare." />
                  </div>
                  <fieldset style="border: 0; padding: 0; margin: 0">
                    <legend class="label" style="margin-bottom: 8px">How would you like to pay (sandbox)?</legend>
                    <div class="choice-grid">
                      <label class="choice-card" :class="{ active: paymentMethod === 'BANK_TRANSFER' }">
                        <input v-model="paymentMethod" type="radio" name="booking-payment" value="BANK_TRANSFER" />
                        <span><strong>Bank transfer (demo)</strong><span>Upload a sample slip after confirming.</span></span>
                      </label>
                      <label class="choice-card" :class="{ active: paymentMethod === 'PROMPTPAY_QR' }">
                        <input v-model="paymentMethod" type="radio" name="booking-payment" value="PROMPTPAY_QR" />
                        <span><strong>PromptPay QR (demo)</strong><span>A sandbox QR — not payable by a bank app.</span></span>
                      </label>
                      <label class="choice-card" :class="{ active: paymentMethod === 'SANDBOX_CARD' }">
                        <input v-model="paymentMethod" type="radio" name="booking-payment" value="SANDBOX_CARD" />
                        <span><strong>Sandbox card</strong><span>No card, no charge — submit for review.</span></span>
                      </label>
                    </div>
                  </fieldset>
                </template>

                <div v-if="bookingError" class="form-error" role="alert">
                  <UiIcon name="alert" :size="17" style="flex-shrink: 0; margin-top: 2px" />
                  <span>{{ bookingError }} <button v-if="!hold" type="button" class="btn-link" style="min-height: 0" @click="backToTimes">Choose another time</button></span>
                </div>

                <template v-if="hold">
                  <div v-if="holdExpired" class="notice danger">
                    <UiIcon name="clock" :size="17" style="flex-shrink: 0; margin-top: 2px" />
                    <span><strong>Your hold has expired.</strong> The slot has been released. Please choose a time again.</span>
                  </div>
                  <div v-else class="notice info">
                    <UiIcon name="clock" :size="17" style="flex-shrink: 0; margin-top: 2px" />
                    <span><strong>Time held for you.</strong> Complete confirmation within <strong>{{ countdownLabel }}</strong>. After confirming, submit the demo deposit from your appointment page.</span>
                  </div>
                  <div v-if="quote" class="payment-meta" style="margin-bottom: 0">
                    <div><span>Treatment price</span><strong>{{ fmt.minorToTHB(quote.priceMinor) }}</strong></div>
                    <div><span>Discount</span><strong>{{ quote.discountMinor > 0 ? `−${fmt.minorToTHB(quote.discountMinor)}` : '—' }}</strong></div>
                    <div><span>Total treatment value</span><strong>{{ fmt.minorToTHB(quote.totalMinor) }}</strong></div>
                    <div><span>Payable now (sandbox)</span><strong>{{ fmt.minorToTHB(quote.payableNowMinor) }}</strong></div>
                  </div>
                </template>
              </div>

              <div class="flex between gap-12 wrap-flex" style="margin-top: 24px">
                <button type="button" class="btn btn-ghost" @click="backToTimes"><UiIcon name="arrow-left" :size="15" /> Change time</button>
                <button v-if="!hold" type="button" class="btn btn-primary btn-lg" :disabled="holding || quoteLoading || !quote" @click="createHold">
                  <span v-if="holding" class="spinner light" style="width: 15px; height: 15px" />
                  {{ holding ? 'Holding your time…' : 'Hold this time' }}
                </button>
                <button v-else type="button" class="btn btn-primary btn-lg" :disabled="confirming || holdExpired" @click="confirmAppointment">
                  <span v-if="confirming" class="spinner light" style="width: 15px; height: 15px" />
                  {{ confirming ? 'Confirming…' : holdExpired ? 'Hold expired' : 'Confirm appointment' }}
                </button>
              </div>
            </section>
          </div>

          <aside class="booking-summary panel panel-pad" aria-label="Booking summary">
            <div class="booking-summary-media">
              <img :src="selectedService?.imageUrl || serviceDetail?.imageUrl || '/images/site/booking.jpg'" :alt="selectedService?.name || 'SEREIN studio'" width="600" height="375" />
            </div>
            <span class="eyebrow no-rule">{{ selectedService?.categoryName || 'Your visit' }}</span>
            <h3>{{ selectedService?.name || 'Choose a treatment to begin' }}</h3>
            <p class="muted" style="font-size: 13px">{{ selectedService ? `${selectedService.durationMinutes} minutes · ${selectedService.bufferMinutes} min reset` : 'Our treatment menu is ready when you are.' }}</p>
            <ul class="booking-summary-list">
              <li><span>Practitioner</span><span>{{ selectedService ? effectiveStaffName : '—' }}</span></li>
              <li><span>Date</span><span>{{ selectedSlot ? fmt.formatDate(selectedSlot.startAt) : '—' }}</span></li>
              <li><span>Time</span><span>{{ selectedService && selectedSlot ? selectedTimeLabel : '—' }}</span></li>
              <li><span>Price</span><span>{{ selectedService ? fmt.minorToTHB(selectedService.priceMinor) : '—' }}</span></li>
              <li v-if="quote"><span>Payable now</span><span>{{ fmt.minorToTHB(quote.payableNowMinor) }}</span></li>
            </ul>
            <p v-if="selectedService" class="hint">{{ depositHint || (selectedService.depositMinor > 0 ? `A ${fmt.minorToTHB(selectedService.depositMinor)} deposit reserves your time; the balance is paid at the studio.` : 'Full payment is made online for this treatment.') }}</p>
            <div class="sandbox-banner" style="margin: 16px 0 0">
              <UiIcon name="alert" :size="16" style="flex-shrink: 0; margin-top: 2px" />
              <span><strong>Sandbox payments.</strong> Deposits are approved or rejected by staff after you upload a sample slip. Nothing is charged.</span>
            </div>
            <p v-if="auth.user.value" class="hint" style="margin-top: 12px">Booking as {{ auth.user.value.fullName }} · {{ auth.user.value.email }}</p>
            <p class="hint" style="margin-top: 8px">Need help? {{ business?.email ?? 'hello@serein.example' }} · {{ business?.phone ?? '+66 00 000 0000' }}</p>
          </aside>
        </div>
      </div>
    </section>
  </div>
</template>
