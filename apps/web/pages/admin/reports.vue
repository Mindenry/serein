<script setup lang="ts">
import type { ReportResult } from '@serein/types';

definePageMeta({ layout: 'admin', middleware: 'admin' });

const api = useApi();
const fmt = useFormat();
const route = useRoute();
const router = useRouter();

const TYPES = [
  { value: 'overview', label: 'Overview' },
  { value: 'revenue', label: 'Revenue' },
  { value: 'products', label: 'Product sales' },
  { value: 'services', label: 'Service sales' },
  { value: 'staff', label: 'Staff performance' },
  { value: 'appointments', label: 'Appointments' },
  { value: 'customers', label: 'Customers' },
  { value: 'inventory', label: 'Inventory' },
] as const;
type ReportType = (typeof TYPES)[number]['value'];

const today = bangkokDateString();
const type = ref<ReportType>(TYPES.some((item) => item.value === route.query.type) ? (route.query.type as ReportType) : 'overview');
const from = ref(typeof route.query.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(route.query.from) ? route.query.from : addDaysToDateString(today, -29));
const to = ref(typeof route.query.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(route.query.to) ? route.query.to : today);

const applied = reactive({ type: type.value, from: from.value, to: to.value });
const query = computed(() => ({ type: applied.type, from: applied.from, to: applied.to }));
const { data: report, pending, error, refresh } = await useAsyncData(
  'admin:report',
  () => api.get<ReportResult>('/admin/reports', query.value),
  { watch: [query] },
);

function applyFilters(): void {
  if (from.value > to.value) {
    from.value = to.value;
  }
  applied.type = type.value;
  applied.from = from.value;
  applied.to = to.value;
  void router.replace({ query: { type: applied.type, from: applied.from, to: applied.to } });
}

function selectType(next: ReportType): void {
  type.value = next;
  applyFilters();
}

function exportCsv(): void {
  const params = new URLSearchParams({ type: applied.type === 'overview' ? 'revenue' : applied.type, from: applied.from, to: applied.to });
  const link = document.createElement('a');
  link.href = `${String(useRuntimeConfig().public.apiBase)}/admin/reports/export?${params.toString()}`;
  link.download = '';
  document.body.appendChild(link);
  link.click();
  link.remove();
}

useHead({ title: 'Reports' });
</script>

<template>
  <div>
    <div class="admin-page-head">
      <div>
        <h1>Reports &amp; analytics</h1>
        <p>Every figure is calculated live from database records. The metric definition is shown above the results so revenue, collected cash and service value are never confused.</p>
      </div>
      <div class="admin-page-actions">
        <button type="button" class="btn btn-outline btn-sm" :disabled="pending" @click="refresh()"><UiIcon name="refresh" :size="15" /> Refresh</button>
        <button type="button" class="btn btn-primary btn-sm" @click="exportCsv"><UiIcon name="download" :size="15" /> Export CSV</button>
      </div>
    </div>

    <div class="admin-card" style="margin-bottom: 16px">
      <form class="admin-filters" style="border-bottom: 0" @submit.prevent="applyFilters">
        <div class="flex gap-8 items-center wrap-flex">
          <label for="report-from" class="label">From</label>
          <input id="report-from" v-model="from" class="input" type="date" :max="to" />
          <label for="report-to" class="label">To</label>
          <input id="report-to" v-model="to" class="input" type="date" :min="from" :max="today" />
          <button type="submit" class="btn btn-primary btn-sm">Apply range</button>
        </div>
        <span class="hint" style="margin-left: auto">Dates &amp; report buckets use Asia/Bangkok · max span 366 days</span>
      </form>
    </div>

    <div class="admin-tabs" role="tablist" aria-label="Report type">
      <button v-for="item in TYPES" :key="item.value" type="button" role="tab" class="admin-tab" :class="{ active: type === item.value }" :aria-selected="type === item.value" @click="selectType(item.value)">{{ item.label }}</button>
    </div>

    <div v-if="pending && !report" class="loading-block panel"><span class="spinner" /> Building report…</div>
    <div v-else-if="error" class="admin-empty admin-card">
      <strong>Report could not be generated.</strong>
      <p style="margin: 6px 0 12px">{{ error.message }}</p>
      <button type="button" class="btn btn-primary btn-sm" @click="refresh()">Try again</button>
    </div>

    <div v-else-if="report" :style="{ opacity: pending ? 0.65 : 1 }">
      <div class="report-definition">
        <strong>{{ fmt.formatDate(`${report.from}T12:00:00+07:00`) }} – {{ fmt.formatDate(`${report.to}T12:00:00+07:00`) }}.</strong> {{ report.definition }}
      </div>

      <div class="admin-kpi-grid" :style="{ gridTemplateColumns: `repeat(${Math.min(4, report.cards.length)}, minmax(0, 1fr))` }">
        <div v-for="(card, index) in report.cards" :key="card.label" class="admin-kpi" :class="{ primary: index === 0 }">
          <div class="admin-kpi-label">{{ card.label }}</div>
          <div class="admin-kpi-value" style="font-size: clamp(24px, 2.4vw, 34px)">{{ card.value }}</div>
          <div class="admin-kpi-hint">{{ card.hint || '\u00A0' }}</div>
        </div>
      </div>

      <div class="stack-lg" style="margin-top: 16px">
        <section v-for="table in report.tables" :key="table.title" class="admin-card">
          <div class="admin-card-head">
            <div><h2>{{ table.title }}</h2><p>{{ table.rows.length }} row{{ table.rows.length === 1 ? '' : 's' }}</p></div>
          </div>
          <div v-if="table.rows.length === 0" class="admin-empty">
            <strong>No records for this period.</strong>
            Try a wider date range once orders, appointments or stock movements exist.
          </div>
          <div v-else class="table-scroll">
            <table class="data-table">
              <thead>
                <tr>
                  <th v-for="column in table.columns" :key="column.key" scope="col" :class="{ num: column.align === 'right' }">{{ column.label }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(row, rowIndex) in table.rows" :key="rowIndex">
                  <td v-for="column in table.columns" :key="column.key" :class="{ num: column.align === 'right' }">{{ row[column.key] ?? '—' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>
