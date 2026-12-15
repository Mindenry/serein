<script setup lang="ts">
import type { CouponPublic, Paginated, ProductSummary, ServiceSummary, Testimonial } from '@serein/types';

const api = useApi();
const fmt = useFormat();
const toast = useToast();
const { data: business } = await useSiteBusiness();

const { data, pending, error, refresh } = await useAsyncData('home:content', async () => {
  const [products, services, categories, testimonials, promotions] = await Promise.all([
    api.get<Paginated<ProductSummary>>('/public/products', { featured: 'true', limit: 8, sort: 'featured' }),
    api.get<ServiceSummary[]>('/public/services', { featured: 'true' }),
    api.get<Array<{ id: string; name: string; slug: string; imageUrl: string | null; productCount: number }>>('/public/product-categories'),
    api.get<Testimonial[]>('/public/testimonials'),
    api.get<CouponPublic[]>('/public/promotions'),
  ]);
  return { products: products.items, services, categories, testimonials, promotions };
});

useHead({ title: 'Beauty & Wellness Studio, Bangkok' });
useSeoMeta({
  description:
    'SEREIN is a premium beauty and wellness studio in Bangkok. Book facials, massage and body rituals, or shop a considered collection of skincare, fragrance and home formulas.',
});

const primaryPromo = computed(() => data.value?.promotions?.[0] ?? null);
const featuredServices = computed(() => (data.value?.services ?? []).slice(0, 3));
const values = [
  { icon: 'leaf', title: 'Considered formulas', text: 'Botanical, barrier-first and made for tropical skin.' },
  { icon: 'calendar', title: 'Deposit-secured booking', text: 'Hold a time slot for 10 minutes and pay a deposit online.' },
  { icon: 'membership', title: 'Membership, quietly done', text: 'Earn points on completed orders and redeem them for credit.' },
  { icon: 'truck', title: 'Delivery or studio pickup', text: 'Complimentary delivery on orders over ฿1,500.' },
];

async function copyCode(code: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(code);
    toast.success('Code copied', `${code} is ready to paste at checkout.`);
  } catch {
    toast.info('Copy this code', code);
  }
}
</script>

<template>
  <div>
    <section class="hero" aria-labelledby="hero-title">
      <div class="hero-grid">
        <div class="hero-copy">
          <span class="eyebrow">Beauty &amp; wellness · Sukhumvit, Bangkok</span>
          <h1 id="hero-title">A quieter kind of <em>radiance.</em></h1>
          <p>
            Considered facials, massage and body rituals in a calm Sukhumvit studio — and a small collection of formulas to carry the feeling home.
          </p>
          <div class="hero-actions">
            <NuxtLink to="/shop" class="btn btn-primary btn-lg">Shop the collection</NuxtLink>
            <NuxtLink to="/booking" class="btn btn-outline btn-lg">Book a treatment</NuxtLink>
          </div>
          <div class="hero-proof">
            <div><strong>12</strong><span>Studio treatments</span></div>
            <div><strong>28</strong><span>Considered formulas</span></div>
            <div><strong>9</strong><span>Therapists &amp; aestheticians</span></div>
            <div><strong>7 days</strong><span>Open every day</span></div>
          </div>
        </div>
        <div class="hero-visual">
          <img src="/images/site/hero.jpg" alt="A guest relaxing during a SEREIN facial ritual" width="1400" height="1600" fetchpriority="high" />
          <span class="hero-side-note">Serein — a calm after rain</span>
          <div class="hero-card">
            <span class="eyebrow no-rule">This week's ritual</span>
            <strong>Signature Radiance Facial</strong>
            <p>60 minutes · ฿2,800 · ฿800 deposit to reserve your time.</p>
          </div>
        </div>
      </div>
    </section>

    <section class="marquee-strip" aria-label="Studio benefits">
      <div class="wrap">
        <div class="marquee-inner">
          <div v-for="value in values" :key="value.title" class="marquee-item">
            <UiIcon :name="value.icon" :size="22" />
            <div>
              <strong>{{ value.title }}</strong>
              <span>{{ value.text }}</span>
            </div>
          </div>
        </div>
      </div>
    </section>

    <div v-if="pending && !data" class="wrap section">
      <div class="loading-block"><span class="spinner" /> Preparing the studio…</div>
    </div>
    <div v-else-if="error" class="wrap section">
      <div class="empty-state">
        <h3>We couldn't load the studio just now.</h3>
        <p>{{ error.message || 'Please try again in a moment.' }}</p>
        <button type="button" class="btn btn-primary btn-sm" @click="refresh()">Try again</button>
      </div>
    </div>

    <template v-else-if="data">
      <section class="section" aria-labelledby="featured-title">
        <div class="wrap">
          <div class="section-head">
            <div>
              <span class="eyebrow">The collection</span>
              <h2 id="featured-title">Formulas for the quiet moments.</h2>
            </div>
            <NuxtLink to="/shop" class="btn-link">View all products <UiIcon name="arrow-right" :size="15" /></NuxtLink>
          </div>
          <div v-if="data.products.length" class="product-grid">
            <ProductCard v-for="product in data.products.slice(0, 4)" :key="product.id" :product="product" />
          </div>
          <div v-else class="empty-state panel">
            <h3>The shelves are being restocked.</h3>
            <p>New formulas will appear here as soon as they are added.</p>
          </div>
        </div>
      </section>

      <section class="section-tight" aria-labelledby="categories-title">
        <div class="wrap">
          <div class="section-head">
            <div>
              <span class="eyebrow">Shop by ritual</span>
              <h2 id="categories-title" style="font-size: clamp(30px, 3vw, 42px)">Find your starting point.</h2>
            </div>
          </div>
          <div class="home-categories">
            <NuxtLink v-for="category in data.categories" :key="category.id" :to="{ path: '/shop', query: { category: category.slug } }" class="home-category">
              <img :src="category.imageUrl || '/images/products/serum.jpg'" :alt="category.name" loading="lazy" width="500" height="650" />
              <span>{{ category.name }}<small>{{ category.productCount }} formula{{ category.productCount === 1 ? '' : 's' }}</small></span>
            </NuxtLink>
          </div>
        </div>
      </section>

      <section class="section section-surface" aria-labelledby="treatments-title">
        <div class="wrap">
          <div class="section-head">
            <div>
              <span class="eyebrow">The treatment menu</span>
              <h2 id="treatments-title">Time that is entirely yours.</h2>
              <p class="lead" style="margin-top: 14px">Every appointment begins with a short consultation, so pressure, products and pace suit you on the day.</p>
            </div>
            <NuxtLink to="/services" class="btn-link">Explore all treatments <UiIcon name="arrow-right" :size="15" /></NuxtLink>
          </div>
          <div v-if="featuredServices.length" class="service-grid">
            <ServiceCard v-for="service in featuredServices" :key="service.id" :service="service" />
          </div>
          <div v-else class="empty-state panel">
            <h3>Our treatment menu is being updated.</h3>
            <p>Please check back shortly or contact the studio.</p>
          </div>
        </div>
      </section>

      <section class="section" aria-labelledby="story-title">
        <div class="wrap story-grid">
          <div class="story-visual">
            <img src="/images/site/story.jpg" alt="Warm towels and botanicals prepared for a treatment at SEREIN" width="900" height="1125" loading="lazy" />
            <div class="story-stamp"><strong>S</strong>One studio<br />Bangkok</div>
          </div>
          <div class="story-copy">
            <span class="eyebrow">The SEREIN way</span>
            <h2 id="story-title">Less noise. More ritual.</h2>
            <p class="lead">Serein is the calm light that falls after rain. We built the studio around that feeling: soft light, warm hands, and treatments that make room for you to slow down.</p>
            <p class="muted">Our aestheticians and therapists work as one small team, so your skin and body are treated as a whole — not a menu of add-ons.</p>
            <div class="story-points">
              <div class="story-point">
                <span>01</span>
                <div><strong>Skin first, always</strong><p>Barrier-friendly protocols that respect what your skin can take today.</p></div>
              </div>
              <div class="story-point">
                <span>02</span>
                <div><strong>Time to settle</strong><p>Generous appointment windows and a consultation before every treatment.</p></div>
              </div>
              <div class="story-point">
                <span>03</span>
                <div><strong>The ritual continues at home</strong><p>A short, realistic home plan — never a shelf of things you won't use.</p></div>
              </div>
            </div>
            <NuxtLink to="/about" class="btn-link" style="margin-top: 24px">Read our story <UiIcon name="arrow-right" :size="15" /></NuxtLink>
          </div>
        </div>
      </section>

      <section class="section-tight">
        <div class="wrap">
          <div v-if="primaryPromo" class="promo-band">
            <div>
              <span class="eyebrow" style="color: #d9c5ac">A quiet welcome</span>
              <h2>{{ primaryPromo.name }}</h2>
              <p>{{ primaryPromo.description || 'A little something to begin your SEREIN ritual.' }} Apply at checkout on orders over {{ fmt.money(primaryPromo.minSpend) }}.</p>
              <div class="promo-code-row">
                <span class="promo-code">Code <strong>{{ primaryPromo.code }}</strong></span>
                <button type="button" class="btn btn-outline-light btn-sm" @click="copyCode(primaryPromo.code)">
                  <UiIcon name="copy" :size="14" /> Copy code
                </button>
              </div>
            </div>
            <div style="position: relative; z-index: 1; display: flex; flex-direction: column; gap: 10px; align-items: flex-start">
              <p style="margin-top: 0">New to the studio? Start with the collection, or let us recommend a treatment.</p>
              <div class="flex gap-8 wrap-flex">
                <NuxtLink to="/shop" class="btn btn-bronze">Shop now</NuxtLink>
                <NuxtLink to="/promotions" class="btn btn-outline-light">All offers</NuxtLink>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section class="section section-sage" aria-labelledby="notes-title">
        <div class="wrap">
          <div class="section-head section-head-center">
            <div>
              <span class="eyebrow no-rule">In their words</span>
              <h2 id="notes-title">Notes from our demo guests.</h2>
              <p class="lead" style="margin-top: 12px">Seeded sample reviews for this demonstration build — real reviews will appear here as guests share them.</p>
            </div>
          </div>
          <div v-if="data.testimonials.length" class="testimonial-grid">
            <figure v-for="review in data.testimonials" :key="review.id" class="testimonial">
              <div class="testimonial-stars" role="img" :aria-label="`${review.rating} out of 5`">
                <UiIcon v-for="n in review.rating" :key="n" name="star" :size="13" />
              </div>
              <blockquote>“{{ review.quote }}”</blockquote>
              <figcaption>
                <strong>{{ review.customerName }}</strong>
                <span>{{ review.caption }}</span>
              </figcaption>
            </figure>
          </div>
          <div v-else class="empty-state panel">
            <h3>Guest notes are on their way.</h3>
            <p>Reviews will appear here once they are published by the studio.</p>
          </div>
        </div>
      </section>

      <section class="section" aria-labelledby="booking-cta-title">
        <div class="wrap">
          <div class="cta-split">
            <div class="cta-split-copy">
              <span class="eyebrow" style="color: #d9c5ac">Your appointment</span>
              <h2 id="booking-cta-title">Reserve an hour for yourself.</h2>
              <p>Choose a treatment, pick your therapist and a time that suits you. A 10-minute hold secures your slot while you pay the deposit (demo / sandbox).</p>
              <div class="flex gap-12 wrap-flex" style="margin-top: 28px">
                <NuxtLink to="/booking" class="btn btn-bronze btn-lg">Book a treatment</NuxtLink>
                <NuxtLink to="/services" class="btn btn-outline-light btn-lg">Browse treatments</NuxtLink>
              </div>
            </div>
            <div class="cta-split-media">
              <img src="/images/site/booking.jpg" alt="A calm treatment room prepared with folded towels" width="1200" height="1000" loading="lazy" />
            </div>
          </div>
        </div>
      </section>

      <section class="section section-surface" aria-labelledby="visit-title">
        <div class="wrap visit-grid">
          <div>
            <span class="eyebrow">Visit the studio</span>
            <h2 id="visit-title" style="font-size: clamp(36px, 4vw, 54px); margin: 14px 0 18px">A quiet corner of Sukhumvit.</h2>
            <p class="lead">Find us on Sukhumvit Soi 31 in Watthana, a short walk from BTS Phrom Phong. Arrive ten minutes early for tea and a consultation.</p>
            <ul class="visit-hours">
              <li><span>Monday – Friday</span><span>10:00 – 20:00</span></li>
              <li><span>Saturday – Sunday</span><span>10:00 – 20:00</span></li>
              <li><span>Address</span><span>{{ business?.branch?.address ?? 'Sukhumvit Soi 31, Watthana, Bangkok' }}</span></li>
              <li><span>Contact</span><span>{{ business?.email ?? 'hello@serein.example' }} · {{ business?.phone ?? '+66 00 000 0000' }}</span></li>
            </ul>
            <div class="flex gap-12 wrap-flex" style="margin-top: 24px">
              <NuxtLink to="/contact" class="btn btn-outline btn-sm">Contact &amp; directions</NuxtLink>
              <NuxtLink to="/locations" class="btn-link">Studio details <UiIcon name="arrow-right" :size="15" /></NuxtLink>
            </div>
          </div>
          <div class="visit-media">
            <img src="/images/site/interior.jpg" alt="The light-filled reception area at SEREIN Studio" width="1100" height="760" loading="lazy" />
          </div>
        </div>
      </section>
    </template>
  </div>
</template>
