<script setup lang="ts">
import type { Paginated } from '@serein/types';

definePageMeta({ layout: 'admin', middleware: 'admin' });

interface RewardRow {
  id: string;
  name: string;
  description: string;
  pointsCost: number;
  value: string;
  minSpend: string;
  validityDays: number;
  isActive: boolean;
}
interface MemberRow {
  membershipId: string;
  customerId: string;
  fullName: string;
  email: string;
  phone: string | null;
  tier: string;
  pointsBalance: number;
  lifetimePoints: number;
  joinedAt: string;
}

const api = useApi();
const fmt = useFormat();
const toast = useToast();
const auth = useAuth();

const tab = ref<'rewards' | 'members'>('rewards');

// Rewards
const { data: rewards, pending: rewardsPending, error: rewardsError, refresh: refreshRewards } = await useAsyncData('admin:rewards', () => api.get<RewardRow[]>('/admin/rewards'));
const rewardOpen = ref(false);
const rewardEditingId = ref<string | null>(null);
const rewardSaving = ref(false);
const rewardError = ref('');
const rewardForm = reactive({ name: '', description: '', pointsCost: 300, value: '150.00', minSpend: '800.00', validityDays: 30, isActive: true });

function openRewardCreate(): void {
  rewardEditingId.value = null;
  rewardError.value = '';
  Object.assign(rewardForm, { name: '', description: '', pointsCost: 300, value: '150.00', minSpend: '800.00', validityDays: 30, isActive: true });
  rewardOpen.value = true;
}
function openRewardEdit(reward: RewardRow): void {
  rewardEditingId.value = reward.id;
  rewardError.value = '';
  Object.assign(rewardForm, { name: reward.name, description: reward.description, pointsCost: reward.pointsCost, value: reward.value, minSpend: reward.minSpend, validityDays: reward.validityDays, isActive: reward.isActive });
  rewardOpen.value = true;
}
async function saveReward(): Promise<void> {
  rewardError.value = '';
  if (rewardForm.name.trim().length < 2) return void (rewardError.value = 'Enter a reward name.');
  if (rewardForm.description.trim().length < 3) return void (rewardError.value = 'Enter a short description.');
  if (!Number.isInteger(Number(rewardForm.pointsCost)) || Number(rewardForm.pointsCost) < 1) return void (rewardError.value = 'Points cost must be a positive whole number.');
  if (!/^\d+(\.\d{1,2})?$/.test(String(rewardForm.value))) return void (rewardError.value = 'Enter a valid reward value.');
  if (!/^\d+(\.\d{1,2})?$/.test(String(rewardForm.minSpend))) return void (rewardError.value = 'Enter a valid minimum spend.');
  if (!Number.isInteger(Number(rewardForm.validityDays)) || Number(rewardForm.validityDays) < 1) return void (rewardError.value = 'Validity must be at least 1 day.');
  rewardSaving.value = true;
  try {
    const payload = {
      name: rewardForm.name.trim(),
      description: rewardForm.description.trim(),
      pointsCost: Number(rewardForm.pointsCost),
      value: String(rewardForm.value),
      minSpend: String(rewardForm.minSpend),
      validityDays: Number(rewardForm.validityDays),
      isActive: rewardForm.isActive,
    };
    if (rewardEditingId.value) await api.patch(`/admin/rewards/${rewardEditingId.value}`, payload);
    else await api.post('/admin/rewards', payload);
    rewardOpen.value = false;
    toast.success(rewardEditingId.value ? 'Reward updated' : 'Reward created');
    await refreshRewards();
  } catch (err) {
    rewardError.value = err instanceof Error ? err.message : 'Could not save the reward.';
  } finally {
    rewardSaving.value = false;
  }
}

// Members
const searchInput = ref('');
const appliedSearch = ref('');
const page = ref(1);
const memberQuery = computed(() => ({ page: page.value, limit: 12, search: appliedSearch.value || undefined }));
const { data: members, pending: membersPending, error: membersError, refresh: refreshMembers } = await useAsyncData(
  'admin:members',
  () => api.get<Paginated<MemberRow>>('/admin/members', memberQuery.value),
  { watch: [memberQuery] },
);
function submitMemberSearch(): void {
  appliedSearch.value = searchInput.value.trim();
  page.value = 1;
}

const adjustOpen = ref(false);
const adjustMember = ref<MemberRow | null>(null);
const adjustError = ref('');
const adjusting = ref(false);
const adjustForm = reactive({ points: 0, description: '' });

function openAdjust(member: MemberRow): void {
  adjustMember.value = member;
  adjustError.value = '';
  Object.assign(adjustForm, { points: 0, description: '' });
  adjustOpen.value = true;
}

async function submitAdjust(): Promise<void> {
  if (!adjustMember.value || adjusting.value) return;
  adjustError.value = '';
  const points = Number(adjustForm.points);
  if (!Number.isInteger(points) || points === 0) return void (adjustError.value = 'Enter a non-zero whole number of points (negative to deduct).');
  if (adjustForm.description.trim().length < 3) return void (adjustError.value = 'Add a short reason (at least 3 characters).');
  adjusting.value = true;
  try {
    const result = await api.post<{ pointsBalance: number; tier: string }>(`/admin/members/${adjustMember.value.customerId}/adjust-points`, { points, description: adjustForm.description.trim() });
    adjustOpen.value = false;
    toast.success('Points adjusted', `${adjustMember.value.fullName} now has ${result.pointsBalance} points (${fmt.statusLabel(result.tier)}).`);
    await refreshMembers();
  } catch (err) {
    adjustError.value = err instanceof Error ? err.message : 'Could not adjust points.';
  } finally {
    adjusting.value = false;
  }
}

useHead({ title: 'Membership' });
</script>

<template>
  <div>
    <div class="admin-page-head">
      <div>
        <h1>Membership</h1>
        <p>Reward catalogue and member balances. Points are earned only on completed orders; redemptions and adjustments run under a row lock so balances cannot go negative.</p>
      </div>
      <div class="admin-page-actions">
        <button v-if="tab === 'rewards' && auth.can('membership:write')" type="button" class="btn btn-primary btn-sm" @click="openRewardCreate"><UiIcon name="plus" :size="15" /> New reward</button>
        <button type="button" class="btn btn-outline btn-sm" @click="tab === 'rewards' ? refreshRewards() : refreshMembers()"><UiIcon name="refresh" :size="15" /> Refresh</button>
      </div>
    </div>

    <div class="admin-tabs">
      <button type="button" class="admin-tab" :class="{ active: tab === 'rewards' }" @click="tab = 'rewards'">Rewards</button>
      <button type="button" class="admin-tab" :class="{ active: tab === 'members' }" @click="tab = 'members'">Members</button>
    </div>

    <div v-if="tab === 'rewards'" class="admin-card">
      <div class="admin-card-head"><div><h2>Reward catalogue</h2><p>Redeeming a reward deducts points and issues a single-use coupon code.</p></div></div>
      <div v-if="rewardsPending && !rewards" class="loading-block"><span class="spinner" /> Loading rewards…</div>
      <div v-else-if="rewardsError" class="admin-empty"><strong>Rewards could not be loaded.</strong><p>{{ rewardsError.message }}</p></div>
      <div v-else-if="!rewards || rewards.length === 0" class="admin-empty"><strong>No rewards yet.</strong>Create a reward so members can spend their points.</div>
      <div v-else class="table-scroll">
        <table class="data-table">
          <thead><tr><th>Reward</th><th class="num">Points</th><th class="num">Value</th><th class="num">Min spend</th><th class="num">Validity</th><th>Status</th><th v-if="auth.can('membership:write')" class="actions">Action</th></tr></thead>
          <tbody>
            <tr v-for="reward in rewards" :key="reward.id">
              <td><span class="cell-main">{{ reward.name }}</span><span class="cell-sub">{{ reward.description }}</span></td>
              <td class="num">{{ reward.pointsCost.toLocaleString('en-US') }} pts</td>
              <td class="num">{{ fmt.money(reward.value) }}</td>
              <td class="num">{{ fmt.money(reward.minSpend) }}</td>
              <td class="num">{{ reward.validityDays }} days</td>
              <td><span class="badge" :class="reward.isActive ? 'success' : 'neutral'">{{ reward.isActive ? 'Active' : 'Inactive' }}</span></td>
              <td v-if="auth.can('membership:write')" class="actions"><button type="button" class="btn btn-outline btn-xs" @click="openRewardEdit(reward)">Edit</button></td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <div v-else class="admin-card">
      <form class="admin-filters" @submit.prevent="submitMemberSearch">
        <div class="search-input">
          <UiIcon name="search" :size="16" />
          <input v-model="searchInput" class="input" type="search" placeholder="Member name or email…" aria-label="Search members" />
        </div>
        <button type="submit" class="btn btn-primary btn-sm">Search</button>
      </form>
      <div v-if="membersPending && !members" class="loading-block"><span class="spinner" /> Loading members…</div>
      <div v-else-if="membersError" class="admin-empty"><strong>Members could not be loaded.</strong><p>{{ membersError.message }}</p></div>
      <template v-else-if="members">
        <div v-if="members.items.length === 0" class="admin-empty"><strong>No members match that search.</strong></div>
        <div v-else class="table-scroll">
          <table class="data-table">
            <thead><tr><th>Member</th><th>Tier</th><th class="num">Points balance</th><th class="num">Lifetime points</th><th>Joined</th><th v-if="auth.can('membership:write')" class="actions">Action</th></tr></thead>
            <tbody>
              <tr v-for="member in members.items" :key="member.membershipId">
                <td><span class="cell-main">{{ member.fullName }}</span><span class="cell-sub">{{ member.email }}<template v-if="member.phone"> · {{ member.phone }}</template></span></td>
                <td><StatusBadge :status="member.tier" /></td>
                <td class="num"><strong>{{ member.pointsBalance.toLocaleString('en-US') }}</strong></td>
                <td class="num">{{ member.lifetimePoints.toLocaleString('en-US') }}</td>
                <td class="nowrap">{{ fmt.formatDate(member.joinedAt) }}</td>
                <td v-if="auth.can('membership:write')" class="actions"><button type="button" class="btn btn-outline btn-xs" @click="openAdjust(member)">Adjust points</button></td>
              </tr>
            </tbody>
          </table>
        </div>
        <PaginationBar v-if="members.totalPages > 1" :page="members.page" :total-pages="members.totalPages" :total="members.total" :limit="members.limit" @update:page="(value) => (page = value)" />
      </template>
    </div>

    <ModalShell :open="rewardOpen" :title="rewardEditingId ? 'Edit reward' : 'New reward'" subtitle="Rewards become a fixed-amount single-use coupon with the same minimum spend." @close="rewardOpen = false">
      <form class="form-stack" novalidate @submit.prevent="saveReward">
        <p v-if="rewardError" class="form-error" role="alert">{{ rewardError }}</p>
        <div class="form-grid">
          <div class="field span-2">
            <label class="label" for="rw-name">Name <span class="req">*</span></label>
            <input id="rw-name" v-model="rewardForm.name" class="input" type="text" maxlength="120" placeholder="e.g. ฿150 off your next ritual" />
          </div>
          <div class="field span-2">
            <label class="label" for="rw-desc">Description <span class="req">*</span></label>
            <input id="rw-desc" v-model="rewardForm.description" class="input" type="text" maxlength="500" />
          </div>
          <div class="field">
            <label class="label" for="rw-points">Points cost <span class="req">*</span></label>
            <input id="rw-points" v-model.number="rewardForm.pointsCost" class="input" type="number" min="1" step="1" />
          </div>
          <div class="field">
            <label class="label" for="rw-value">Credit value (THB) <span class="req">*</span></label>
            <input id="rw-value" v-model="rewardForm.value" class="input" type="text" inputmode="decimal" />
          </div>
          <div class="field">
            <label class="label" for="rw-min">Minimum spend (THB)</label>
            <input id="rw-min" v-model="rewardForm.minSpend" class="input" type="text" inputmode="decimal" />
          </div>
          <div class="field">
            <label class="label" for="rw-valid">Validity (days)</label>
            <input id="rw-valid" v-model.number="rewardForm.validityDays" class="input" type="number" min="1" max="365" step="1" />
          </div>
          <label class="check span-2"><input v-model="rewardForm.isActive" type="checkbox" /> <span>Active — members can redeem this reward</span></label>
        </div>
      </form>
      <template #footer>
        <button type="button" class="btn btn-sm btn-ghost" @click="rewardOpen = false">Cancel</button>
        <button type="button" class="btn btn-sm btn-primary" :disabled="rewardSaving" @click="saveReward">{{ rewardSaving ? 'Saving…' : 'Save reward' }}</button>
      </template>
    </ModalShell>

    <ModalShell :open="adjustOpen" :title="adjustMember ? `Adjust points · ${adjustMember.fullName}` : 'Adjust points'" :subtitle="adjustMember ? `Current balance: ${adjustMember.pointsBalance} points · ${adjustMember.lifetimePoints} lifetime` : undefined" @close="adjustOpen = false">
      <form class="form-stack" novalidate @submit.prevent="submitAdjust">
        <p v-if="adjustError" class="form-error" role="alert">{{ adjustError }}</p>
        <div class="form-grid">
          <div class="field">
            <label class="label" for="adj-points">Points to add or deduct <span class="req">*</span></label>
            <input id="adj-points" v-model.number="adjustForm.points" class="input" type="number" step="1" />
            <span class="hint">Positive adds points (and lifetime points); negative deducts from the balance. The balance cannot go below zero.</span>
          </div>
          <div class="field">
            <label class="label" for="adj-desc">Reason <span class="req">*</span></label>
            <input id="adj-desc" v-model="adjustForm.description" class="input" type="text" maxlength="300" placeholder="e.g. Goodwill credit, event bonus" />
          </div>
        </div>
        <p class="hint">The customer receives a notification and the change is recorded in points activity and the audit log.</p>
      </form>
      <template #footer>
        <button type="button" class="btn btn-sm btn-ghost" @click="adjustOpen = false">Cancel</button>
        <button type="button" class="btn btn-sm btn-primary" :disabled="adjusting" @click="submitAdjust">{{ adjusting ? 'Applying…' : 'Apply adjustment' }}</button>
      </template>
    </ModalShell>
  </div>
</template>
