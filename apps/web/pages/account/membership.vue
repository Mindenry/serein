<script setup lang="ts">
import { MEMBERSHIP_TIER_THRESHOLDS } from '@serein/shared';
import type { MembershipSummary, Reward, RewardRedemption } from '@serein/types';

definePageMeta({ layout: 'account', middleware: 'auth' });

const api = useApi();
const fmt = useFormat();
const toast = useToast();
const confirmDialog = useConfirm();

interface RewardsResponse {
  pointsBalance: number;
  rewards: Reward[];
  redemptions: RewardRedemption[];
}

const { data, pending, error, refresh } = await useAsyncData('account:membership', async () => {
  const [membership, rewards] = await Promise.all([
    api.get<MembershipSummary>('/me/membership'),
    api.get<RewardsResponse>('/me/rewards'),
  ]);
  return { membership, rewards };
});

const redeemingId = ref<string | null>(null);
const redeemingError = ref('');

const tierProgress = computed(() => {
  const m = data.value?.membership;
  if (!m) return { percent: 0, current: 0, target: 0, label: '' };
  if (m.tier === 'GOLD') return { percent: 100, current: m.lifetimePoints, target: m.lifetimePoints, label: 'Highest tier reached' };
  const lower = m.tier === 'SILVER' ? MEMBERSHIP_TIER_THRESHOLDS.SILVER : 0;
  const upper = m.tier === 'SILVER' ? MEMBERSHIP_TIER_THRESHOLDS.GOLD : MEMBERSHIP_TIER_THRESHOLDS.SILVER;
  return {
    percent: Math.min(100, Math.round(((m.lifetimePoints - lower) / (upper - lower)) * 100)),
    current: m.lifetimePoints,
    target: upper,
    label: `${upper - m.lifetimePoints} lifetime points to ${m.tier === 'SILVER' ? 'Gold' : 'Silver'}`,
  };
});

async function redeem(reward: Reward): Promise<void> {
  if (!reward.canRedeem || redeemingId.value) return;
  const ok = await confirmDialog.confirm({
    title: `Redeem “${reward.name}”?`,
    message: `This will deduct ${reward.pointsCost} points and create a single-use coupon code for ${fmt.money(reward.value)} off (minimum spend ${fmt.money(reward.minSpend)}). It is valid for ${reward.validityDays} days.`,
    confirmLabel: `Redeem for ${reward.pointsCost} points`,
  });
  if (!ok) return;
  redeemingId.value = reward.id;
  redeemingError.value = '';
  try {
    const redemption = await api.post<RewardRedemption>('/me/rewards/redeem', { rewardId: reward.id });
    toast.success('Reward redeemed', `Your code ${redemption.couponCode} is ready to use.`);
    await refresh();
  } catch (err) {
    redeemingError.value = err instanceof Error ? err.message : 'Could not redeem this reward.';
    toast.error('Redemption failed', redeemingError.value);
  } finally {
    redeemingId.value = null;
  }
}

async function copyCode(code: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(code);
    toast.success('Code copied', code);
  } catch {
    toast.info('Your reward code', code);
  }
}

useHead({ title: 'Membership & rewards' });
</script>

<template>
  <div>
    <div class="account-head">
      <div>
        <span class="eyebrow">Serein membership</span>
        <h1>Membership &amp; rewards</h1>
        <p>Earn points on completed orders, move through tiers, and turn points into credit for future rituals.</p>
      </div>
    </div>

    <div v-if="pending && !data" class="loading-block panel"><span class="spinner" /> Loading membership…</div>
    <div v-else-if="error" class="empty-state panel">
      <h3>We couldn't load your membership.</h3>
      <p>{{ error.message }}</p>
      <button type="button" class="btn btn-primary btn-sm" @click="refresh()">Try again</button>
    </div>

    <template v-else-if="data">
      <section class="panel panel-pad" style="background: #1f372c; color: #f5f2ea; border-color: #1f372c" aria-labelledby="membership-card-title">
        <div class="flex between gap-16 wrap-flex">
          <div>
            <span class="eyebrow no-rule" style="color: #d9c5ac">Serein member</span>
            <h2 id="membership-card-title" class="serif" style="font-size: clamp(34px, 4vw, 50px); margin: 8px 0 4px">{{ fmt.statusLabel(data.membership.tier) }} tier</h2>
            <p style="color: #b9c9be; font-size: 13px">Points are earned on completed orders and redeemed for single-use credit codes.</p>
          </div>
          <div class="text-right">
            <div style="font-size: 11px; letter-spacing: 0.1em; text-transform: uppercase; color: #b5c6ba">Points balance</div>
            <div class="serif" style="font-size: clamp(48px, 6vw, 72px); line-height: 1">{{ data.membership.pointsBalance.toLocaleString('en-US') }}</div>
          </div>
        </div>
        <div style="margin-top: 22px">
          <div class="flex between gap-12" style="font-size: 12px; color: #c3d0c6; margin-bottom: 7px">
            <span>{{ tierProgress.label }}</span>
            <span>{{ data.membership.lifetimePoints.toLocaleString('en-US') }} lifetime points</span>
          </div>
          <div class="meter bronze" style="background: rgba(255, 255, 255, 0.14)">
            <span :style="{ width: `${tierProgress.percent}%`, background: '#c7a174' }" />
          </div>
        </div>
        <div class="membership-rules">
          <div><span>Earning</span><strong>1 point per {{ fmt.minorToTHB(data.membership.earnRateThbPerPoint * 100) }} completed order</strong></div>
          <div><span>Expiry</span><strong>{{ data.membership.expiryDays }} days from earning</strong></div>
          <div><span>Tiers</span><strong>Silver at 500 · Gold at 1,500 lifetime points</strong></div>
        </div>
      </section>

      <section style="margin-top: 28px" aria-labelledby="rewards-title">
        <div class="flex between items-end wrap-flex gap-12" style="margin-bottom: 14px">
          <div>
            <h2 id="rewards-title" class="serif" style="font-size: 34px">Redeem your points</h2>
            <p class="muted" style="font-size: 13.5px">Each reward becomes a single-use coupon code for orders or treatments.</p>
          </div>
        </div>
        <p v-if="redeemingError" class="form-error" role="alert" style="margin-bottom: 12px">{{ redeemingError }}</p>
        <div v-if="data.rewards.rewards.length === 0" class="empty-state panel compact">
          <p>No rewards are available right now. Please check back soon.</p>
        </div>
        <div v-else class="value-grid">
          <article v-for="reward in data.rewards.rewards" :key="reward.id" class="value-card" style="display: flex; flex-direction: column">
            <span class="eyebrow no-rule">{{ reward.pointsCost.toLocaleString('en-US') }} points</span>
            <h3 style="font-size: 28px">{{ reward.name }}</h3>
            <p style="flex: 1">{{ reward.description }}</p>
            <ul class="hint" style="line-height: 1.9; margin: 8px 0 14px">
              <li>Worth {{ fmt.money(reward.value) }} · minimum spend {{ fmt.money(reward.minSpend) }}</li>
              <li>Valid for {{ reward.validityDays }} days after redemption</li>
            </ul>
            <button type="button" class="btn btn-sm" :class="reward.canRedeem ? 'btn-primary' : 'btn-outline'" :disabled="!reward.canRedeem || redeemingId === reward.id" @click="redeem(reward)">
              {{ redeemingId === reward.id ? 'Redeeming…' : reward.canRedeem ? 'Redeem reward' : `Need ${(reward.pointsCost - data.rewards.pointsBalance).toLocaleString('en-US')} more points` }}
            </button>
          </article>
        </div>
      </section>

      <div class="admin-grid-2 even" style="margin-top: 28px">
        <section class="list-card" aria-labelledby="redemptions-title">
          <div class="list-card-head"><h2 id="redemptions-title" style="font-size: 24px">Your reward codes</h2></div>
          <div v-if="data.rewards.redemptions.length === 0" class="empty-state compact"><p>You haven't redeemed a reward yet.</p></div>
          <div v-else>
            <div v-for="redemption in data.rewards.redemptions" :key="redemption.id" class="list-row">
              <div class="list-row-main">
                <strong>{{ redemption.rewardName }} <StatusBadge :status="redemption.status" style="margin-left: 4px" /></strong>
                <span>{{ redemption.pointsSpent }} points · expires {{ fmt.formatDate(redemption.expiresAt) }}</span>
              </div>
              <button type="button" class="promo-code" style="border-color: var(--line-strong); padding: 6px 11px; color: var(--ink)" @click="copyCode(redemption.couponCode)">
                <strong style="color: var(--forest)">{{ redemption.couponCode }}</strong> <UiIcon name="copy" :size="13" />
              </button>
            </div>
          </div>
        </section>

        <section class="list-card" aria-labelledby="points-history-title">
          <div class="list-card-head"><h2 id="points-history-title" style="font-size: 24px">Points activity</h2></div>
          <div v-if="data.membership.transactions.length === 0" class="empty-state compact"><p>No points activity yet. Complete an order to earn your first points.</p></div>
          <div v-else>
            <div v-for="tx in data.membership.transactions" :key="tx.id" class="list-row">
              <div class="list-row-main">
                <strong>{{ tx.description }}</strong>
                <span>{{ fmt.formatDate(tx.createdAt) }} · {{ fmt.statusLabel(tx.type) }}<template v-if="tx.expiresAt"> · expires {{ fmt.formatDate(tx.expiresAt) }}</template></span>
              </div>
              <strong :style="{ color: tx.points >= 0 ? 'var(--success)' : 'var(--danger)', fontSize: '14px' }">{{ tx.points > 0 ? '+' : '' }}{{ tx.points }}</strong>
            </div>
          </div>
        </section>
      </div>
    </template>
  </div>
</template>

<style scoped>
.membership-rules {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;
  margin-top: 24px;
  padding-top: 20px;
  border-top: 1px solid rgba(255, 255, 255, 0.12);
}
.membership-rules span {
  display: block;
  font-size: 10.5px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: #a9bdb0;
  margin-bottom: 4px;
}
.membership-rules strong {
  font-size: 13px;
  font-weight: 500;
  color: #f0ede5;
}
@media (max-width: 720px) {
  .membership-rules {
    grid-template-columns: 1fr;
    gap: 10px;
  }
}
</style>
