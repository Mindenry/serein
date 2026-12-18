<script setup lang="ts">
useHead({ title: 'Our story' });
useSeoMeta({
  description: 'SEREIN is a small beauty and wellness studio in Bangkok built around calm rooms, thoughtful touch and barrier-first skin care.',
});
</script>

<template>
  <div>
    <section class="page-hero">
      <div class="wrap page-hero-grid" data-reveal>
        <div>
          <nav class="breadcrumbs" aria-label="Breadcrumbs">
            <NuxtLink to="/">Home</NuxtLink><UiIcon name="chevron-right" :size="11" /><span aria-current="page">About</span>
          </nav>
          <span class="eyebrow" style="margin-top: 22px">Our story</span>
          <h1>Built around the calm after rain.</h1>
        </div>
        <p class="lead">Serein is an old word for the fine rain that falls from a clear evening sky. It is the feeling we wanted the studio to hold — quiet, warm and unhurried.</p>
      </div>
    </section>

    <section class="section-tight">
      <div class="wrap editorial-split">
        <div class="editorial-media" data-reveal>
          <img src="/images/site/about.jpg" alt="A therapist preparing a treatment room at SEREIN" width="900" height="1125" />
        </div>
        <div class="editorial-copy" data-reveal style="--reveal-delay: 100ms">
          <span class="eyebrow">Why we opened</span>
          <h2>A small studio with a long memory.</h2>
          <p>SEREIN began with a simple frustration: beauty treatments that felt hurried, and skincare that asked too much of the skin. We wanted a place where the consultation matters as much as the treatment, and where you leave with a routine you can actually keep.</p>
          <p>Our team of nine aestheticians and therapists works under one roof in Sukhumvit. We keep the menu short so every practitioner knows each treatment deeply, and so your preferences are remembered from one visit to the next.</p>
          <p>The collection grew from the treatment room. Each formula is chosen for its ingredients, its texture in Bangkok humidity, and whether we would genuinely recommend it to a guest.</p>
          <NuxtLink to="/booking" class="btn btn-primary" style="margin-top: 12px">Reserve a visit</NuxtLink>
        </div>
      </div>
    </section>

    <section class="section section-surface">
      <div class="wrap">
        <div class="section-head section-head-center" data-reveal>
          <div>
            <span class="eyebrow no-rule">What we hold to</span>
            <h2>Three quiet principles.</h2>
          </div>
        </div>
        <div class="value-grid" data-stagger>
          <div class="value-card">
            <span class="value-index">01</span>
            <h3>Skin first, always</h3>
            <p>We would rather do less today and keep your barrier healthy than chase a dramatic result. Active ingredients are introduced slowly, and we explain why each step is there.</p>
          </div>
          <div class="value-card">
            <span class="value-index">02</span>
            <h3>Time to settle</h3>
            <p>Appointments include a reset window between guests. Nobody is rushed out of a room, and nobody is kept waiting in a lobby.</p>
          </div>
          <div class="value-card">
            <span class="value-index">03</span>
            <h3>Honest, small things</h3>
            <p>A short home routine, a clear price list, and a booking system that tells you exactly what is held and what is paid. No surprises at the counter.</p>
          </div>
        </div>
      </div>
    </section>

    <section class="section">
      <div class="wrap">
        <div class="cta-split" data-reveal>
          <div class="cta-split-copy">
            <span class="eyebrow" style="color: #d9c5ac">Visit us</span>
            <h2>The door is on Soi 31.</h2>
            <p>We are open every day from 10:00 to 20:00. Come ten minutes early, leave the city at the door, and let us take it from there.</p>
            <div class="flex gap-12 wrap-flex" style="margin-top: 26px">
              <NuxtLink to="/booking" class="btn btn-bronze btn-lg">Book a treatment</NuxtLink>
            </div>
          </div>
          <div class="cta-split-media">
            <img src="/images/site/interior.jpg" alt="The SEREIN reception and waiting area" width="1100" height="900" loading="lazy" />
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
