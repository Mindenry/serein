<script setup lang="ts">
import type { Address } from '@serein/types';

definePageMeta({ layout: 'account', middleware: 'auth' });

const api = useApi();
const toast = useToast();
const confirmDialog = useConfirm();

const { data: addresses, pending, error, refresh } = await useAsyncData('account:addresses', () => api.get<Address[]>('/me/addresses'));

const modalOpen = ref(false);
const editingId = ref<string | null>(null);
const saving = ref(false);
const formError = ref('');
const form = reactive({
  label: 'Home',
  recipientName: '',
  phone: '',
  line1: '',
  line2: '',
  subdistrict: '',
  district: '',
  province: 'Bangkok',
  postalCode: '',
  isDefault: false,
});

function resetForm(): void {
  Object.assign(form, { label: 'Home', recipientName: '', phone: '', line1: '', line2: '', subdistrict: '', district: '', province: 'Bangkok', postalCode: '', isDefault: false });
  formError.value = '';
}

function openCreate(): void {
  editingId.value = null;
  resetForm();
  form.isDefault = (addresses.value?.length ?? 0) === 0;
  modalOpen.value = true;
}

function openEdit(address: Address): void {
  editingId.value = address.id;
  formError.value = '';
  Object.assign(form, {
    label: address.label,
    recipientName: address.recipientName,
    phone: address.phone,
    line1: address.line1,
    line2: address.line2 ?? '',
    subdistrict: address.subdistrict,
    district: address.district,
    province: address.province,
    postalCode: address.postalCode,
    isDefault: address.isDefault,
  });
  modalOpen.value = true;
}

function validate(): boolean {
  if (form.label.trim().length < 1) return (formError.value = 'Give this address a short label, such as Home or Office.'), false;
  if (form.recipientName.trim().length < 2) return (formError.value = 'Enter the recipient’s full name.'), false;
  if (!/^[0-9+\-() ]{7,20}$/.test(form.phone.trim())) return (formError.value = 'Enter a valid phone number.'), false;
  if (form.line1.trim().length < 3) return (formError.value = 'Enter the street address.'), false;
  if (!form.subdistrict.trim() || !form.district.trim() || !form.province.trim()) return (formError.value = 'Enter the subdistrict, district and province.'), false;
  if (!/^\d{5}$/.test(form.postalCode.trim())) return (formError.value = 'Postal code must be 5 digits.'), false;
  return true;
}

async function save(): Promise<void> {
  formError.value = '';
  if (!validate()) return;
  saving.value = true;
  try {
    const payload = { ...form, line2: form.line2.trim() || undefined };
    if (editingId.value) await api.patch<Address>(`/me/addresses/${editingId.value}`, payload);
    else await api.post<Address>('/me/addresses', payload);
    modalOpen.value = false;
    toast.success(editingId.value ? 'Address updated' : 'Address added');
    await refresh();
  } catch (err) {
    formError.value = err instanceof Error ? err.message : 'Could not save this address.';
  } finally {
    saving.value = false;
  }
}

async function makeDefault(address: Address): Promise<void> {
  try {
    await api.patch(`/me/addresses/${address.id}`, { isDefault: true });
    toast.success('Default address updated');
    await refresh();
  } catch (err) {
    toast.error('Could not update default address', err instanceof Error ? err.message : undefined);
  }
}

async function remove(address: Address): Promise<void> {
  const ok = await confirmDialog.confirm({
    title: 'Delete this address?',
    message: `${address.label} — ${address.line1}, ${address.district}. This cannot be undone.`,
    confirmLabel: 'Delete address',
    tone: 'danger',
  });
  if (!ok) return;
  try {
    await api.del(`/me/addresses/${address.id}`);
    toast.success('Address removed');
    await refresh();
  } catch (err) {
    toast.error('Could not delete address', err instanceof Error ? err.message : undefined);
  }
}

useHead({ title: 'Addresses' });
</script>

<template>
  <div>
    <div class="account-head">
      <div>
        <span class="eyebrow">Delivery details</span>
        <h1>Addresses</h1>
        <p>Saved addresses make checkout quicker. Your default is selected automatically.</p>
      </div>
      <button type="button" class="btn btn-primary btn-sm" @click="openCreate"><UiIcon name="plus" :size="15" /> Add address</button>
    </div>

    <div v-if="pending && !addresses" class="loading-block panel"><span class="spinner" /> Loading addresses…</div>
    <div v-else-if="error" class="empty-state panel">
      <h3>We couldn't load your addresses.</h3>
      <p>{{ error.message }}</p>
      <button type="button" class="btn btn-primary btn-sm" @click="refresh()">Try again</button>
    </div>
    <div v-else-if="!addresses || addresses.length === 0" class="empty-state panel">
      <UiIcon name="pin" :size="28" />
      <h3>No saved addresses yet.</h3>
      <p>Add an address here, or enter one when you check out — we can save it for next time.</p>
      <button type="button" class="btn btn-primary btn-sm" @click="openCreate">Add your first address</button>
    </div>
    <div v-else class="value-grid" style="grid-template-columns: repeat(2, minmax(0, 1fr))">
      <article v-for="address in addresses" :key="address.id" class="panel panel-pad" style="display: flex; flex-direction: column; gap: 6px">
        <div class="flex between items-center gap-8">
          <strong style="font-size: 14px">{{ address.label }}</strong>
          <span v-if="address.isDefault" class="badge success">Default</span>
        </div>
        <p style="font-size: 13.5px; line-height: 1.7">
          {{ address.recipientName }}<br />
          {{ address.line1 }}<span v-if="address.line2">, {{ address.line2 }}</span><br />
          {{ address.subdistrict }}, {{ address.district }}<br />
          {{ address.province }} {{ address.postalCode }}<br />
          {{ address.phone }}
        </p>
        <div class="flex gap-8 wrap-flex" style="margin-top: auto; padding-top: 14px">
          <button type="button" class="btn btn-outline btn-xs" @click="openEdit(address)">Edit</button>
          <button v-if="!address.isDefault" type="button" class="btn btn-ghost btn-xs" @click="makeDefault(address)">Set as default</button>
          <button type="button" class="btn btn-ghost btn-xs" style="color: var(--danger)" @click="remove(address)">Delete</button>
        </div>
      </article>
    </div>

    <ModalShell :open="modalOpen" :title="editingId ? 'Edit address' : 'Add a new address'" subtitle="Used for delivery orders only." size="wide" @close="modalOpen = false">
      <form class="form-stack" novalidate @submit.prevent="save">
        <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
        <div class="form-grid">
          <div class="field">
            <label class="label" for="addr-label">Label <span class="req">*</span></label>
            <input id="addr-label" v-model="form.label" class="input" type="text" maxlength="40" placeholder="Home, Office…" />
          </div>
          <div class="field">
            <label class="label" for="addr-name">Recipient name <span class="req">*</span></label>
            <input id="addr-name" v-model="form.recipientName" class="input" type="text" autocomplete="name" maxlength="100" />
          </div>
          <div class="field">
            <label class="label" for="addr-phone">Phone <span class="req">*</span></label>
            <input id="addr-phone" v-model="form.phone" class="input" type="tel" autocomplete="tel" />
          </div>
          <div class="field">
            <label class="label" for="addr-line2">Address line 2 <span class="muted">(optional)</span></label>
            <input id="addr-line2" v-model="form.line2" class="input" type="text" placeholder="Apartment, floor, unit" />
          </div>
          <div class="field span-2">
            <label class="label" for="addr-line1">Address line 1 <span class="req">*</span></label>
            <input id="addr-line1" v-model="form.line1" class="input" type="text" autocomplete="address-line1" placeholder="House / building, street, soi" />
          </div>
          <div class="field">
            <label class="label" for="addr-sub">Subdistrict <span class="req">*</span></label>
            <input id="addr-sub" v-model="form.subdistrict" class="input" type="text" />
          </div>
          <div class="field">
            <label class="label" for="addr-district">District <span class="req">*</span></label>
            <input id="addr-district" v-model="form.district" class="input" type="text" />
          </div>
          <div class="field">
            <label class="label" for="addr-province">Province <span class="req">*</span></label>
            <input id="addr-province" v-model="form.province" class="input" type="text" />
          </div>
          <div class="field">
            <label class="label" for="addr-postal">Postal code <span class="req">*</span></label>
            <input id="addr-postal" v-model="form.postalCode" class="input" type="text" inputmode="numeric" maxlength="5" />
          </div>
          <label class="check span-2">
            <input v-model="form.isDefault" type="checkbox" />
            <span>Use as my default delivery address</span>
          </label>
        </div>
      </form>
      <template #footer>
        <button type="button" class="btn btn-sm btn-ghost" @click="modalOpen = false">Cancel</button>
        <button type="button" class="btn btn-sm btn-primary" :disabled="saving" @click="save">{{ saving ? 'Saving…' : editingId ? 'Save changes' : 'Add address' }}</button>
      </template>
    </ModalShell>
  </div>
</template>
