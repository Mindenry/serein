<script setup lang="ts">
import type { QuoteResult } from '@serein/types';

const api = useApi();
const cart = useCart();
const fmt = useFormat();

const couponState = useState<string>('cart:coupon', () => '');
const couponDraft = ref(couponState.value);
const quote = ref<QuoteResult | null>(null);
const loading = ref(false);
const error = ref('');

const cartKey = computed(() => cart.items.value.map((item) => `${item.variantId}:${item.quantity}`).sort().join('|'));
const lineFor = (variantId: string) => quote.value?.lines.find((line) => line.variantId === variantId) ?? null;
const hasStockIssue = computed(() => Boolean(quote.value?.lines.some((line) => !line.inStock)));

async function loadQuote(): Promise<void> {
  error.value = '';
  if (cart.items.value.length === 0) {
    quote.value = null;
    loading.value = false;
    return;
  }
  loading.value = true;
  try {
    const result = await api.post<QuoteResult>('/checkout/quote', {
      items: cart.items.value.map((item) => ({ variantId: item.variantId, quantity: item.quantity })),
      fulfillmentType: 'DELIVERY',
      couponCode: couponState.value || undefined,
    });
    quote.value = result;
    // Refresh local display prices and availability from the server quote.
    cart.replace(
      cart.items.value.map((item) => {
        const line = result.lines.find((entry) => entry.variantId === item.variantId);
        return line
          ? { ...item, priceMinor: line.unitPriceMinor, maxQuantity: line.availableQuantity, productName: line.productName, variantName: line.variantName, imageUrl: line.imageUrl }
          : item;
      }),
    );
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'We could not refresh your bag.';
  } finally {
    loading.value = false;
  }
}

watch([cartKey, couponState], () => void loadQuote(), { immediate: true, flush: 'post' });

function applyCoupon(): void {
  const code = couponDraft.value.trim().toUpperCase();
  couponDraft.value = code;
  const previous = couponState.value;
  couponState.value = code;
  if (code === previous) void loadQuote();
}

function removeCoupon(): void {
  couponDraft.value = '';
  couponState.value = '';
}

useHead({ title: 'Your bag' });
</script>

<template>
  <div>
    <section class="page-hero" style="padding-bottom: 36px">
      <div class="wrap" data-reveal>
        <nav class="breadcrumbs" aria-label="Breadcrumbs">
          <NuxtLink to="/">Home</NuxtLink><UiIcon name="chevron-right" :size="11" /><span aria-current="page">Bag</span>
        </nav>
        <span class="eyebrow" style="margin-top: 20px">Your selection</span>
        <h1 style="font-size: clamp(44px, 6vw, 78px); margin-top: 12px">Your bag.</h1>
      </div>
    </section>

    <section class="section-tight" style="padding-top: 28px">
      <div class="wrap">
        <div v-if="cart.items.value.length === 0" key="cart-empty" class="empty-state panel" data-reveal>
          <UiIcon name="bag" :size="30" />
          <h3>Your bag is waiting.</h3>
          <p>Explore the collection and add a formula or two — your selection will be kept on this device.</p>
          <NuxtLink to="/shop" class="btn btn-primary btn-sm">Shop the collection</NuxtLink>
        </div>

        <div v-else key="cart-grid" class="cart-grid">
          <div>
            <div class="flex between items-center wrap-flex gap-12" style="margin-bottom: 14px">
              <h2 class="serif" style="font-size: 30px">{{ cart.itemCount.value }} item{{ cart.itemCount.value === 1 ? '' : 's' }}</h2>
              <NuxtLink to="/shop" class="btn-link"><UiIcon name="arrow-left" :size="15" /> Continue shopping</NuxtLink>
            </div>
            <div class="cart-lines">
              <article v-for="item in cart.items.value" :key="item.variantId" class="cart-line">
                <NuxtLink :to="`/shop/${item.slug}`">
                  <img :src="item.imageUrl || '/images/products/serum.jpg'" :alt="item.productName" width="92" height="112" />
                </NuxtLink>
                <div>
                  <span class="product-cat">{{ item.productName }}</span>
                  <h3><NuxtLink :to="`/shop/${item.slug}`">{{ item.variantName }}</NuxtLink></h3>
                  <p class="cart-meta">
                    {{ lineFor(item.variantId) ? fmt.minorToTHB(lineFor(item.variantId)!.unitPriceMinor) : fmt.minorToTHB(item.priceMinor) }} each
                    <template v-if="lineFor(item.variantId)"> · {{ lineFor(item.variantId)!.sku }}</template>
                  </p>
                  <p v-if="lineFor(item.variantId) && !lineFor(item.variantId)!.inStock" class="error-text" style="margin-top: 6px" role="alert">
                    Only {{ lineFor(item.variantId)!.availableQuantity }} available. Reduce the quantity or remove this item to continue.
                  </p>
                  <div class="cart-line-controls">
                    <QuantityStepper
                      :model-value="item.quantity"
                      :min="1"
                      :max="Math.max(1, Math.min(50, lineFor(item.variantId)?.availableQuantity ?? item.maxQuantity ?? 50))"
                      small
                      :label="`${item.productName} quantity`"
                      @update:model-value="(value) => cart.updateQuantity(item.variantId, value)"
                    />
                    <button type="button" class="btn-link" style="color: var(--muted); min-height: 0" @click="cart.remove(item.variantId)">
                      <UiIcon name="trash" :size="14" /> Remove
                    </button>
                  </div>
                </div>
                <div class="cart-line-price">
                  {{ lineFor(item.variantId) ? fmt.minorToTHB(lineFor(item.variantId)!.lineTotalMinor) : fmt.minorToTHB(item.priceMinor * item.quantity) }}
                </div>
              </article>
            </div>
            <p class="hint" style="margin-top: 14px">Taxes included. Delivery is complimentary on orders over {{ quote ? fmt.minorToTHB(quote.freeShippingThresholdMinor) : '฿1,500' }}; otherwise {{ fmt.minorToTHB(6000) }} for delivery. Store pickup is free.</p>
          </div>

          <aside class="summary-card" aria-label="Order summary">
            <h2>Order summary</h2>
            <p v-if="error" class="form-error" role="alert" style="margin-bottom: 12px">{{ error }}</p>
            <div v-if="quote" class="stack-sm">
              <div class="summary-row"><span>Subtotal</span><span>{{ fmt.minorToTHB(quote.subtotalMinor) }}</span></div>
              <div v-if="quote.discountMinor > 0" class="summary-row discount"><span>Discount ({{ quote.coupon?.code }})</span><span>−{{ fmt.minorToTHB(quote.discountMinor) }}</span></div>
              <div class="summary-row"><span>Delivery (standard)</span><span>{{ quote.shippingMinor === 0 ? 'Complimentary' : fmt.minorToTHB(quote.shippingMinor) }}</span></div>
              <div class="summary-total"><span>Estimated total</span><strong>{{ fmt.minorToTHB(quote.totalMinor) }}</strong></div>
            </div>
            <div v-else-if="loading" class="loading-block" style="padding: 24px 0"><span class="spinner" /> Calculating…</div>
            <div v-else class="loading-block" style="padding: 24px 0">Summary unavailable.</div>

            <form class="coupon-form" novalidate @submit.prevent="applyCoupon">
              <label for="coupon-code" class="sr-only">Discount code</label>
              <input id="coupon-code" v-model="couponDraft" class="input" type="text" placeholder="Discount code" autocomplete="off" maxlength="40" />
              <button type="submit" class="btn btn-outline btn-sm" :disabled="loading || !couponDraft.trim()">Apply</button>
            </form>
            <p v-if="quote?.couponError" class="error-text" role="alert" style="margin-top: 6px">{{ quote.couponError }}</p>
            <p v-else-if="quote?.coupon" class="form-success" style="margin-top: 8px; font-size: 12.5px">
              <UiIcon name="check" :size="15" style="flex-shrink: 0; margin-top: 2px" /> {{ quote.coupon.message }}
              <button type="button" class="btn-link" style="min-height: 0; margin-left: 4px; font-size: 12px" @click="removeCoupon">Remove</button>
            </p>
            <p v-else class="hint" style="margin-top: 6px">New here? Try <strong>WELCOME10</strong> for 10% off orders over ฿500.</p>

            <div v-if="hasStockIssue" class="notice danger" style="margin-top: 14px; font-size: 12.5px">
              <UiIcon name="alert" :size="16" style="flex-shrink: 0; margin-top: 1px" />
              <span>Some items exceed available stock. Adjust quantities in your bag before checking out.</span>
            </div>

            <NuxtLink
              v-if="quote && !hasStockIssue"
              to="/checkout"
              class="btn btn-primary btn-block btn-lg"
              style="margin-top: 18px"
            >
              Proceed to checkout <UiIcon name="arrow-right" :size="16" />
            </NuxtLink>
            <button v-else type="button" class="btn btn-primary btn-block btn-lg" style="margin-top: 18px" disabled>
              {{ hasStockIssue ? 'Adjust your bag to continue' : 'Preparing checkout…' }}
            </button>
            <p class="hint" style="text-align: center; margin-top: 12px">Secure checkout · sandbox payment only · no real money is taken</p>
          </aside>
        </div>
      </div>
    </section>
  </div>
</template>
