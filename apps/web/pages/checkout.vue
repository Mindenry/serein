<script setup lang="ts">
import type { Address, OrderDetail, QuoteResult } from '@serein/types';

definePageMeta({ middleware: 'auth' });

const api = useApi();
const auth = useAuth();
const cart = useCart();
const fmt = useFormat();
const toast = useToast();
const { data: business } = await useSiteBusiness();

const couponState = useState<string>('cart:coupon', () => '');
const items = computed(() => cart.items.value);
const cartKey = computed(() => items.value.map((item) => `${item.variantId}:${item.quantity}`).sort().join('|'));

const addresses = ref<Address[]>([]);
const addressesLoaded = ref(false);
const addressMode = ref<'saved' | 'new'>('new');
const selectedAddressId = ref<string | null>(null);
const saveAddress = ref(true);
const fulfillmentType = ref<'DELIVERY' | 'PICKUP'>('DELIVERY');
const paymentMethod = ref<'BANK_TRANSFER' | 'PROMPTPAY_QR' | 'SANDBOX_CARD'>('BANK_TRANSFER');
const note = ref('');
const quote = ref<QuoteResult | null>(null);
const quoteLoading = ref(false);
const quoteError = ref('');
const submitting = ref(false);
const submitError = ref('');
const idempotencyKey = ref('');

const newAddress = reactive({
  label: 'Home',
  recipientName: auth.user.value?.fullName ?? '',
  phone: auth.user.value?.phone ?? '',
  line1: '',
  line2: '',
  subdistrict: '',
  district: '',
  province: 'Bangkok',
  postalCode: '',
});

const hasStockIssue = computed(() => Boolean(quote.value?.lines.some((line) => !line.inStock)));
const canPlace = computed(() => Boolean(quote.value && !hasStockIssue.value && items.value.length > 0 && !quoteLoading.value));
const settings = computed(() => business.value?.settings ?? {});
const pickupInstructions = computed(() => String(settings.value.pickupInstructions ?? 'Collect at SEREIN Studio, Sukhumvit Soi 31, Bangkok. Bring your order number.'));

function newKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `chk-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

async function loadAddresses(): Promise<void> {
  try {
    const result = await api.get<Address[]>('/me/addresses');
    addresses.value = result;
    if (result.length > 0) {
      addressMode.value = 'saved';
      selectedAddressId.value = result.find((address) => address.isDefault)?.id ?? result[0]?.id ?? '';
    }
  } catch {
    addresses.value = [];
  } finally {
    addressesLoaded.value = true;
  }
}

async function loadQuote(): Promise<void> {
  quoteError.value = '';
  if (items.value.length === 0) {
    quote.value = null;
    return;
  }
  quoteLoading.value = true;
  try {
    quote.value = await api.post<QuoteResult>('/checkout/quote', {
      items: items.value.map((item) => ({ variantId: item.variantId, quantity: item.quantity })),
      fulfillmentType: fulfillmentType.value,
      couponCode: couponState.value || undefined,
    });
  } catch (error) {
    quoteError.value = error instanceof Error ? error.message : 'Could not price your order.';
  } finally {
    quoteLoading.value = false;
  }
}

watch([cartKey, fulfillmentType, couponState], () => void loadQuote(), { immediate: true, flush: 'post' });

onMounted(() => {
  idempotencyKey.value = newKey();
  void loadAddresses();
});

function useSavedAddress(id: string): void {
  addressMode.value = 'saved';
  selectedAddressId.value = id;
}

function buildShippingAddress(): Record<string, string> {
  return {
    recipientName: newAddress.recipientName.trim(),
    phone: newAddress.phone.trim(),
    line1: newAddress.line1.trim(),
    ...(newAddress.line2.trim() ? { line2: newAddress.line2.trim() } : {}),
    subdistrict: newAddress.subdistrict.trim(),
    district: newAddress.district.trim(),
    province: newAddress.province.trim(),
    postalCode: newAddress.postalCode.trim(),
  };
}

async function placeOrder(): Promise<void> {
  submitError.value = '';
  if (!canPlace.value) return;
  if (!idempotencyKey.value) idempotencyKey.value = newKey();
  submitting.value = true;
  try {
    const payload: Record<string, unknown> = {
      items: items.value.map((item) => ({ variantId: item.variantId, quantity: item.quantity })),
      fulfillmentType: fulfillmentType.value,
      paymentMethod: paymentMethod.value,
      couponCode: couponState.value || undefined,
      customerNote: note.value.trim() || undefined,
    };
    if (fulfillmentType.value === 'DELIVERY') {
      if (addressMode.value === 'saved') {
        if (!selectedAddressId.value) {
          submitError.value = 'Choose a delivery address.';
          return;
        }
        payload.addressId = selectedAddressId.value;
      } else if (saveAddress.value) {
        const created = await api.post<Address>('/me/addresses', { ...newAddress, isDefault: addresses.value.length === 0 });
        payload.addressId = created.id;
      } else {
        payload.shippingAddress = buildShippingAddress();
      }
    }
    const order = await api.post<OrderDetail>('/orders', payload, { headers: { 'Idempotency-Key': idempotencyKey.value } });
    cart.clear();
    couponState.value = '';
    toast.success('Order placed', `Order ${order.orderNumber} is reserved. Submit your payment slip to continue.`);
    await navigateTo(`/account/orders/${order.id}?placed=1`);
  } catch (error) {
    submitError.value = error instanceof Error ? error.message : 'We could not place your order. Please try again.';
    if (error instanceof ApiRequestError && error.status >= 400 && error.status < 500) {
      idempotencyKey.value = newKey();
      if (['OUT_OF_STOCK', 'COUPON_INVALID', 'COUPON_MIN_SPEND', 'COUPON_EXHAUSTED'].includes(error.code)) void loadQuote();
    }
  } finally {
    submitting.value = false;
  }
}

useHead({ title: 'Checkout' });
</script>

<template>
  <div>
    <section class="page-hero" style="padding-bottom: 32px">
      <div class="wrap" data-reveal>
        <nav class="breadcrumbs" aria-label="Breadcrumbs">
          <NuxtLink to="/">Home</NuxtLink><UiIcon name="chevron-right" :size="11" />
          <NuxtLink to="/cart">Bag</NuxtLink><UiIcon name="chevron-right" :size="11" /><span aria-current="page">Checkout</span>
        </nav>
        <span class="eyebrow" style="margin-top: 20px">Secure checkout</span>
        <h1 style="font-size: clamp(42px, 5.4vw, 72px); margin-top: 12px">Almost yours.</h1>
      </div>
    </section>

    <section class="section-tight" style="padding-top: 26px">
      <div class="wrap">
        <div v-if="items.length === 0" class="empty-state panel" data-reveal>
          <UiIcon name="bag" :size="30" />
          <h3>Your bag is empty.</h3>
          <p>Add something from the collection before heading to checkout.</p>
          <NuxtLink to="/shop" class="btn btn-primary btn-sm">Shop the collection</NuxtLink>
        </div>

        <form v-else class="checkout-grid" novalidate @submit.prevent="placeOrder">
          <div>
            <section class="checkout-section" aria-labelledby="fulfil-title">
              <h2 id="fulfil-title">How would you like to receive it?</h2>
              <p>Orders are prepared at our Sukhumvit studio within one working day.</p>
              <div class="choice-grid" role="radiogroup" aria-labelledby="fulfil-title">
                <label class="choice-card" :class="{ active: fulfillmentType === 'DELIVERY' }">
                  <input v-model="fulfillmentType" type="radio" name="fulfilment" value="DELIVERY" />
                  <span><strong>Delivery</strong><span>Complimentary over {{ quote ? fmt.minorToTHB(quote.freeShippingThresholdMinor) : '฿1,500' }}, otherwise ฿60.</span></span>
                </label>
                <label class="choice-card" :class="{ active: fulfillmentType === 'PICKUP' }">
                  <input v-model="fulfillmentType" type="radio" name="fulfilment" value="PICKUP" />
                  <span><strong>Studio pickup</strong><span>Free · collect from Sukhumvit Soi 31 during studio hours.</span></span>
                </label>
              </div>
            </section>

            <section v-if="fulfillmentType === 'DELIVERY'" class="checkout-section" aria-labelledby="address-title">
              <h2 id="address-title">Delivery address</h2>
              <p>We only use this address to deliver your order.</p>

              <div v-if="!addressesLoaded" class="loading-block" style="padding: 16px 0"><span class="spinner" /> Loading saved addresses…</div>

              <template v-else>
                <div v-if="addresses.length > 0 && addressMode === 'saved'" class="stack-sm">
                  <label v-for="address in addresses" :key="address.id" class="saved-address" :class="{ active: selectedAddressId === address.id }">
                    <input type="radio" name="saved-address" :value="address.id" :checked="selectedAddressId === address.id" @change="useSavedAddress(address.id)" />
                    <span>
                      <strong>{{ address.label }} · {{ address.recipientName }}</strong><br />
                      {{ address.line1 }}{{ address.line2 ? `, ${address.line2}` : '' }}, {{ address.subdistrict }}, {{ address.district }}, {{ address.province }} {{ address.postalCode }}<br />
                      {{ address.phone }}
                      <span v-if="address.isDefault" class="badge neutral" style="margin-left: 6px">Default</span>
                    </span>
                  </label>
                  <div style="margin-top: 12px">
                    <button type="button" class="btn btn-outline btn-sm" @click="addressMode = 'new'"><UiIcon name="plus" :size="14" /> Use a new address</button>
                  </div>
                </div>

                <div v-else>
                  <div v-if="addresses.length > 0" style="margin-bottom: 14px">
                    <button type="button" class="btn-link" @click="addressMode = 'saved'"><UiIcon name="arrow-left" :size="14" /> Use a saved address</button>
                  </div>
                  <div class="form-grid">
                    <div class="field">
                      <label class="label" for="co-recipient">Recipient name <span class="req">*</span></label>
                      <input id="co-recipient" v-model="newAddress.recipientName" class="input" type="text" autocomplete="name" required minlength="2" maxlength="100" />
                    </div>
                    <div class="field">
                      <label class="label" for="co-phone">Phone <span class="req">*</span></label>
                      <input id="co-phone" v-model="newAddress.phone" class="input" type="tel" autocomplete="tel" required placeholder="+66 08 000 0000" />
                    </div>
                    <div class="field span-2">
                      <label class="label" for="co-line1">Address line 1 <span class="req">*</span></label>
                      <input id="co-line1" v-model="newAddress.line1" class="input" type="text" autocomplete="address-line1" required placeholder="House / building, street, soi" />
                    </div>
                    <div class="field span-2">
                      <label class="label" for="co-line2">Address line 2 <span class="muted">(optional)</span></label>
                      <input id="co-line2" v-model="newAddress.line2" class="input" type="text" autocomplete="address-line2" placeholder="Apartment, floor, unit" />
                    </div>
                    <div class="field">
                      <label class="label" for="co-subdistrict">Subdistrict <span class="req">*</span></label>
                      <input id="co-subdistrict" v-model="newAddress.subdistrict" class="input" type="text" autocomplete="address-level3" required />
                    </div>
                    <div class="field">
                      <label class="label" for="co-district">District <span class="req">*</span></label>
                      <input id="co-district" v-model="newAddress.district" class="input" type="text" autocomplete="address-level2" required />
                    </div>
                    <div class="field">
                      <label class="label" for="co-province">Province <span class="req">*</span></label>
                      <input id="co-province" v-model="newAddress.province" class="input" type="text" autocomplete="address-level1" required />
                    </div>
                    <div class="field">
                      <label class="label" for="co-postal">Postal code <span class="req">*</span></label>
                      <input id="co-postal" v-model="newAddress.postalCode" class="input" type="text" inputmode="numeric" autocomplete="postal-code" required pattern="\d{5}" maxlength="5" placeholder="10110" />
                    </div>
                    <label class="check span-2">
                      <input v-model="saveAddress" type="checkbox" />
                      <span>Save this address to my account for next time</span>
                    </label>
                  </div>
                </div>
              </template>
            </section>

            <section v-else class="checkout-section" aria-labelledby="pickup-title">
              <h2 id="pickup-title">Studio pickup</h2>
              <p>Collect your order from the studio — we will let you know when it is ready.</p>
              <div class="notice info">
                <UiIcon name="store" :size="18" style="flex-shrink: 0; margin-top: 2px" />
                <span>{{ pickupInstructions }}</span>
              </div>
            </section>

            <section class="checkout-section" aria-labelledby="payment-title">
              <h2 id="payment-title">Payment method</h2>
              <p>This build uses a clearly labelled sandbox. After placing your order, submit a demo slip on the order page for staff review.</p>
              <div class="choice-grid" role="radiogroup" aria-labelledby="payment-title">
                <label class="choice-card" :class="{ active: paymentMethod === 'BANK_TRANSFER' }">
                  <input v-model="paymentMethod" type="radio" name="payment" value="BANK_TRANSFER" />
                  <span><strong>Bank transfer (demo)</strong><span>Upload a sample slip and enter a unique transfer reference.</span></span>
                </label>
                <label class="choice-card" :class="{ active: paymentMethod === 'PROMPTPAY_QR' }">
                  <input v-model="paymentMethod" type="radio" name="payment" value="PROMPTPAY_QR" />
                  <span><strong>PromptPay QR (demo)</strong><span>A sandbox QR that cannot be paid by a banking app.</span></span>
                </label>
                <label class="choice-card" :class="{ active: paymentMethod === 'SANDBOX_CARD' }">
                  <input v-model="paymentMethod" type="radio" name="payment" value="SANDBOX_CARD" />
                  <span><strong>Sandbox card</strong><span>No card details, no charge — submit for staff review.</span></span>
                </label>
              </div>
              <div class="field" style="margin-top: 18px">
                <label class="label" for="co-note">Order note <span class="muted">(optional)</span></label>
                <textarea id="co-note" v-model="note" class="textarea" rows="3" maxlength="500" placeholder="Delivery instructions or anything we should know?" />
              </div>
            </section>
          </div>

          <aside class="summary-card" aria-label="Order summary">
            <h2>Your order</h2>
            <div v-if="quote">
              <div v-for="line in quote.lines" :key="line.variantId" class="order-mini">
                <img :src="line.imageUrl || '/images/products/serum.jpg'" :alt="line.productName" width="52" height="62" />
                <div>
                  <strong>{{ line.productName }}</strong>
                  <span>{{ line.variantName }} · Qty {{ line.quantity }}</span>
                  <span v-if="!line.inStock" class="error-text" style="display: block">Only {{ line.availableQuantity }} available</span>
                </div>
                <span style="font-weight: 500; white-space: nowrap">{{ fmt.minorToTHB(line.lineTotalMinor) }}</span>
              </div>
              <div class="stack-sm" style="margin-top: 14px">
                <div class="summary-row"><span>Subtotal</span><span>{{ fmt.minorToTHB(quote.subtotalMinor) }}</span></div>
                <div v-if="quote.discountMinor > 0" class="summary-row discount"><span>Discount ({{ quote.coupon?.code }})</span><span>−{{ fmt.minorToTHB(quote.discountMinor) }}</span></div>
                <div class="summary-row"><span>{{ fulfillmentType === 'PICKUP' ? 'Pickup' : 'Delivery' }}</span><span>{{ quote.shippingMinor === 0 ? 'Complimentary' : fmt.minorToTHB(quote.shippingMinor) }}</span></div>
                <div class="summary-total"><span>Total</span><strong>{{ fmt.minorToTHB(quote.totalMinor) }}</strong></div>
              </div>
              <p v-if="quote.couponError" class="error-text" role="alert" style="margin-top: 8px">{{ quote.couponError }}</p>
            </div>
            <div v-else-if="quoteLoading" class="loading-block"><span class="spinner" /> Pricing your order…</div>
            <p v-else-if="quoteError" class="form-error" role="alert">{{ quoteError }}</p>

            <p v-if="submitError" class="form-error" role="alert" style="margin-top: 14px">{{ submitError }}</p>
            <div v-if="hasStockIssue" class="notice danger" style="margin-top: 14px; font-size: 12.5px">
              <UiIcon name="alert" :size="16" style="flex-shrink: 0; margin-top: 1px" />
              <span>Some items exceed available stock. <NuxtLink to="/cart" style="text-decoration: underline">Update your bag</NuxtLink> to continue.</span>
            </div>

            <button type="submit" class="btn btn-primary btn-block btn-lg" style="margin-top: 18px" :disabled="submitting || !canPlace">
              <span v-if="submitting" class="spinner light" style="width: 15px; height: 15px" />
              {{ submitting ? 'Placing order…' : quote ? `Place order · ${fmt.minorToTHB(quote.totalMinor)}` : 'Place order' }}
            </button>
            <NuxtLink to="/cart" class="btn-link" style="margin-top: 14px; justify-content: center; width: 100%"><UiIcon name="arrow-left" :size="14" /> Edit bag</NuxtLink>
            <div class="sandbox-banner" style="margin: 18px 0 0">
              <UiIcon name="shield" :size="16" style="flex-shrink: 0; margin-top: 2px" />
              <span><strong>Safe to explore.</strong> Checkout creates a real order record in this demo database, but payments are sandbox-only and nothing is charged.</span>
            </div>
          </aside>
        </form>
      </div>
    </section>
  </div>
</template>
