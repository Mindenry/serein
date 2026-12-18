<script setup lang="ts">
import { contactMessageSchema } from '@serein/shared';

const api = useApi();
const { data: business } = await useSiteBusiness();

const form = reactive({ name: '', email: '', phone: '', subject: '', message: '' });
const errors = reactive<Record<string, string>>({});
const formError = ref('');
const success = ref(false);
const submitting = ref(false);

async function submit(): Promise<void> {
  formError.value = '';
  success.value = false;
  Object.keys(errors).forEach((key) => delete errors[key]);
  const parsed = contactMessageSchema.safeParse(form);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = String(issue.path[0] ?? 'form');
      if (!errors[field]) errors[field] = issue.message;
    }
    formError.value = 'Please check the highlighted fields and try again.';
    return;
  }
  submitting.value = true;
  try {
    await api.post('/public/contact', parsed.data);
    success.value = true;
    Object.assign(form, { name: '', email: '', phone: '', subject: '', message: '' });
  } catch (error) {
    formError.value = error instanceof Error ? error.message : 'Your message could not be sent. Please try again.';
  } finally {
    submitting.value = false;
  }
}

useHead({ title: 'Contact & visit' });
</script>

<template>
  <div>
    <section class="page-hero">
      <div class="wrap page-hero-grid" data-reveal>
        <div>
          <nav class="breadcrumbs" aria-label="Breadcrumbs">
            <NuxtLink to="/">Home</NuxtLink><UiIcon name="chevron-right" :size="11" /><span aria-current="page">Visit</span>
          </nav>
          <span class="eyebrow" style="margin-top: 22px">Contact</span>
          <h1>We would love to hear from you.</h1>
        </div>
        <p class="lead">Questions about a treatment, an order or a gift? Send a note and our small team will reply within one working day.</p>
      </div>
    </section>

    <section class="section-tight">
      <div class="wrap contact-grid">
        <div>
          <span class="eyebrow">Send a note</span>
          <h2 class="serif" style="font-size: clamp(32px, 3.4vw, 46px); margin: 12px 0 18px">How can we help?</h2>

          <div v-if="success" class="form-success" role="status" style="margin-bottom: 16px">
            <UiIcon name="check" :size="18" style="flex-shrink: 0; margin-top: 2px" />
            <span><strong>Message received.</strong> Thank you — we've saved your note and will be in touch by email.</span>
          </div>
          <p v-if="formError" class="form-error" role="alert" style="margin-bottom: 14px">{{ formError }}</p>

          <form class="form-stack" novalidate @submit.prevent="submit">
            <div class="form-grid">
              <div class="field">
                <label class="label" for="contact-name">Your name <span class="req">*</span></label>
                <input id="contact-name" v-model="form.name" class="input" type="text" autocomplete="name" :aria-invalid="Boolean(errors.name)" aria-describedby="contact-name-err" />
                <span v-if="errors.name" id="contact-name-err" class="error-text">{{ errors.name }}</span>
              </div>
              <div class="field">
                <label class="label" for="contact-email">Email <span class="req">*</span></label>
                <input id="contact-email" v-model="form.email" class="input" type="email" autocomplete="email" :aria-invalid="Boolean(errors.email)" aria-describedby="contact-email-err" />
                <span v-if="errors.email" id="contact-email-err" class="error-text">{{ errors.email }}</span>
              </div>
              <div class="field">
                <label class="label" for="contact-phone">Phone <span class="muted">(optional)</span></label>
                <input id="contact-phone" v-model="form.phone" class="input" type="tel" autocomplete="tel" :aria-invalid="Boolean(errors.phone)" />
                <span v-if="errors.phone" class="error-text">{{ errors.phone }}</span>
              </div>
              <div class="field">
                <label class="label" for="contact-subject">Subject <span class="req">*</span></label>
                <input id="contact-subject" v-model="form.subject" class="input" type="text" :aria-invalid="Boolean(errors.subject)" aria-describedby="contact-subject-err" />
                <span v-if="errors.subject" id="contact-subject-err" class="error-text">{{ errors.subject }}</span>
              </div>
              <div class="field span-2">
                <label class="label" for="contact-message">Message <span class="req">*</span></label>
                <textarea id="contact-message" v-model="form.message" class="textarea" rows="6" :aria-invalid="Boolean(errors.message)" aria-describedby="contact-message-err" placeholder="Tell us a little about what you need…" />
                <span v-if="errors.message" id="contact-message-err" class="error-text">{{ errors.message }}</span>
              </div>
            </div>
            <div>
              <button type="submit" class="btn btn-primary" :disabled="submitting">
                <span v-if="submitting" class="spinner light" style="width: 15px; height: 15px" />
                {{ submitting ? 'Sending…' : 'Send message' }}
              </button>
              <p class="hint" style="margin-top: 8px">This demo stores messages in the studio inbox. Please don't include sensitive medical or payment details.</p>
            </div>
          </form>
        </div>

        <aside data-reveal>
          <div class="contact-info-list" style="margin-top: 0">
            <div class="contact-info-item">
              <UiIcon name="pin" :size="19" />
              <div><strong>Studio</strong>{{ business?.branch?.address ?? 'Sukhumvit Soi 31, Watthana, Bangkok' }}</div>
            </div>
            <div class="contact-info-item">
              <UiIcon name="clock" :size="19" />
              <div><strong>Opening hours</strong>{{ business?.settings?.storeHours ?? 'Monday–Sunday · 10:00–20:00 (Asia/Bangkok)' }}</div>
            </div>
            <div class="contact-info-item">
              <UiIcon name="mail" :size="19" />
              <div><strong>Email</strong><a :href="`mailto:${business?.email ?? 'hello@serein.example'}`" style="text-decoration: underline; text-underline-offset: 3px">{{ business?.email ?? 'hello@serein.example' }}</a></div>
            </div>
            <div class="contact-info-item">
              <UiIcon name="phone" :size="19" />
              <div><strong>Telephone</strong>{{ business?.phone ?? '+66 00 000 0000' }}</div>
            </div>
          </div>
          <div class="visit-media" style="margin-top: 22px; aspect-ratio: 16/10">
            <img src="/images/site/locations.jpg" alt="A quiet treatment suite at SEREIN" width="1000" height="640" loading="lazy" />
          </div>
          <p class="hint" style="margin-top: 12px">Looking to book? <NuxtLink to="/booking" class="btn-link" style="min-height: 0">Reserve online</NuxtLink> and choose a time instantly.</p>
        </aside>
      </div>
    </section>
  </div>
</template>
