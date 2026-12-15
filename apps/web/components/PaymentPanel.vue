<script setup lang="ts">
import type { PaymentSummary } from '@serein/types';

const props = defineProps<{ payment: PaymentSummary; businessHref?: string }>();
const emit = defineEmits<{ updated: [payment: PaymentSummary] }>();

const api = useApi();
const fmt = useFormat();
const toast = useToast();
const { data: business } = await useSiteBusiness();

const transferReference = ref('');
const note = ref('');
const file = ref<File | null>(null);
const fileError = ref('');
const error = ref('');
const submitting = ref(false);
const fileInput = ref<HTMLInputElement | null>(null);

const canSubmit = computed(() => ['PENDING', 'REJECTED'].includes(props.payment.status));
const needsSlip = computed(() => props.payment.method !== 'SANDBOX_CARD');
const settings = computed(() => business.value?.settings ?? {});
const uid = computed(() => `pay-${props.payment.id}`);

watch(
  () => props.payment.id,
  () => {
    transferReference.value = '';
    note.value = '';
    file.value = null;
    fileError.value = '';
    error.value = '';
  },
);

function onFileChange(event: Event): void {
  const input = event.target as HTMLInputElement;
  const selected = input.files?.[0] ?? null;
  fileError.value = '';
  if (!selected) {
    file.value = null;
    return;
  }
  const allowed = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'];
  if (!allowed.includes(selected.type)) {
    fileError.value = 'Only PNG, JPEG, WebP or PDF files are accepted.';
    file.value = null;
    input.value = '';
    return;
  }
  if (selected.size > 5 * 1024 * 1024) {
    fileError.value = 'The slip must be 4 MB or smaller.';
    file.value = null;
    input.value = '';
    return;
  }
  file.value = selected;
}

function clearFile(): void {
  file.value = null;
  fileError.value = '';
  if (fileInput.value) fileInput.value.value = '';
}

async function submit(): Promise<void> {
  error.value = '';
  const reference = transferReference.value.trim();
  if (needsSlip.value && !file.value) {
    fileError.value = 'Upload a payment slip image or PDF.';
    return;
  }
  if (needsSlip.value && reference.length < 4) {
    error.value = 'Enter the transfer or slip reference (at least 4 characters).';
    return;
  }
  submitting.value = true;
  try {
    const form = new FormData();
    if (file.value) form.append('slip', file.value);
    if (reference) form.append('transferReference', reference);
    if (note.value.trim()) form.append('note', note.value.trim());
    const updated = await api.post<PaymentSummary>(`/me/payments/${props.payment.id}/submit`, form);
    toast.success('Payment submitted', 'A staff member will review your slip shortly.');
    emit('updated', updated);
    clearFile();
    transferReference.value = '';
    note.value = '';
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Could not submit the payment. Please try again.';
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <section class="payment-panel" :aria-label="`Payment ${payment.paymentNumber}`">
    <div class="payment-panel-head">
      <div>
        <h3>{{ fmt.statusLabel(payment.purpose) }} payment</h3>
        <p class="mono">{{ payment.paymentNumber }} · {{ fmt.statusLabel(payment.method) }}</p>
      </div>
      <StatusBadge :status="payment.status" />
    </div>
    <div class="payment-panel-body">
      <div class="sandbox-banner" role="note">
        <UiIcon name="alert" :size="17" style="flex-shrink: 0; margin-top: 1px" />
        <span><strong>DEMO / SANDBOX.</strong> No real money changes hands. Submitting a sample slip records a demo payment that staff approve or reject.</span>
      </div>

      <div v-if="canSubmit" class="stack-md">
        <p v-if="payment.status === 'REJECTED'" class="notice danger" role="alert">
          <UiIcon name="alert" :size="17" style="flex-shrink: 0; margin-top: 2px" />
          <span><strong>Previous slip rejected.</strong> {{ payment.rejectionReason || 'Please upload a corrected slip.' }} You can resubmit below.</span>
        </p>

        <p class="payment-instructions">
          <template v-if="payment.method === 'PROMPTPAY_QR'">
            Scan the demo PromptPay QR below (it cannot be paid by a banking app), then upload a sample slip and enter its reference so staff can match it.
          </template>
          <template v-else-if="payment.method === 'BANK_TRANSFER'">
            {{ settings.bankTransferInstructions }}
          </template>
          <template v-else>
            This is a sandbox card payment. Nothing is charged. Submit it for staff review; no slip is required.
          </template>
        </p>

        <div class="payment-meta">
          <div>
            <span>Amount due</span>
            <strong>{{ fmt.minorToTHB(payment.amountMinor) }}</strong>
          </div>
          <div>
            <span>Payment reference</span>
            <strong class="mono">{{ payment.reference }}</strong>
          </div>
          <template v-if="payment.method === 'BANK_TRANSFER'">
            <div>
              <span>Bank</span>
              <strong>{{ settings.bankName || 'Bangkok Bank (Demo)' }}</strong>
            </div>
            <div>
              <span>Account name / number</span>
              <strong>{{ settings.bankAccountName || 'SEREIN Studio (Demo)' }} · {{ settings.bankAccountNumber || '000-0-00000-0' }}</strong>
            </div>
          </template>
        </div>

        <div v-if="payment.method === 'PROMPTPAY_QR' && payment.qrDataUrl" class="qr-box">
          <img :src="payment.qrDataUrl" alt="Demo PromptPay QR code — sandbox only" width="148" height="148" />
          <div>
            <span class="badge warning">Demo QR · not payable</span>
            <p style="margin-top: 8px">This code encodes sandbox data only. In a live deployment it would be replaced by a real PromptPay payload from the payment provider.</p>
          </div>
        </div>

        <form class="form-stack" novalidate @submit.prevent="submit">
          <div class="field">
            <label class="label" :for="`${uid}-ref`">
              Transfer / slip reference <span v-if="needsSlip" class="req">*</span>
            </label>
            <input
              :id="`${uid}-ref`"
              v-model="transferReference"
              class="input"
              type="text"
              autocomplete="off"
              placeholder="e.g. DEMO-00012345"
              :required="needsSlip"
              maxlength="80"
            />
            <span class="hint">Must be unique across all payments. Each reference can only be submitted once.</span>
          </div>
          <div v-if="needsSlip" class="field">
            <label class="label" :for="`${uid}-file`">Payment slip <span class="req">*</span></label>
            <input
              :id="`${uid}-file`"
              ref="fileInput"
              class="input"
              type="file"
              accept="image/png,image/jpeg,image/webp,application/pdf"
              :aria-invalid="Boolean(fileError)"
              aria-describedby="slip-hint"
              @change="onFileChange"
            />
            <span id="slip-hint" class="hint">
              PNG, JPEG, WebP or PDF · up to 4 MB. Need one? <a href="/images/demo/sample-slip.png" download class="btn-link" style="display: inline; min-height: 0">Download a sample slip</a>.
            </span>
            <span v-if="fileError" class="error-text" role="alert">{{ fileError }}</span>
            <div v-if="file" class="file-chip">
              <UiIcon name="check" :size="14" />
              <span class="truncate">{{ file.name }}</span>
              <button type="button" class="btn-link" style="min-height: 0" @click="clearFile">Remove</button>
            </div>
          </div>
          <div class="field">
            <label class="label" :for="`${uid}-note`">Note for the team <span class="muted">(optional)</span></label>
            <input :id="`${uid}-note`" v-model="note" class="input" type="text" maxlength="300" placeholder="Anything we should know about this payment?" />
          </div>
          <p v-if="error" class="form-error" role="alert">{{ error }}</p>
          <div class="payment-actions">
            <button type="submit" class="btn btn-primary" :disabled="submitting">
              <span v-if="submitting" class="spinner light" style="width: 15px; height: 15px" />
              {{ submitting ? 'Submitting…' : payment.status === 'REJECTED' ? 'Resubmit for review' : 'Submit for review' }}
            </button>
            <span class="hint">Nothing is marked paid until a staff member approves your slip.</span>
          </div>
        </form>
      </div>

      <template v-else>
        <p v-if="payment.status === 'SUBMITTED'" class="notice info">
          <UiIcon name="clock" :size="17" style="flex-shrink: 0; margin-top: 2px" />
          <span><strong>Awaiting staff review.</strong> Submitted {{ fmt.formatDateTime(payment.submittedAt) }}. This page will show the decision once staff approve or reject your slip.</span>
        </p>
        <p v-else-if="payment.status === 'APPROVED'" class="notice success">
          <UiIcon name="check" :size="17" style="flex-shrink: 0; margin-top: 2px" />
          <span><strong>Payment approved.</strong> {{ fmt.minorToTHB(payment.amountMinor) }} was verified by staff on {{ fmt.formatDateTime(payment.paidAt) }} (sandbox).</span>
        </p>
        <p v-else-if="payment.status === 'PARTIALLY_REFUNDED' || payment.status === 'REFUNDED'" class="notice">
          <UiIcon name="info" :size="17" style="flex-shrink: 0; margin-top: 2px" />
          <span>
            <strong>{{ fmt.statusLabel(payment.status) }}.</strong>
            {{ payment.refundedAmountMinor !== undefined ? `${fmt.minorToTHB(payment.refundedAmountMinor)} has been refunded (sandbox).` : 'A refund has been recorded (sandbox).' }}
          </span>
        </p>
        <div class="payment-meta" style="margin-top: 14px">
          <div>
            <span>Amount</span>
            <strong>{{ fmt.minorToTHB(payment.amountMinor) }}</strong>
          </div>
          <div>
            <span>Reference</span>
            <strong class="mono">{{ payment.transferReference || payment.reference }}</strong>
          </div>
          <div v-if="payment.submittedAt">
            <span>Submitted</span>
            <strong>{{ fmt.formatDateTime(payment.submittedAt) }}</strong>
          </div>
          <div v-if="payment.reviewedAt">
            <span>Reviewed</span>
            <strong>{{ fmt.formatDateTime(payment.reviewedAt) }}</strong>
          </div>
        </div>
        <div v-if="payment.slipUrl" class="payment-actions">
          <a :href="payment.slipUrl" target="_blank" rel="noopener" class="btn btn-outline btn-sm">
            <UiIcon name="eye" :size="15" /> View uploaded slip
          </a>
        </div>
      </template>
    </div>
  </section>
</template>

<style scoped>
.file-chip {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: 100%;
  padding: 6px 10px;
  border-radius: 7px;
  background: var(--success-bg);
  color: var(--success);
  font-size: 12.5px;
  align-self: flex-start;
}
</style>
