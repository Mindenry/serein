<script setup lang="ts">
const { data: business } = await useSiteBusiness();
useHead({ title: 'Visit the studio' });
useSeoMeta({ description: 'Find SEREIN Studio on Sukhumvit Soi 31 in Watthana, Bangkok. Opening hours, arrival tips and contact details.' });
</script>

<template>
  <div>
    <section class="page-hero">
      <div class="wrap page-hero-grid" data-reveal>
        <div>
          <nav class="breadcrumbs" aria-label="Breadcrumbs">
            <NuxtLink to="/">Home</NuxtLink><UiIcon name="chevron-right" :size="11" /><span aria-current="page">Visit</span>
          </nav>
          <span class="eyebrow" style="margin-top: 22px">The studio</span>
          <h1>A quiet corner of Sukhumvit.</h1>
        </div>
        <p class="lead">One studio, nine practitioners, and a short walk from BTS Phrom Phong. Everything you need for a calm visit is below.</p>
      </div>
    </section>

    <section class="section-tight">
      <div class="wrap visit-grid">
        <div data-reveal>
          <div class="visit-media" style="aspect-ratio: 16/10; margin-bottom: 26px">
            <img src="/images/site/interior.jpg" alt="SEREIN Studio reception area" width="1100" height="700" />
          </div>
          <span class="eyebrow">Find us</span>
          <h2 class="serif" style="font-size: clamp(32px, 3.4vw, 46px); margin: 12px 0 14px">{{ business?.branch?.name ?? 'SEREIN Studio — Sukhumvit' }}</h2>
          <p class="lead">{{ business?.branch?.address ?? 'Sukhumvit Soi 31, Watthana, Bangkok' }}</p>
          <p class="muted" style="margin-top: 12px; line-height: 1.8">
            Take exit 5 from BTS Phrom Phong and walk north along Sukhumvit Soi 31 for about six minutes. The studio is on the left, behind a small garden wall with a bronze “SEREIN” plaque. Taxis and ride-hailing apps can drop you directly at the entrance.
          </p>
          <ul class="visit-hours">
            <li><span>Monday – Sunday</span><span>10:00 – 20:00</span></li>
            <li><span>Email</span><span>{{ business?.email ?? 'hello@serein.example' }}</span></li>
            <li><span>Telephone</span><span>{{ business?.phone ?? '+66 00 000 0000' }}</span></li>
            <li><span>Parking</span><span>Limited street parking on Soi 31</span></li>
          </ul>
          <div class="flex gap-12 wrap-flex" style="margin-top: 24px">
            <NuxtLink to="/contact" class="btn btn-outline btn-sm">Send a message</NuxtLink>
            <NuxtLink to="/booking" class="btn btn-primary btn-sm">Book a treatment</NuxtLink>
          </div>
        </div>
        <aside class="panel panel-pad" data-reveal style="--reveal-delay: 100ms">
          <span class="eyebrow">Before you arrive</span>
          <h3 class="serif" style="font-size: 30px; margin: 12px 0 16px">A few helpful notes.</h3>
          <div class="stack-md">
            <div>
              <strong style="font-size: 14px">Arrive ten minutes early</strong>
              <p class="muted" style="font-size: 13.5px; line-height: 1.7; margin-top: 4px">This gives you time for tea, a consultation and to change without rushing. If you are running late, call us — we will do our best to keep your full treatment time.</p>
            </div>
            <hr class="divider" />
            <div>
              <strong style="font-size: 14px">What to bring</strong>
              <p class="muted" style="font-size: 13.5px; line-height: 1.7; margin-top: 4px">Just yourself. Robes, towels, hair ties and sandals are provided. For body treatments, bring anything you need for your journey home; lockers are available in each suite.</p>
            </div>
            <hr class="divider" />
            <div>
              <strong style="font-size: 14px">Paying at the studio</strong>
              <p class="muted" style="font-size: 13.5px; line-height: 1.7; margin-top: 4px">Deposits are paid online when booking (sandbox in this demo). Any remaining balance is settled at reception after your treatment. In this demonstration build, all online payments are labelled demo and no real money is collected.</p>
            </div>
            <hr class="divider" />
            <div>
              <strong style="font-size: 14px">Collecting an order</strong>
              <p class="muted" style="font-size: 13.5px; line-height: 1.7; margin-top: 4px">{{ business?.settings?.pickupInstructions ?? 'Collect at SEREIN Studio, Sukhumvit Soi 31, Bangkok. Bring your order number.' }}</p>
            </div>
            <hr class="divider" />
            <NuxtLink to="/policies" class="btn-link">Read studio policies <UiIcon name="arrow-right" :size="15" /></NuxtLink>
          </div>
        </aside>
      </div>
    </section>
  </div>
</template>
