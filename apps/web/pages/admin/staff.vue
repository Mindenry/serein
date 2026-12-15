<script setup lang="ts">
import type { ServiceSummary, StaffSummary } from '@serein/types';

definePageMeta({ layout: 'admin', middleware: 'admin' });

const api = useApi();
const fmt = useFormat();
const toast = useToast();
const auth = useAuth();

const { data: staff, pending, error, refresh } = await useAsyncData('admin:staff', () => api.get<StaffSummary[]>('/admin/staff'));
const services = await api.get<ServiceSummary[]>('/admin/services').catch(() => [] as ServiceSummary[]);
const serviceName = (id: string) => services.find((service) => service.id === id)?.name ?? 'Service';

const modalOpen = ref(false);
const editingId = ref<string | null>(null);
const saving = ref(false);
const formError = ref('');
const form = reactive({
  email: '',
  password: '',
  fullName: '',
  phone: '',
  title: '',
  bio: '',
  specialties: '',
  color: '#294C3D',
  isBookable: true,
  isActive: true,
  serviceIds: [] as string[],
});

function openCreate(): void {
  editingId.value = null;
  formError.value = '';
  Object.assign(form, { email: '', password: '', fullName: '', phone: '', title: '', bio: '', specialties: '', color: '#294C3D', isBookable: true, isActive: true, serviceIds: [] });
  modalOpen.value = true;
}

function openEdit(member: StaffSummary): void {
  editingId.value = member.id;
  formError.value = '';
  Object.assign(form, {
    email: member.email ?? '',
    password: '',
    fullName: member.displayName,
    phone: member.phone ?? '',
    title: member.title,
    bio: member.bio ?? '',
    specialties: (member.specialties ?? []).join(', '),
    color: member.color,
    isBookable: member.isBookable,
    isActive: member.isActive,
    serviceIds: [...(member.serviceIds ?? [])],
  });
  modalOpen.value = true;
}

function toggleService(id: string): void {
  if (form.serviceIds.includes(id)) form.serviceIds = form.serviceIds.filter((value) => value !== id);
  else form.serviceIds = [...form.serviceIds, id];
}

async function save(): Promise<void> {
  formError.value = '';
  if (form.fullName.trim().length < 2) return void (formError.value = 'Enter the staff member’s full name.');
  if (form.title.trim().length < 2) return void (formError.value = 'Enter a job title.');
  if (!editingId.value) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) return void (formError.value = 'Enter a valid email address for sign-in.');
    if (form.password.length < 10 || !/[a-z]/.test(form.password) || !/[A-Z]/.test(form.password) || !/[0-9]/.test(form.password)) {
      return void (formError.value = 'The initial password needs at least 10 characters with upper and lower case letters and a number.');
    }
  }
  saving.value = true;
  try {
    const specialties = form.specialties.split(',').map((value) => value.trim()).filter(Boolean).slice(0, 12);
    const common = {
      fullName: form.fullName.trim(),
      phone: form.phone.trim(),
      title: form.title.trim(),
      bio: form.bio.trim(),
      specialties,
      color: form.color,
      isBookable: form.isBookable,
      serviceIds: form.serviceIds,
    };
    if (editingId.value) {
      await api.patch(`/admin/staff/${editingId.value}`, { ...common, isActive: form.isActive });
      toast.success('Staff member updated');
    } else {
      await api.post('/admin/staff', { ...common, email: form.email.trim(), password: form.password });
      toast.success('Staff member created', 'They can sign in with the email and initial password. A default rota was added under Schedules.');
    }
    modalOpen.value = false;
    await refresh();
  } catch (err) {
    formError.value = err instanceof Error ? err.message : 'Could not save the staff member.';
  } finally {
    saving.value = false;
  }
}

useHead({ title: 'Staff' });
</script>

<template>
  <div>
    <div class="admin-page-head">
      <div>
        <h1>Staff</h1>
        <p>Practitioner profiles, sign-in accounts, assigned services and bookability. Rotas and leave are managed under Schedules.</p>
      </div>
      <div class="admin-page-actions">
        <NuxtLink to="/admin/schedules" class="btn btn-outline btn-sm"><UiIcon name="calendar" :size="15" /> Schedules</NuxtLink>
        <button v-if="auth.can('staff:write')" type="button" class="btn btn-primary btn-sm" @click="openCreate"><UiIcon name="plus" :size="15" /> New staff member</button>
      </div>
    </div>

    <div v-if="pending && !staff" class="loading-block panel"><span class="spinner" /> Loading staff…</div>
    <div v-else-if="error" class="admin-empty admin-card">
      <strong>Staff could not be loaded.</strong>
      <p style="margin: 6px 0 12px">{{ error.message }}</p>
      <button type="button" class="btn btn-primary btn-sm" @click="refresh()">Try again</button>
    </div>
    <div v-else-if="!staff || staff.length === 0" class="admin-empty admin-card">
      <strong>No staff profiles yet.</strong>
      Add your practitioners so treatments can be booked online.
    </div>
    <div v-else class="admin-kpi-grid" style="grid-template-columns: repeat(3, minmax(0, 1fr))">
      <article v-for="member in staff" :key="member.id" class="admin-card" style="padding: 18px; display: flex; flex-direction: column; gap: 10px">
        <div class="flex gap-12 items-center">
          <span class="staff-avatar" :style="{ borderColor: member.color, width: '44px', height: '44px', fontSize: '19px' }">{{ fmt.initials(member.displayName) }}</span>
          <div class="grow">
            <strong style="display: block; font-size: 14px; font-weight: 600">{{ member.displayName }}</strong>
            <span class="hint">{{ member.title }}</span>
          </div>
          <span class="badge" :class="member.isActive ? 'success' : 'neutral'">{{ member.isActive ? 'Active' : 'Inactive' }}</span>
        </div>
        <p class="hint">{{ member.bio || 'No bio added yet.' }}</p>
        <div class="flex gap-8 wrap-flex">
          <span v-for="item in member.specialties" :key="item" class="badge plain neutral">{{ item }}</span>
          <span v-if="!member.isBookable" class="badge plain warning">Not bookable</span>
        </div>
        <div class="hint">
          <strong style="font-weight: 500; color: var(--ink)">{{ member.email }}</strong><br />
          {{ member.phone || 'No phone' }} · {{ (member.serviceIds ?? []).length }} service(s)
        </div>
        <div v-if="(member.serviceIds ?? []).length" class="hint" style="line-height: 1.6">{{ (member.serviceIds ?? []).slice(0, 4).map(serviceName).join(' · ') }}{{ (member.serviceIds ?? []).length > 4 ? ' …' : '' }}</div>
        <div class="flex gap-8 wrap-flex" style="margin-top: auto; padding-top: 8px; border-top: 1px solid var(--line)">
          <NuxtLink :to="{ path: '/admin/schedules', query: { staffId: member.id } }" class="btn btn-outline btn-xs">Rota &amp; leave</NuxtLink>
          <button v-if="auth.can('staff:write')" type="button" class="btn btn-ghost btn-xs" @click="openEdit(member)">Edit profile</button>
        </div>
      </article>
    </div>

    <ModalShell :open="modalOpen" :title="editingId ? 'Edit staff member' : 'New staff member'" :subtitle="editingId ? 'Update profile, services and availability.' : 'Creates a STAFF sign-in account and practitioner profile.'" size="wide" @close="modalOpen = false">
      <form class="form-stack" novalidate @submit.prevent="save">
        <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
        <div class="form-grid">
          <div class="field">
            <label class="label" for="staff-name">Full name <span class="req">*</span></label>
            <input id="staff-name" v-model="form.fullName" class="input" type="text" maxlength="100" />
          </div>
          <div class="field">
            <label class="label" for="staff-title">Title / role <span class="req">*</span></label>
            <input id="staff-title" v-model="form.title" class="input" type="text" maxlength="80" placeholder="e.g. Senior Aesthetician" />
          </div>
          <div class="field">
            <label class="label" for="staff-email">Sign-in email <span v-if="!editingId" class="req">*</span></label>
            <input id="staff-email" v-model="form.email" class="input" type="email" autocomplete="off" :disabled="Boolean(editingId)" />
            <span v-if="editingId" class="hint">Sign-in email cannot be changed here.</span>
          </div>
          <div class="field">
            <label class="label" for="staff-phone">Phone</label>
            <input id="staff-phone" v-model="form.phone" class="input" type="tel" maxlength="20" />
          </div>
          <div v-if="!editingId" class="field">
            <label class="label" for="staff-password">Initial password <span class="req">*</span></label>
            <input id="staff-password" v-model="form.password" class="input" type="password" autocomplete="new-password" placeholder="At least 10 chars, upper, lower, number" />
            <span class="hint">Share it securely; the staff member can change it in their profile.</span>
          </div>
          <div class="field">
            <label class="label" for="staff-color">Calendar colour</label>
            <input id="staff-color" v-model="form.color" class="input" type="color" style="height: 42px; padding: 4px" />
          </div>
          <div class="field span-2">
            <label class="label" for="staff-bio">Short bio</label>
            <textarea id="staff-bio" v-model="form.bio" class="textarea" rows="2" maxlength="1000" placeholder="Experience, approach and interests." />
          </div>
          <div class="field span-2">
            <label class="label" for="staff-spec">Specialties <span class="muted">(comma separated)</span></label>
            <input id="staff-spec" v-model="form.specialties" class="input" type="text" placeholder="Facials, Advanced skin, Retreat hosting" />
          </div>
          <div class="field span-2">
            <span class="label">Services this practitioner can deliver</span>
            <div class="flex gap-8 wrap-flex" style="margin-top: 2px; max-height: 190px; overflow-y: auto; padding-right: 4px">
              <label v-for="service in services" :key="service.id" class="check" style="border: 1px solid var(--line); border-radius: 8px; padding: 6px 10px; min-height: 36px; font-size: 12.5px">
                <input type="checkbox" :checked="form.serviceIds.includes(service.id)" @change="toggleService(service.id)" />
                <span>{{ service.name }}</span>
              </label>
            </div>
            <span class="hint">The online booking engine offers a service only when an active, bookable practitioner is assigned.</span>
          </div>
          <label class="check"><input v-model="form.isBookable" type="checkbox" /> <span>Bookable online (appears in booking availability)</span></label>
          <label v-if="editingId" class="check"><input v-model="form.isActive" type="checkbox" /> <span>Account active (unticking disables sign-in and hides from booking)</span></label>
        </div>
        <div class="flex gap-8">
          <button type="submit" class="btn btn-primary" :disabled="saving">{{ saving ? 'Saving…' : editingId ? 'Save changes' : 'Create staff member' }}</button>
          <button type="button" class="btn btn-ghost" @click="modalOpen = false">Cancel</button>
        </div>
      </form>
    </ModalShell>
  </div>
</template>
