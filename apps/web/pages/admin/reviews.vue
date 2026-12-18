<script setup lang="ts">
import type { AdminReview, AdminReviewListResponse } from '@serein/types';

definePageMeta({ layout: 'admin', middleware: 'admin' });

const api = useApi();
const toast = useToast();
const { confirm } = useConfirm();

const status = ref<'' | 'PENDING' | 'APPROVED' | 'REJECTED'>('');
const page = ref(1);

const query = computed(() => ({
  page: page.value,
  limit: 20,
  status: status.value || undefined,
}));

const { data, pending, error, refresh } = await useAsyncData(
  'admin:reviews',
  () => api.get<AdminReviewListResponse>('/admin/reviews', query.value),
  { watch: [query] },
);

watch(status, () => {
  page.value = 1;
});

const STATUS_FILTERS = [
  { value: '', label: 'All' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'REJECTED', label: 'Rejected' },
] as const;

function statusBadge(reviewStatus: AdminReview['status']): string {
  if (reviewStatus === 'APPROVED') return 'badge';
  if (reviewStatus === 'REJECTED') return 'badge brass';
  return 'badge plain';
}

function statusLabel(reviewStatus: AdminReview['status']): string {
  return reviewStatus === 'PENDING' ? 'In moderation' : reviewStatus === 'APPROVED' ? 'Published' : 'Not published';
}

async function moderate(review: AdminReview, next: 'APPROVED' | 'REJECTED'): Promise<void> {
  try {
    await api.patch(`/admin/reviews/${review.id}`, { status: next });
    toast.success(next === 'APPROVED' ? 'Review published' : 'Review hidden', `${review.targetName} · ${review.customerName}`);
    await refresh();
  } catch (error_) {
    const message = error_ instanceof Error ? error_.message : 'Something went wrong. Please try again.';
    toast.error('Could not update the review', message);
  }
}

async function remove(review: AdminReview): Promise<void> {
  const ok = await confirm({
    title: 'Delete this review?',
    message: `${review.customerName} · ${review.targetName}. This cannot be undone.`,
    confirmLabel: 'Delete',
    tone: 'danger',
  });
  if (!ok) return;
  try {
    await api.request(`/admin/reviews/${review.id}`, { method: 'DELETE' });
    toast.success('Review deleted', `${review.customerName} · ${review.targetName}`);
    await refresh();
  } catch (error_) {
    const message = error_ instanceof Error ? error_?.message : 'Something went wrong. Please try again.';
    toast.error('Could not delete the review', message);
  }
}

useHead({ title: 'Reviews' });
</script>

<template>
  <div>
    <div class="admin-page-head">
      <div>
        <h1>Reviews</h1>
        <p>Guest notes on treatments and products. Only approved reviews appear on the public pages.</p>
      </div>
      <div class="admin-page-actions">
        <button type="button" class="btn btn-outline btn-sm" :disabled="pending" @click="refresh()"><UiIcon name="refresh" :size="15" /> Refresh</button>
      </div>
    </div>

    <div class="admin-card">
      <div class="admin-filters">
        <div class="chip-row" role="group" aria-label="Filter by status">
          <button
            v-for="filter in STATUS_FILTERS"
            :key="filter.value"
            type="button"
            class="chip"
            :class="{ active: status === filter.value }"
            :aria-pressed="status === filter.value"
            @click="status = filter.value"
          >
            {{ filter.label }}
          </button>
        </div>
      </div>

      <div v-if="pending && !data" class="loading-block"><span class="spinner" /> Loading reviews…</div>
      <div v-else-if="error" class="admin-empty">
        <strong>Reviews could not be loaded.</strong>
        <p style="margin: 6px 0 12px">{{ error.message }}</p>
        <button type="button" class="btn btn-primary btn-sm" @click="refresh()">Try again</button>
      </div>
      <template v-else-if="data">
        <div v-if="data.items.length === 0" class="admin-empty">
          <strong>No reviews match this filter.</strong>
          Reviews arrive here after a guest submits one on a product or treatment page.
        </div>
        <div v-else class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>Guest</th>
                <th>Item</th>
                <th>Rating</th>
                <th>Status</th>
                <th>Submitted</th>
                <th>Review</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              <tr v-for="review in data.items" :key="review.id">
                <td><span class="cell-main">{{ review.customerName }}</span></td>
                <td>
                  <span class="cell-main">{{ review.targetName }}</span>
                  <span class="cell-sub">{{ review.targetType === 'PRODUCT' ? 'Product' : 'Treatment' }}</span>
                </td>
                <td>
                  <span class="review-stars" role="img" :aria-label="`${review.rating} out of 5`">
                    <UiIcon v-for="n in 5" :key="n" name="star" :size="13" :class="{ empty: n > review.rating }" />
                  </span>
                </td>
                <td><span class="badge" :class="statusBadge(review.status)">{{ statusLabel(review.status) }}</span></td>
                <td class="nowrap">
                  {{ new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(review.createdAt)) }}
                </td>
                <td style="max-width: 420px">{{ review.comment }}</td>
                <td>
                  <div class="flex gap-8 wrap-flex">
                    <button v-if="review.status !== 'APPROVED'" type="button" class="btn btn-outline btn-xs" @click="moderate(review, 'APPROVED')">
                      Approve
                    </button>
                    <button v-if="review.status !== 'REJECTED'" type="button" class="btn btn-ghost btn-xs" @click="moderate(review, 'REJECTED')">
                      Reject
                    </button>
                    <button type="button" class="btn btn-ghost btn-xs" @click="remove(review)">Delete</button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <PaginationBar
          v-if="data.totalPages > 1"
          :page="data.page"
          :total-pages="data.totalPages"
          :total="data.total"
          :limit="data.limit"
          @update:page="(value) => (page = value)"
        />
      </template>
    </div>
  </div>
</template>
