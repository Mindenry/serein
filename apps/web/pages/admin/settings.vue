<script setup lang="ts">
import type { Paginated } from '@serein/types';

definePageMeta({ layout: 'admin', middleware: 'admin' });

interface TestimonialRow {
  id: string;
  customerName: string;
  caption: string | null;
  quote: string;
  rating: number;
  isFeatured: boolean;
  isActive: boolean;
  sortOrder: number;
}
interface MessageRow {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  subject: string;
  message: string;
  status: 'NEW' | 'READ' | 'ARCHIVED';
  createdAt: string;
}

const api = useApi();
const fmt = useFormat();
const toast = useToast();
const confirmDialog = useConfirm();
const auth = useAuth();

const tab = ref<'settings' | 'testimonials' | 'messages'>('settings');
const canWriteSettings = computed(() => auth.can('settings:write'));

// Settings
const { data: settings, pending: settingsPending, error: settingsLoadError, refresh: refreshSettings } = await useAsyncData('admin:settings', () => api.get<Record<string, string | number>>('/admin/settings'));
const form = reactive<Record<string, string | number>>({});
const settingsSaving = ref(false);
const settingsSaveError = ref('');
const settingsSuccess = ref(false);

watch(
  settings,
  (value) => {
    if (!value) return;
    Object.keys(form).forEach((key) => delete form[key]);
    Object.assign(form, value);
  },
  { immediate: true },
);

const GROUPS: Array<{ title: string; description: string; fields: Array<{ key: string; label: string; type: 'number' | 'text' | 'textarea'; hint?: string; min?: number; max?: number; step?: number }> }> = [
  {
    title: 'Membership',
    description: 'Earning rate and expiry applied to points from completed orders.',
    fields: [
      { key: 'membershipEarnThbPerPoint', label: 'THB per 1 point', type: 'number', min: 1, step: 1, hint: 'Points = floor(order total in THB ÷ this value).' },
      { key: 'membershipExpireDays', label: 'Points expire after (days)', type: 'number', min: 1, max: 3650, step: 1 },
    ],
  },
  {
    title: 'Booking & payment windows',
    description: 'Holds and payment deadlines are calculated from these values on the server.',
    fields: [
      { key: 'bookingHoldMinutes', label: 'Booking hold (minutes)', type: 'number', min: 1, max: 10, step: 1, hint: 'Temporary slot reservation before an appointment is confirmed.' },
      { key: 'appointmentPaymentWindowMinutes', label: 'Deposit payment window (minutes)', type: 'number', min: 5, max: 240, step: 5, hint: 'Time to submit a deposit before a pending-payment appointment expires.' },
    ],
  },
  {
    title: 'Payment instructions (sandbox)',
    description: 'Shown to customers on the payment panel. All payments are clearly labelled DEMO / SANDBOX.',
    fields: [
      { key: 'bankName', label: 'Bank name (demo)', type: 'text' },
      { key: 'bankAccountName', label: 'Account name (demo)', type: 'text' },
      { key: 'bankAccountNumber', label: 'Account number (demo)', type: 'text' },
      { key: 'promptpayDisplayName', label: 'PromptPay display name (demo)', type: 'text' },
      { key: 'bankTransferInstructions', label: 'Bank transfer instructions', type: 'textarea' },
      { key: 'pickupInstructions', label: 'Store pickup instructions', type: 'textarea' },
    ],
  },
  {
    title: 'Shipping & storefront',
    description: 'Delivery pricing and public storefront messages.',
    fields: [
      { key: 'shippingFeeThb', label: 'Standard delivery fee (THB)', type: 'number', min: 0, step: 1 },
      { key: 'freeShippingThresholdThb', label: 'Free delivery threshold (THB)', type: 'number', min: 0, step: 10 },
      { key: 'defaultLowStockThreshold', label: 'Default low-stock threshold', type: 'number', min: 0, step: 1 },
      { key: 'storeHours', label: 'Opening hours text', type: 'text' },
      { key: 'announcement', label: 'Announcement bar', type: 'text', hint: 'Shown at the top of every page. Leave blank to hide.' },
    ],
  },
];

async function saveSettings(): Promise<void> {
  settingsSaveError.value = '';
  settingsSuccess.value = false;
  settingsSaving.value = true;
  try {
    const payload = Object.fromEntries(Object.entries(form).map(([key, value]) => [key, typeof value === 'number' || value === '' ? (value === '' ? '' : value) : String(value)]));
    // Number fields may arrive as strings from text inputs; the API accepts numeric strings.
    const updated = await api.patch<Record<string, string | number>>('/admin/settings', { settings: payload });
    settings.value = updated;
    settingsSuccess.value = true;
    toast.success('Settings saved', 'New rules apply to subsequent requests immediately.');
  } catch (err) {
    settingsSaveError.value = err instanceof Error ? err.message : 'Could not save settings.';
  } finally {
    settingsSaving.value = false;
  }
}

// Testimonials
const { data: testimonials, pending: testimonialsPending, error: testimonialsError, refresh: refreshTestimonials } = await useAsyncData('admin:testimonials', () => api.get<TestimonialRow[]>('/admin/testimonials'));
const testimonialOpen = ref(false);
const testimonialEditingId = ref<string | null>(null);
const testimonialSaving = ref(false);
const testimonialError = ref('');
const testimonialForm = reactive({ customerName: '', caption: '', quote: '', rating: 5, sortOrder: 0, isFeatured: true, isActive: true });

function openTestimonialCreate(): void {
  testimonialEditingId.value = null;
  testimonialError.value = '';
  Object.assign(testimonialForm, { customerName: '', caption: '', quote: '', rating: 5, sortOrder: (testimonials.value?.length ?? 0) + 1, isFeatured: true, isActive: true });
  testimonialOpen.value = true;
}
function openTestimonialEdit(row: TestimonialRow): void {
  testimonialEditingId.value = row.id;
  testimonialError.value = '';
  Object.assign(testimonialForm, { customerName: row.customerName, caption: row.caption ?? '', quote: row.quote, rating: row.rating, sortOrder: row.sortOrder, isFeatured: row.isFeatured, isActive: row.isActive });
  testimonialOpen.value = true;
}
async function saveTestimonial(): Promise<void> {
  testimonialError.value = '';
  if (testimonialForm.customerName.trim().length < 2) return void (testimonialError.value = 'Enter the reviewer name.');
  if (testimonialForm.quote.trim().length < 10) return void (testimonialError.value = 'The quote must be at least 10 characters.');
  testimonialSaving.value = true;
  try {
    const payload = { ...testimonialForm, customerName: testimonialForm.customerName.trim(), caption: testimonialForm.caption.trim(), quote: testimonialForm.quote.trim(), rating: Number(testimonialForm.rating), sortOrder: Number(testimonialForm.sortOrder) };
    if (testimonialEditingId.value) await api.patch(`/admin/testimonials/${testimonialEditingId.value}`, payload);
    else await api.post('/admin/testimonials', payload);
    testimonialOpen.value = false;
    toast.success(testimonialEditingId.value ? 'Testimonial updated' : 'Testimonial added');
    await refreshTestimonials();
  } catch (err) {
    testimonialError.value = err instanceof Error ? err.message : 'Could not save the testimonial.';
  } finally {
    testimonialSaving.value = false;
  }
}
async function deleteTestimonial(row: TestimonialRow): Promise<void> {
  const ok = await confirmDialog.confirm({ title: 'Delete this testimonial?', message: `“${row.quote.slice(0, 80)}…” by ${row.customerName} will be removed permanently.`, confirmLabel: 'Delete testimonial', tone: 'danger' });
  if (!ok) return;
  try {
    await api.del(`/admin/testimonials/${row.id}`);
    toast.success('Testimonial deleted');
    await refreshTestimonials();
  } catch (err) {
    toast.error('Could not delete the testimonial', err instanceof Error ? err.message : undefined);
  }
}

// Messages
const messageSearchInput = ref('');
const messageSearch = ref('');
const messageStatus = ref('');
const messagePage = ref(1);
const messageQuery = computed(() => ({ page: messagePage.value, limit: 10, search: messageSearch.value || undefined, status: messageStatus.value || undefined }));
const { data: messages, pending: messagesPending, error: messagesError, refresh: refreshMessages } = await useAsyncData(
  'admin:messages',
  () => api.get<Paginated<MessageRow>>('/admin/contact-messages', messageQuery.value),
  { watch: [messageQuery] },
);
watch(messageStatus, () => {
  messagePage.value = 1;
});
function submitMessageSearch(): void {
  messageSearch.value = messageSearchInput.value.trim();
  messagePage.value = 1;
}
const selectedMessage = ref<MessageRow | null>(null);
const messageOpen = ref(false);
const messageBusy = ref(false);

function openMessage(row: MessageRow): void {
  selectedMessage.value = row;
  messageOpen.value = true;
}
async function setMessageStatus(status: 'NEW' | 'READ' | 'ARCHIVED'): Promise<void> {
  if (!selectedMessage.value || messageBusy.value) return;
  messageBusy.value = true;
  try {
    await api.patch(`/admin/contact-messages/${selectedMessage.value.id}`, { status });
    selectedMessage.value = { ...selectedMessage.value, status };
    toast.success(`Message marked ${status.toLowerCase()}`);
    await refreshMessages();
  } catch (err) {
    toast.error('Could not update message', err instanceof Error ? err.message : undefined);
  } finally {
    messageBusy.value = false;
  }
}

useHead({ title: 'Settings' });
</script>

<template>
  <div>
    <div class="admin-page-head">
      <div>
        <h1>Settings &amp; content</h1>
        <p>Business rules, public instructions, homepage testimonials and contact inbox. Changes are validated on the server and written to the audit log.</p>
      </div>
    </div>

    <div class="admin-tabs" role="tablist" aria-label="Settings sections">
      <button type="button" role="tab" class="admin-tab" :class="{ active: tab === 'settings' }" :aria-selected="tab === 'settings'" @click="tab = 'settings'">Business settings</button>
      <button type="button" role="tab" class="admin-tab" :class="{ active: tab === 'testimonials' }" :aria-selected="tab === 'testimonials'" @click="tab = 'testimonials'">Testimonials</button>
      <button type="button" role="tab" class="admin-tab" :class="{ active: tab === 'messages' }" :aria-selected="tab === 'messages'" @click="tab = 'messages'">Contact inbox</button>
    </div>

    <!-- Settings -->
    <div v-if="tab === 'settings'">
      <div class="admin-card">
        <div class="admin-card-head">
          <div><h2>Business rules</h2><p>Applies to the single Sukhumvit studio. Values are stored per business for future branch support.</p></div>
          <button type="button" class="btn btn-outline btn-sm" :disabled="settingsPending" @click="refreshSettings()"><UiIcon name="refresh" :size="15" /> Reload</button>
        </div>
        <div v-if="settingsPending && !settings" class="loading-block"><span class="spinner" /> Loading settings…</div>
        <div v-else-if="settingsLoadError" class="admin-empty"><strong>Settings could not be loaded.</strong><p>{{ settingsLoadError.message }}</p></div>
        <form v-else class="admin-card-body form-stack" novalidate @submit.prevent="saveSettings">
          <p v-if="!canWriteSettings" class="notice"><UiIcon name="lock" :size="17" style="flex-shrink: 0; margin-top: 2px" /><span><strong>Read-only access.</strong> Your role can view settings but only an owner or super admin can change them.</span></p>
          <p v-if="settingsSaveError" class="form-error" role="alert">{{ settingsSaveError }}</p>
          <p v-if="settingsSuccess" class="form-success" role="status"><UiIcon name="check" :size="16" style="flex-shrink: 0; margin-top: 2px" /> Settings saved successfully.</p>
          <fieldset v-for="group in GROUPS" :key="group.title" style="border: 0; padding: 0; margin: 0">
            <legend class="serif" style="font-size: 24px; margin-bottom: 2px">{{ group.title }}</legend>
            <p class="hint" style="margin-bottom: 12px">{{ group.description }}</p>
            <div class="form-grid">
              <div v-for="field in group.fields" :key="field.key" class="field" :class="{ 'span-2': field.type === 'textarea' || field.key === 'bankTransferInstructions' || field.key === 'announcement' }">
                <label class="label" :for="`set-${field.key}`">{{ field.label }}</label>
                <textarea v-if="field.type === 'textarea'" :id="`set-${field.key}`" v-model="form[field.key]" class="textarea" rows="2" :disabled="!canWriteSettings" />
                <input v-else-if="field.type === 'number'" :id="`set-${field.key}`" v-model.number="form[field.key]" class="input" type="number" :min="field.min" :max="field.max" :step="field.step ?? 1" :disabled="!canWriteSettings" />
                <input v-else :id="`set-${field.key}`" v-model="form[field.key]" class="input" type="text" :disabled="!canWriteSettings" />
                <span v-if="field.hint" class="hint">{{ field.hint }}</span>
              </div>
            </div>
            <hr class="divider" style="margin-top: 20px" />
          </fieldset>
          <div v-if="canWriteSettings">
            <button type="submit" class="btn btn-primary" :disabled="settingsSaving">{{ settingsSaving ? 'Saving…' : 'Save business settings' }}</button>
          </div>
        </form>
      </div>
    </div>

    <!-- Testimonials -->
    <div v-else-if="tab === 'testimonials'" class="admin-card">
      <div class="admin-card-head">
        <div><h2>Homepage testimonials</h2><p>Seeded demo reviews are synthetic. Replace them with genuine, permissioned guest quotes before launch.</p></div>
        <button v-if="auth.can('content:write')" type="button" class="btn btn-primary btn-sm" @click="openTestimonialCreate"><UiIcon name="plus" :size="14" /> New testimonial</button>
      </div>
      <div v-if="testimonialsPending && !testimonials" class="loading-block"><span class="spinner" /> Loading testimonials…</div>
      <div v-else-if="testimonialsError" class="admin-empty"><strong>Testimonials could not be loaded.</strong><p>{{ testimonialsError.message }}</p></div>
      <div v-else-if="!testimonials || testimonials.length === 0" class="admin-empty"><strong>No testimonials yet.</strong>Add a quote to display it in the homepage carousel grid.</div>
      <div v-else class="table-scroll">
        <table class="data-table">
          <thead><tr><th>Reviewer</th><th>Quote</th><th class="num">Rating</th><th class="num">Order</th><th>State</th><th v-if="auth.can('content:write')" class="actions">Action</th></tr></thead>
          <tbody>
            <tr v-for="row in testimonials" :key="row.id">
              <td><span class="cell-main">{{ row.customerName }}</span><span class="cell-sub">{{ row.caption || 'No caption' }}</span></td>
              <td style="max-width: 420px">“{{ row.quote }}”</td>
              <td class="num">{{ row.rating }}/5</td>
              <td class="num">{{ row.sortOrder }}</td>
              <td><span class="badge" :class="row.isActive && row.isFeatured ? 'success' : 'neutral'">{{ row.isActive ? (row.isFeatured ? 'Featured' : 'Active, not featured') : 'Inactive' }}</span></td>
              <td v-if="auth.can('content:write')" class="actions">
                <button type="button" class="btn btn-outline btn-xs" @click="openTestimonialEdit(row)">Edit</button>
                <button type="button" class="btn btn-ghost btn-xs" style="color: var(--danger); margin-left: 4px" @click="deleteTestimonial(row)">Delete</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Messages -->
    <div v-else class="admin-card">
      <form class="admin-filters" @submit.prevent="submitMessageSearch">
        <div class="search-input">
          <UiIcon name="search" :size="16" />
          <input v-model="messageSearchInput" class="input" type="search" placeholder="Name, email or subject…" aria-label="Search messages" />
        </div>
        <select v-model="messageStatus" class="select" aria-label="Filter by message status">
          <option value="">All messages</option>
          <option value="NEW">New</option>
          <option value="READ">Read</option>
          <option value="ARCHIVED">Archived</option>
        </select>
        <button type="submit" class="btn btn-primary btn-sm">Search</button>
      </form>
      <div v-if="messagesPending && !messages" class="loading-block"><span class="spinner" /> Loading messages…</div>
      <div v-else-if="messagesError" class="admin-empty"><strong>Messages could not be loaded.</strong><p>{{ messagesError.message }}</p></div>
      <template v-else-if="messages">
        <div v-if="messages.items.length === 0" class="admin-empty"><strong>No messages here.</strong>Notes sent through the public contact form will appear in this inbox.</div>
        <div v-else class="table-scroll">
          <table class="data-table">
            <thead><tr><th>From</th><th>Subject</th><th>Received</th><th>Status</th><th class="actions">Action</th></tr></thead>
            <tbody>
              <tr v-for="row in messages.items" :key="row.id">
                <td><span class="cell-main">{{ row.name }}</span><span class="cell-sub">{{ row.email }}</span></td>
                <td><span class="cell-main">{{ row.subject }}</span><span class="cell-sub">{{ row.message.slice(0, 90) }}{{ row.message.length > 90 ? '…' : '' }}</span></td>
                <td class="nowrap">{{ fmt.formatDateShort(row.createdAt) }}<span class="cell-sub">{{ fmt.formatTime(row.createdAt) }}</span></td>
                <td><StatusBadge :status="row.status" /></td>
                <td class="actions"><button type="button" class="btn btn-outline btn-xs" @click="openMessage(row)">Open</button></td>
              </tr>
            </tbody>
          </table>
        </div>
        <PaginationBar v-if="messages.totalPages > 1" :page="messages.page" :total-pages="messages.totalPages" :total="messages.total" :limit="messages.limit" @update:page="(value) => (messagePage = value)" />
      </template>
    </div>

    <ModalShell :open="testimonialOpen" :title="testimonialEditingId ? 'Edit testimonial' : 'New testimonial'" size="wide" @close="testimonialOpen = false">
      <form class="form-stack" novalidate @submit.prevent="saveTestimonial">
        <p v-if="testimonialError" class="form-error" role="alert">{{ testimonialError }}</p>
        <div class="form-grid">
          <div class="field">
            <label class="label" for="tm-name">Reviewer name <span class="req">*</span></label>
            <input id="tm-name" v-model="testimonialForm.customerName" class="input" type="text" maxlength="80" placeholder="e.g. Pimchanok R." />
          </div>
          <div class="field">
            <label class="label" for="tm-caption">Caption</label>
            <input id="tm-caption" v-model="testimonialForm.caption" class="input" type="text" maxlength="120" placeholder="Treatment or product name" />
          </div>
          <div class="field span-2">
            <label class="label" for="tm-quote">Quote <span class="req">*</span></label>
            <textarea id="tm-quote" v-model="testimonialForm.quote" class="textarea" rows="4" maxlength="600" />
          </div>
          <div class="field">
            <label class="label" for="tm-rating">Rating</label>
            <select id="tm-rating" v-model.number="testimonialForm.rating" class="select">
              <option v-for="n in 5" :key="n" :value="n">{{ n }} / 5</option>
            </select>
          </div>
          <div class="field">
            <label class="label" for="tm-order">Sort order</label>
            <input id="tm-order" v-model.number="testimonialForm.sortOrder" class="input" type="number" min="0" max="999" />
          </div>
          <label class="check"><input v-model="testimonialForm.isFeatured" type="checkbox" /> <span>Featured on the homepage</span></label>
          <label class="check"><input v-model="testimonialForm.isActive" type="checkbox" /> <span>Active</span></label>
        </div>
      </form>
      <template #footer>
        <button type="button" class="btn btn-sm btn-ghost" @click="testimonialOpen = false">Cancel</button>
        <button type="button" class="btn btn-sm btn-primary" :disabled="testimonialSaving" @click="saveTestimonial">{{ testimonialSaving ? 'Saving…' : 'Save testimonial' }}</button>
      </template>
    </ModalShell>

    <ModalShell :open="messageOpen" :title="selectedMessage ? selectedMessage.subject : 'Message'" :subtitle="selectedMessage ? `From ${selectedMessage.name} <${selectedMessage.email}> · ${fmt.formatDateTime(selectedMessage.createdAt)}` : undefined" @close="messageOpen = false">
      <div v-if="selectedMessage" class="form-stack">
        <div class="flex between items-center gap-8">
          <StatusBadge :status="selectedMessage.status" />
          <span class="hint">{{ selectedMessage.phone || 'No phone provided' }}</span>
        </div>
        <p style="font-size: 14px; line-height: 1.8; white-space: pre-wrap">{{ selectedMessage.message }}</p>
        <div class="flex gap-8 wrap-flex" style="padding-top: 12px; border-top: 1px solid var(--line)">
          <a :href="`mailto:${selectedMessage.email}?subject=${encodeURIComponent(`Re: ${selectedMessage.subject}`)}`" class="btn btn-primary btn-sm"><UiIcon name="mail" :size="15" /> Reply by email</a>
          <button v-if="selectedMessage.status !== 'READ'" type="button" class="btn btn-outline btn-sm" :disabled="messageBusy" @click="setMessageStatus('READ')">Mark read</button>
          <button v-if="selectedMessage.status !== 'ARCHIVED'" type="button" class="btn btn-ghost btn-sm" :disabled="messageBusy" @click="setMessageStatus('ARCHIVED')">Archive</button>
          <button v-if="selectedMessage.status !== 'NEW'" type="button" class="btn btn-ghost btn-sm" :disabled="messageBusy" @click="setMessageStatus('NEW')">Mark new</button>
        </div>
      </div>
    </ModalShell>
  </div>
</template>
