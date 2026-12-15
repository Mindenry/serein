<script setup lang="ts">
import type { PaymentSummary } from '@serein/types';

const props = defineProps<{ open: boolean; paymentId: string | null }>();
const emit = defineEmits<{ close: []; changed: [] }>();

interface PaymentDetail extends PaymentSummary {
  customerName?: string;
  customerEmail?: string;
  refunds?: Array<{ id: string; amount: string; amountMinor: number; reason: string; status: string; createdAt: string; processedAt: string | null }>;
  auditLogs?: Array<{ id: string; action: string; fromStatus: string | null; toStatus: string | null; actorId: string | null; metadata: Record<string, unknown> | null; createdAt: string }>;
}

const api = useApi();
const fmt = useFormat();
const toast = useToast();
const confirmDialog = useConfirm();

const payment = ref<PaymentDetail | null>(null);
const loading = ref(false);
const loadError = ref('');
const actionError = ref('');
const busy = ref(false);

const rejectOpen = ref(false);
const rejectReason = ref('');
const refundOpen = ref(false);
const refundAmount = ref('');
const refundReason = ref('');

const remainingMinor = computed(() => {
  if (!payment.value) return 0;
  return Math.max(0, payment.value.amountMinor - (payment.value.refundedAmountMinor ?? 0));
});
const slipIsPdf = computed(() => Boolean(payment.value?.slipOriginalName?.toLowerCase().endsWith('.pdf')));
const canReview = computed(() => payment.value?.status === 'SUBMITTED');
const canRefund = computed(() => ['APPROVED', 'PARTIALLY_REFUNDED'].includes(payment.value?.status ?? '') && remainingMinor.value > 0);

async function load(): Promise<void> {
  if (!props.paymentId) return;
  loading.value = true;
  loadError.value = '';
  actionError.value = '';
  try {
    payment.value = await api.get<PaymentDetail>(`/admin/payments/${props.paymentId}`);
  } catch (error) {
    payment.value = null;
    loadError.value = error instanceof Error ? error.message : 'Could not load this payment.';
  } finally {
    loading.value = false;
  }
}

watch(
  () => [props.open, props.paymentId],
  ([open]) => {
    if (open) {
      rejectOpen.value = false;
      refundOpen.value = false;
      void load();
    }
  },
  { immediate: true },
);

async function approve(): Promise<void> {
  if (!payment.value || busy.value) return;
  const effect = payment.value.orderId ? 'the linked order will become PAID and reserved stock will be committed' : 'the linked appointment will be CONFIRMED';
  const ok = await confirmDialog.confirm({
    title: `Approve ${payment.value.paymentNumber}?`,
    message: `Confirm that you reviewed the submitted slip/reference for ${fmt.minorToTHB(payment.value.amountMinor)}. In this sandbox this records the payment as received and ${effect}. This cannot be undone.`,
    confirmLabel: 'Approve payment',
  });
  if (!ok) return;
  busy.value = true;
  actionError.value = '';
  try {
    payment.value = await api.post<PaymentDetail>(`/admin/payments/${payment.value.id}/approve`);
    toast.success('Payment approved', `${payment.value.paymentNumber} is now approved.`);
    emit('changed');
  } catch (error) {
    actionError.value = error instanceof Error ? error.message : 'Could not approve the payment.';
    await load();
  } finally {
    busy.value = false;
  }
}

async function reject(): Promise<void> {
  if (!payment.value || busy.value) return;
  if (rejectReason.value.trim().length < 3) {
    actionError.value = 'Enter a short reason (at least 3 characters) so the customer knows what to fix.';
    return;
  }
  busy.value = true;
  actionError.value = '';
  try {
    payment.value = await api.post<PaymentDetail>(`/admin/payments/${payment.value.id}/reject`, { reason: rejectReason.value.trim() });
    rejectOpen.value = false;
    rejectReason.value = '';
    toast.success('Payment rejected', 'The customer can correct and resubmit the slip.');
    emit('changed');
  } catch (error) {
    actionError.value = error instanceof Error ? error.message : 'Could not reject the payment.';
  } finally {
    busy.value = false;
  }
}

function openRefund(): void {
  if (!payment.value) return;
  refundAmount.value = (remainingMinor.value / 100).toFixed(2);
  refundReason.value = '';
  actionError.value = '';
  refundOpen.value = true;
}

async function refund(): Promise<void> {
  if (!payment.value || busy.value) return;
  if (refundReason.value.trim().length < 3) {
    actionError.value = 'Enter a refund reason (at least 3 characters).';
    return;
  }
  const cleanAmount = refundAmount.value.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(cleanAmount) || Math.round(Number(cleanAmount) * 100) <= 0) {
    actionError.value = 'Enter a valid refund amount greater than zero, with up to two decimals.';
    return;
  }
  const amountMinor = Math.round(Number(cleanAmount) * 100);
  const full = amountMinor >= remainingMinor.value;
  const ok = await confirmDialog.confirm({
    title: full ? 'Record full refund?' : 'Record partial refund?',
    message: `A sandbox refund of ${fmt.minorToTHB(amountMinor)} will be recorded for ${payment.value.paymentNumber}. ${full ? 'The payment and linked order will be marked refunded, any appointment will be cancelled, and loyalty points may be reversed.' : 'The remaining paid amount stays active.'} No real money moves in this demo.`,
    confirmLabel: `Record ${fmt.minorToTHB(amountMinor)} refund`,
    tone: 'danger',
  });
  if (!ok) return;
  busy.value = true;
  actionError.value = '';
  try {
    payment.value = await api.post<PaymentDetail>(`/admin/payments/${payment.value.id}/refund`, { amount: cleanAmount, reason: refundReason.value.trim() });
    refundOpen.value = false;
    toast.success('Refund recorded', `${fmt.minorToTHB(amountMinor)} sandbox refund saved.`);
    emit('changed');
  } catch (error) {
    actionError.value = error instanceof Error ? error.message : 'Could not record the refund.';
  } finally {
    busy.value = false;
  }
}

function auditSummary(log: { action: string; metadata: Record<string, unknown> | null }): string {
  const meta = log.metadata ?? {};
  if (log.action === 'CREATED') return `Method ${String(meta.method ?? '—')}`;
  if (log.action === 'SUBMITTED') return meta.transferReference ? `Transfer ref ${String(meta.transferReference)}` : 'Slip submitted';
  if (log.action === 'REJECTED') return meta.reason ? String(meta.reason) : 'Rejected';
  if (log.action === 'REFUNDED' || log.action === 'PARTIALLY_REFUNDED') return meta.reason ? String(meta.reason) : 'Refund recorded';
  if (log.action === 'APPROVED') return meta.note ? String(meta.note) : 'Approved after review';
  return '';
}
</script>

<template>
  <ModalShell :open="open" :title="payment ? `Payment ${payment.paymentNumber}` : 'Payment'" :subtitle="payment ? `${fmt.statusLabel(payment.purpose)} · ${fmt.statusLabel(payment.method)} · DEMO / SANDBOX` : undefined" size="xl" @close="emit('close')">
    <div v-if="loading && !payment" class="loading-block"><span class="spinner" /> Loading payment…</div>
    <div v-else-if="loadError" class="empty-state compact">
      <h3 style="font-size: 22px">Could not load this payment.</h3>
      <p>{{ loadError }}</p>
      <button type="button" class="btn btn-primary btn-sm" @click="load">Try again</button>
    </div>
    <template v-else-if="payment">
      <div class="drawer-summary">
        <div><span>Amount</span><strong>{{ fmt.minorToTHB(payment.amountMinor) }}</strong></div>
        <div><span>Refunded</span><strong>{{ fmt.minorToTHB(payment.refundedAmountMinor ?? 0) }}</strong></div>
        <div><span>Status</span><strong style="font-family: var(--sans); font-size: 14px; font-weight: 600; line-height: 1.5">{{ fmt.statusLabel(payment.status) }}</strong></div>
      </div>

      <div class="sandbox-banner">
        <UiIcon name="alert" :size="17" style="flex-shrink: 0; margin-top: 1px" />
        <span><strong>DEMO / SANDBOX payment.</strong> Only approve after reviewing the submitted slip or reference. Approving records a real state change in the demo database (order paid / appointment confirmed) but moves no money.</span>
      </div>

      <p v-if="actionError" class="form-error" role="alert" style="margin-bottom: 14px">{{ actionError }}</p>

      <div class="admin-grid-2 even">
        <div>
          <dl class="detail-list">
            <div><dt>Customer</dt><dd>{{ payment.customerName || '—' }}<br /><span class="muted">{{ payment.customerEmail }}</span></dd></div>
            <div><dt>Linked record</dt><dd>{{ payment.orderNumber ? `Order ${payment.orderNumber}` : payment.appointmentNumber ? `Appointment ${payment.appointmentNumber}` : '—' }}</dd></div>
            <div><dt>Reference</dt><dd class="mono">{{ payment.reference }}</dd></div>
            <div><dt>Transfer / slip reference</dt><dd class="mono">{{ payment.transferReference || '—' }}</dd></div>
            <div><dt>Submitted</dt><dd>{{ fmt.formatDateTime(payment.submittedAt) }}</dd></div>
            <div><dt>Reviewed</dt><dd>{{ fmt.formatDateTime(payment.reviewedAt) }}</dd></div>
            <div><dt>Paid at</dt><dd>{{ fmt.formatDateTime(payment.paidAt) }}</dd></div>
            <div><dt>Provider</dt><dd>{{ payment.provider }} (sandbox · DEMO)</dd></div>
          </dl>
          <p v-if="payment.rejectionReason" class="notice danger" style="margin-top: 14px; font-size: 12.5px">
            <UiIcon name="alert" :size="16" style="flex-shrink: 0; margin-top: 1px" />
            <span><strong>Last rejection:</strong> {{ payment.rejectionReason }}</span>
          </p>

          <div class="flex gap-8 wrap-flex" style="margin-top: 18px">
            <template v-if="canReview">
              <button type="button" class="btn btn-primary btn-sm" :disabled="busy" @click="approve"><UiIcon name="check" :size="15" /> Approve payment</button>
              <button type="button" class="btn btn-outline btn-sm" style="color: var(--danger); border-color: var(--danger)" :disabled="busy" @click="rejectOpen = !rejectOpen; refundOpen = false">Reject…</button>
            </template>
            <button v-if="canRefund" type="button" class="btn btn-outline btn-sm" :disabled="busy" @click="openRefund"><UiIcon name="refresh" :size="15" /> Record refund…</button>
            <span v-if="!canReview && !canRefund" class="hint">No further actions are available for this payment.</span>
          </div>

          <div v-if="rejectOpen && canReview" class="subpanel" style="margin-top: 14px">
            <h3>Reject this payment</h3>
            <div class="field">
              <label class="label" for="reject-reason">Reason shown to the customer <span class="req">*</span></label>
              <textarea id="reject-reason" v-model="rejectReason" class="textarea" rows="3" maxlength="500" placeholder="e.g. Slip is unreadable, amount does not match, reference already used." />
            </div>
            <div class="flex gap-8" style="margin-top: 10px">
              <button type="button" class="btn btn-danger btn-sm" :disabled="busy" @click="reject">{{ busy ? 'Rejecting…' : 'Confirm rejection' }}</button>
              <button type="button" class="btn btn-ghost btn-sm" @click="rejectOpen = false">Cancel</button>
            </div>
          </div>

          <div v-if="refundOpen && canRefund" class="subpanel" style="margin-top: 14px">
            <h3>Record a sandbox refund</h3>
            <div class="form-grid">
              <div class="field">
                <label class="label" for="refund-amount">Refund amount (THB) <span class="req">*</span></label>
                <input id="refund-amount" v-model="refundAmount" class="input" type="text" inputmode="decimal" />
                <span class="hint">Refundable remaining: {{ fmt.minorToTHB(remainingMinor) }}</span>
              </div>
              <div class="field">
                <label class="label" for="refund-reason">Reason <span class="req">*</span></label>
                <input id="refund-reason" v-model="refundReason" class="input" type="text" maxlength="500" placeholder="e.g. Order cancelled before dispatch" />
              </div>
            </div>
            <div class="flex gap-8" style="margin-top: 10px">
              <button type="button" class="btn btn-danger btn-sm" :disabled="busy" @click="refund">{{ busy ? 'Recording…' : 'Refund…' }}</button>
              <button type="button" class="btn btn-ghost btn-sm" @click="refundOpen = false">Cancel</button>
            </div>
          </div>
        </div>

        <div>
          <h4 style="font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); margin-bottom: 6px">Submitted slip</h4>
          <div v-if="payment.slipUrl" class="slip-preview">
            <iframe v-if="slipIsPdf" :src="payment.slipUrl" title="Payment slip PDF" />
            <img v-else :src="payment.slipUrl" alt="Uploaded payment slip" />
          </div>
          <div v-else class="slip-preview slip-preview-empty">
            No slip file is attached to this payment{{ payment.transferReference ? ` — submitted with reference ${payment.transferReference}` : '' }}.
          </div>
          <a v-if="payment.slipUrl" :href="payment.slipUrl" target="_blank" rel="noopener" class="btn-link" style="margin-top: 8px; font-size: 12.5px"><UiIcon name="external" :size="14" /> Open slip in a new tab</a>

          <h4 style="font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); margin: 20px 0 6px">Refunds</h4>
          <div v-if="!payment.refunds || payment.refunds.length === 0" class="hint">No refunds recorded.</div>
          <div v-else class="mini-list">
            <div v-for="refundItem in payment.refunds" :key="refundItem.id" class="mini-list-item">
              <div class="mini-main">
                <strong>{{ fmt.minorToTHB(refundItem.amountMinor) }} · {{ refundItem.status }}</strong>
                <span>{{ refundItem.reason }} · {{ fmt.formatDateTime(refundItem.processedAt ?? refundItem.createdAt) }}</span>
              </div>
            </div>
          </div>

          <h4 style="font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); margin: 20px 0 6px">Payment audit log</h4>
          <div v-if="!payment.auditLogs || payment.auditLogs.length === 0" class="hint">No audit entries.</div>
          <div v-else class="mini-list">
            <div v-for="log in payment.auditLogs" :key="log.id" class="mini-list-item">
              <div class="mini-main">
                <strong>{{ fmt.statusLabel(log.toStatus) || log.action }} <span class="muted" style="font-weight: 400">· {{ log.action }}</span></strong>
                <span>{{ fmt.formatDateTime(log.createdAt) }}{{ auditSummary(log) ? ` · ${auditSummary(log)}` : '' }}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </template>
  </ModalShell>
</template>
