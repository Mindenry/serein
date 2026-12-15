<script setup lang="ts">
import type { AuditLogEntry, Paginated } from '@serein/types';

definePageMeta({ layout: 'admin', middleware: 'admin' });

const api = useApi();
const fmt = useFormat();

const searchInput = ref('');
const appliedSearch = ref('');
const entityType = ref('');
const actionInput = ref('');
const appliedAction = ref('');
const page = ref(1);

const query = computed(() => ({
  page: page.value,
  limit: 20,
  search: appliedSearch.value || undefined,
  entityType: entityType.value || undefined,
  action: appliedAction.value || undefined,
}));

const { data, pending, error, refresh } = await useAsyncData(
  'admin:audit-logs',
  () => api.get<Paginated<AuditLogEntry>>('/admin/audit-logs', query.value),
  { watch: [query] },
);

watch(entityType, () => {
  page.value = 1;
});

function submitSearch(): void {
  appliedSearch.value = searchInput.value.trim();
  appliedAction.value = actionInput.value.trim();
  page.value = 1;
}

function clearFilters(): void {
  searchInput.value = '';
  appliedSearch.value = '';
  actionInput.value = '';
  appliedAction.value = '';
  entityType.value = '';
  page.value = 1;
}

const ENTITIES = ['order', 'appointment', 'payment', 'product', 'product_variant', 'service', 'staff_profile', 'staff_time_off', 'coupon', 'reward', 'reward_redemption', 'membership', 'customer_address', 'user', 'business_settings', 'testimonial', 'contact_message', 'booking_hold', 'session', 'supplier', 'business'];

useHead({ title: 'Audit logs' });
</script>

<template>
  <div>
    <div class="admin-page-head">
      <div>
        <h1>Audit logs</h1>
        <p>Append-only record of sensitive operations: payment decisions, refunds, status changes, inventory adjustments, pricing, permissions and settings.</p>
      </div>
      <div class="admin-page-actions">
        <button type="button" class="btn btn-outline btn-sm" :disabled="pending" @click="refresh()"><UiIcon name="refresh" :size="15" /> Refresh</button>
      </div>
    </div>

    <div class="admin-card">
      <form class="admin-filters" @submit.prevent="submitSearch">
        <div class="search-input">
          <UiIcon name="search" :size="16" />
          <input v-model="searchInput" class="input" type="search" placeholder="Actor, action or summary…" aria-label="Search audit logs" />
        </div>
        <select v-model="entityType" class="select" aria-label="Filter by entity type">
          <option value="">All entity types</option>
          <option v-for="entity in ENTITIES" :key="entity" :value="entity">{{ entity.replaceAll('_', ' ') }}</option>
        </select>
        <input v-model="actionInput" class="input" type="text" placeholder="Action prefix, e.g. payment." aria-label="Filter by action" style="min-width: 190px" />
        <button type="submit" class="btn btn-primary btn-sm">Search</button>
        <button type="button" class="btn btn-ghost btn-sm" @click="clearFilters">Clear</button>
      </form>

      <div v-if="pending && !data" class="loading-block"><span class="spinner" /> Loading audit logs…</div>
      <div v-else-if="error" class="admin-empty"><strong>Audit logs could not be loaded.</strong><p style="margin: 6px 0 12px">{{ error.message }}</p><button type="button" class="btn btn-primary btn-sm" @click="refresh()">Try again</button></div>
      <template v-else-if="data">
        <div v-if="data.items.length === 0" class="admin-empty"><strong>No audit entries match these filters.</strong>Try a different action prefix or clear the entity filter.</div>
        <div v-else class="table-scroll">
          <table class="data-table">
            <thead><tr><th>When (Bangkok)</th><th>Actor</th><th>Action</th><th>Entity</th><th>Summary</th><th>IP</th></tr></thead>
            <tbody>
              <tr v-for="entry in data.items" :key="entry.id">
                <td class="nowrap">{{ fmt.formatDate(entry.createdAt) }}<span class="cell-sub">{{ fmt.formatTime(entry.createdAt) }}</span></td>
                <td><span class="cell-main">{{ entry.actorName || 'System' }}</span><span class="cell-sub">{{ entry.actorEmail || 'Automated job' }}</span></td>
                <td><span class="mono" style="font-size: 12px">{{ entry.action }}</span></td>
                <td><span class="cell-main" style="text-transform: capitalize">{{ entry.entityType.replaceAll('_', ' ') }}</span><span class="cell-sub mono">{{ entry.entityId ? entry.entityId.slice(0, 8) : '—' }}</span></td>
                <td style="max-width: 440px">{{ entry.summary || '—' }}</td>
                <td class="mono" style="font-size: 11.5px">{{ entry.ip || '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <PaginationBar v-if="data.totalPages > 1" :page="data.page" :total-pages="data.totalPages" :total="data.total" :limit="data.limit" @update:page="(value) => (page = value)" />
      </template>
    </div>
  </div>
</template>
