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
  <div class="home-page">
    <section class="hero-stage" aria-labelledby="hero-title">
      <div class="wrap hero-stage-inner">
        <div class="hero-stage-copy">
          <div class="hero-meta">
            <span>Bangkok · Sukhumvit 31</span>
            <span class="hero-meta-rule" aria-hidden="true" />
            <span>Open daily · 10:00–20:00</span>
          </div>
          <h1 id="hero-title" class="hero-title">A quieter kind of <em>radiance.</em></h1>
          <p class="hero-lead">
            Considered facials, massage and body rituals in a calm Sukhumvit studio, and a small collection of formulas to carry the feeling home.
          </p>
          <div class="hero-stage-actions">
            <NuxtLink to="/booking" class="btn btn-lime btn-lg">Book a treatment <UiIcon name="arrow-right" :size="16" /></NuxtLink>
            <NuxtLink to="/shop" class="btn btn-outline-light btn-lg">Shop the collection</NuxtLink>
          </div>
          <div class="hero-stats">
            <div class="hero-stat"><strong>12</strong><span>Studio treatments</span></div>
            <div class="hero-stat"><strong>28</strong><span>Considered formulas</span></div>
            <div class="hero-stat"><strong>9</strong><span>Therapists &amp; aestheticians</span></div>
            <div class="hero-stat"><strong>7 days</strong><span>Open every day</span></div>
          </div>
        </div>

        <div class="hero-stage-visual">
          <figure class="hero-frame">
            <img src="/images/site/hero.jpg" alt="A guest relaxing during a SEREIN facial ritual" width="1400" height="1600" fetchpriority="high" />
            <figcaption class="hero-frame-caption">Serein — the calm light after rain</figcaption>
          </figure>

          <div class="hero-ritual-card">
            <div class="ritual-card-top">
              <span>This week's ritual</span>
              <span>60 min</span>
            </div>
            <strong>Signature Radiance Facial</strong>
            <p>฿2,800 · ฿800 deposit reserves your time.</p>
            <NuxtLink to="/services/signature-radiance-facial" class="btn-link">View treatment <UiIcon name="arrow-right" :size="14" /></NuxtLink>
          </div>
        </div>
      </div>
    </section>

    <section class="belief-rail" aria-label="Studio benefits">
      <div class="wrap belief-grid" data-stagger>
        <div v-for="(value, index) in values" :key="value.title" class="belief-item">
          <span class="belief-num">0{{ index + 1 }}</span>
          <span class="belief-icon"><UiIcon :name="value.icon" :size="19" /></span>
          <div>
            <strong>{{ value.title }}</strong>
            <span>{{ value.text }}</span>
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
      <section class="section home-collection" aria-labelledby="featured-title">
        <div class="wrap">
          <div class="section-head collection-head" data-reveal>
            <div>
              <h2 id="featured-title">Formulas for the quiet moments.</h2>
            </div>
            <NuxtLink to="/shop" class="btn-link">View all products <UiIcon name="arrow-right" :size="15" /></NuxtLink>
          </div>
          <div v-if="data.products.length" class="product-grid home-product-grid" data-stagger>
            <ProductCard v-for="(product, index) in data.products.slice(0, 4)" :key="product.id" :product="product" :class="{ 'featured-card': index === 0 }" />
          </div>
          <div v-else class="empty-state panel">
            <h3>The shelves are being restocked.</h3>
            <p>New formulas will appear here as soon as they are added.</p>
          </div>
        </div>
      </section>

      <section class="section-tight home-categories-section" aria-labelledby="categories-title">
        <div class="wrap">
          <div class="section-head collection-head" data-reveal>
            <div>
              <h2 id="categories-title">Find your starting point.</h2>
            </div>
            <NuxtLink to="/shop" class="btn-link">Browse the full range <UiIcon name="arrow-right" :size="15" /></NuxtLink>
          </div>
          <div class="home-categories" data-stagger>
            <NuxtLink v-for="category in data.categories" :key="category.id" :to="{ path: '/shop', query: { category: category.slug } }" class="home-category">
              <img :src="category.imageUrl || '/images/products/serum.jpg'" :alt="category.name" loading="lazy" width="500" height="650" />
              <span class="home-category-label">
                <strong>{{ category.name }}</strong>
                <small>{{ category.productCount }} formula{{ category.productCount === 1 ? '' : 's' }}</small>
              </span>
              <span class="home-category-arrow" aria-hidden="true"><UiIcon name="arrow-right" :size="16" /></span>
            </NuxtLink>
          </div>
        </div>
      </section>

      <section class="section section-dark home-treatments" aria-labelledby="treatments-title">
        <div class="wrap">
          <div class="section-head collection-head" data-reveal>
            <div>
              <h2 id="treatments-title">Time that is entirely yours.</h2>
              <p class="lead">Every appointment begins with a short consultation, so pressure, products and pace suit you on the day.</p>
            </div>
            <NuxtLink to="/services" class="btn-link">Explore all treatments <UiIcon name="arrow-right" :size="15" /></NuxtLink>
          </div>
          <div v-if="featuredServices.length" class="service-grid home-service-grid" data-stagger>
            <ServiceCard v-for="service in featuredServices" :key="service.id" :service="service" />
          </div>
          <div v-else class="empty-state panel">
            <h3>Our treatment menu is being updated.</h3>
            <p>Please check back shortly or contact the studio.</p>
          </div>
        </div>
      </section>

      <section class="section home-story" aria-labelledby="story-title">
        <div class="wrap story-grid">
          <div class="story-visual" data-reveal>
            <img src="/images/site/story.jpg" alt="Warm towels and botanicals prepared for a treatment at SEREIN" width="900" height="1125" loading="lazy" />
            <div class="story-stamp"><strong>S</strong><span>One studio<br />Bangkok</span></div>
          </div>
          <div class="story-copy" data-reveal style="--reveal-delay: 100ms">
            <h2 id="story-title">Less noise. More ritual.</h2>
            <p class="lead">Serein is the calm light that falls after rain. We built the studio around that feeling: soft light, warm hands, and treatments that make room for you to slow down.</p>
            <p class="muted">Our aestheticians and therapists work as one small team, so your skin and body are treated as a whole, never as a menu of add-ons.</p>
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
                <div><strong>The ritual continues at home</strong><p>A short, realistic home plan, never a shelf of things you won't use.</p></div>
              </div>
            </div>
            <NuxtLink to="/about" class="btn btn-outline">Read our story <UiIcon name="arrow-right" :size="15" /></NuxtLink>
          </div>
        </div>
      </section>

      <section v-if="primaryPromo" class="home-promo">
        <div class="wrap">
          <div class="promo-band" data-reveal>
            <div class="promo-copy">
              <h2>{{ primaryPromo.name }}</h2>
              <p>{{ primaryPromo.description || 'A little something to begin your SEREIN ritual.' }} Apply at checkout on orders over {{ fmt.money(primaryPromo.minSpend) }}.</p>
              <div class="promo-code-row">
                <span class="promo-code">Code <strong>{{ primaryPromo.code }}</strong></span>
                <button type="button" class="btn btn-outline-light btn-sm" @click="copyCode(primaryPromo.code)">
                  <UiIcon name="copy" :size="14" /> Copy code
                </button>
              </div>
            </div>
            <div class="promo-side">
              <p>New to the studio? Start with the collection, or let us recommend a treatment.</p>
              <div class="flex gap-8 wrap-flex">
                <NuxtLink to="/shop" class="btn btn-lime">Shop now</NuxtLink>
                <NuxtLink to="/promotions" class="btn btn-outline-light">All offers</NuxtLink>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section class="section home-notes" aria-labelledby="notes-title">
        <div class="wrap">
          <div class="notes-head" data-reveal>
            <h2 id="notes-title">Notes from our demo guests.</h2>
            <p class="lead">Seeded sample reviews for this demonstration build. Real reviews will appear here as guests share them.</p>
          </div>
          <div v-if="data.testimonials.length" class="testimonial-grid" data-stagger>
            <figure v-for="review in data.testimonials" :key="review.id" class="testimonial">
              <div class="testimonial-stars" role="img" :aria-label="`${review.rating} out of 5`">
                <UiIcon v-for="n in review.rating" :key="n" name="star" :size="14" />
              </div>
              <blockquote>{{ review.quote }}</blockquote>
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

      <section class="section home-cta" aria-labelledby="booking-cta-title">
        <div class="wrap">
          <div class="cta-split" data-reveal>
            <div class="cta-split-copy">
              <h2 id="booking-cta-title">Reserve an hour for yourself.</h2>
              <p>Choose a treatment, pick your therapist and a time that suits you. A 10-minute hold secures your slot while you pay the deposit (demo / sandbox).</p>
              <div class="flex gap-12 wrap-flex" style="margin-top: 30px">
                <NuxtLink to="/booking" class="btn btn-lime btn-lg">Book a treatment <UiIcon name="arrow-right" :size="16" /></NuxtLink>
                <NuxtLink to="/services" class="btn btn-outline-light btn-lg">Browse treatments</NuxtLink>
              </div>
            </div>
            <div class="cta-split-media">
              <img src="/images/site/booking.jpg" alt="A calm treatment room prepared with folded towels" width="1200" height="1000" loading="lazy" />
            </div>
          </div>
        </div>
      </section>

      <section class="section home-visit" aria-labelledby="visit-title">
        <div class="wrap visit-grid">
          <div class="visit-copy" data-reveal>
            <h2 id="visit-title">A quiet corner of Sukhumvit.</h2>
            <p class="lead">Find us on Sukhumvit Soi 31 in Watthana, a short walk from BTS Phrom Phong. Arrive ten minutes early for tea and a consultation.</p>
            <ul class="visit-hours">
              <li><span>Monday – Friday</span><span>10:00 – 20:00</span></li>
              <li><span>Saturday – Sunday</span><span>10:00 – 20:00</span></li>
              <li><span>Address</span><span>{{ business?.branch?.address ?? 'Sukhumvit Soi 31, Watthana, Bangkok' }}</span></li>
              <li><span>Contact</span><span>{{ business?.email ?? 'hello@serein.example' }} · {{ business?.phone ?? '+66 00 000 0000' }}</span></li>
            </ul>
            <div class="flex gap-12 wrap-flex" style="margin-top: 26px">
              <NuxtLink to="/contact" class="btn btn-primary btn-sm">Contact &amp; directions</NuxtLink>
              <NuxtLink to="/locations" class="btn-link">Studio details <UiIcon name="arrow-right" :size="15" /></NuxtLink>
            </div>
          </div>
          <div class="visit-media" data-reveal style="--reveal-delay: 100ms">
            <img src="/images/site/interior.jpg" alt="The light-filled reception area at SEREIN Studio" width="1100" height="760" loading="lazy" />
          </div>
        </div>
      </section>
    </template>
  </div>
</template>
