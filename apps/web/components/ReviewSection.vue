<script setup lang="ts">
import type { ReviewActionResponse, ReviewListResponse, ReviewPublic, ReviewSummary, ReviewTargetType } from '@serein/types';
import { ApiRequestError } from '~/composables/useApi';

const props = defineProps<{ targetType: ReviewTargetType; targetId: string }>();
const emit = defineEmits<{ loaded: [summary: ReviewSummary] }>();

const api = useApi();
const auth = useAuth();
const toast = useToast();
const route = useRoute();

const summary = ref<ReviewSummary>({ average: 0, count: 0, distribution: [0, 0, 0, 0, 0] });
const items = ref<ReviewPublic[]>([]);
const total = ref(0);
const page = ref(1);
const pageSize = 10;
const loading = ref(false);

const myReview = ref<{ id: string; rating: number; comment: string; status: 'PENDING' | 'APPROVED' | 'REJECTED' } | null>(null);
const formOpen = ref(false);
const editing = ref(false);
const formRating = ref(5);
const formComment = ref('');
const formError = ref('');
const submitting = ref(false);

const formatter = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
function formatDate(iso: string): string {
  return formatter.format(new Date(iso));
}

function pct(star: number): number {
  const count = summary.value.count;
  if (!count) return 0;
  return Math.round(((summary.value.distribution[star - 1] ?? 0) / count) * 100);
}

async function load(reset = false): Promise<void> {
  if (loading.value) return;
  loading.value = true;
  try {
    if (reset) page.value = 1;
    const res = await api.get<ReviewListResponse>('/public/reviews', {
      targetType: props.targetType,
      targetId: props.targetId,
      page: page.value,
      limit: pageSize,
    });
    summary.value = res.summary;
    total.value = res.total;
    items.value = reset ? res.items : [...items.value, ...res.items];
    emit('loaded', res.summary);
  } finally {
    loading.value = false;
  }
}

async function loadMore(): Promise<void> {
  page.value += 1;
  await load();
}

async function loadMine(): Promise<void> {
  if (!auth.isAuthenticated.value) return;
  try {
    const res = await api.get<{ items: Array<{ id: string; targetType: ReviewTargetType; targetId: string; rating: number; comment: string; status: 'PENDING' | 'APPROVED' | 'REJECTED' }> }>('/me/reviews');
    myReview.value = res.items.find((item) => item.targetType === props.targetType && item.targetId === props.targetId) ?? null;
  } catch {
    myReview.value = null;
  }
}

function openForm(): void {
  if (!auth.isAuthenticated.value) return;
  if (myReview.value) {
    formRating.value = myReview.value.rating;
    formComment.value = myReview.value.comment;
    editing.value = true;
  } else {
    formRating.value = 5;
    formComment.value = '';
    editing.value = false;
  }
  formError.value = '';
  formOpen.value = true;
}

async function submit(): Promise<void> {
  formError.value = '';
  const comment = formComment.value.trim();
  if (comment.length < 10) {
    formError.value = 'A few words help other guests — at least 10 characters.';
    return;
  }
  submitting.value = true;
  try {
    if (editing.value && myReview.value) {
      const res = await api.patch<ReviewActionResponse>(`/me/reviews/${myReview.value.id}`, { rating: formRating.value, comment });
      myReview.value = { id: res.review.id, rating: res.review.rating, comment: res.review.comment, status: res.review.status };
      toast.success('Review updated', 'It is back with the studio team for a check.');
    } else {
      const res = await api.post<ReviewActionResponse>('/me/reviews', {
        targetType: props.targetType,
        targetId: props.targetId,
        rating: formRating.value,
        comment,
      });
      myReview.value = { id: res.review.id, rating: res.review.rating, comment: res.review.comment, status: res.review.status };
      toast.success('Review submitted', 'It will appear once the studio team has checked it.');
    }
    formOpen.value = false;
  } catch (error) {
    const err = error as ApiRequestError;
    if (err.status === 403) {
      formError.value = 'Reviews open after a completed purchase or visit.';
    } else if (err.status === 409) {
      formError.value = 'You have already reviewed this.';
      await loadMine();
    } else if (err.details?.length) {
      formError.value = err.details[0]?.message ?? err.message;
    } else {
      formError.value = err.message || 'Something went wrong. Please try again.';
    }
  } finally {
    submitting.value = false;
  }
}

onMounted(async () => {
  await Promise.all([load(true), loadMine()]);
  if (route.query.review) openForm();
});

watch(
  () => route.query.review,
  (value) => {
    if (value) openForm();
  },
);
</script>

<template>
  <section id="reviews" class="review-section" aria-labelledby="reviews-title">
    <div class="review-head" data-reveal>
      <div>
        <span class="eyebrow no-rule">Guest notes</span>
        <h2 id="reviews-title">What guests noticed.</h2>
      </div>
      <div class="review-head-action">
        <NuxtLink v-if="!auth.isAuthenticated.value" to="/login" class="btn-link">Sign in to review <UiIcon name="arrow-right" :size="14" /></NuxtLink>
        <button v-else type="button" class="btn btn-outline btn-sm" @click="openForm()">
          {{ myReview ? 'Edit your review' : 'Write a review' }}
        </button>
      </div>
    </div>

    <div class="review-layout">
      <aside class="review-summary panel" data-reveal aria-label="Rating summary">
        <template v-if="summary.count > 0">
          <div class="review-average">
            <strong>{{ summary.average.toFixed(1) }}</strong>
            <div>
              <span class="review-stars" role="img" :aria-label="`${summary.average} out of 5`">
                <UiIcon v-for="n in 5" :key="n" name="star" :size="15" :class="{ empty: n > Math.round(summary.average) }" />
              </span>
              <span class="mono review-count">{{ summary.count }} review{{ summary.count === 1 ? '' : 's' }}</span>
            </div>
          </div>
          <div class="review-dist" aria-hidden="true">
            <div v-for="star in [5, 4, 3, 2, 1]" :key="star" class="review-dist-row">
              <span class="mono">{{ star }}</span>
              <span class="review-dist-track"><span :style="{ width: pct(star) + '%' }" /></span>
              <span class="mono">{{ summary.distribution[star - 1] ?? 0 }}</span>
            </div>
          </div>
        </template>
        <p v-else class="muted review-summary-empty">No reviews yet. Notes appear here after the studio team checks them.</p>
      </aside>

      <div class="review-list" data-reveal>
        <div v-if="myReview" class="notice review-mine" :class="{ success: myReview.status === 'APPROVED' }">
          <div>
            <strong>
              <span class="badge" :class="{ plain: myReview.status === 'PENDING', brass: myReview.status === 'REJECTED' }">
                {{ myReview.status === 'PENDING' ? 'In moderation' : myReview.status === 'APPROVED' ? 'Published' : 'Not published' }}
              </span>
            </strong>
            <p>
              {{
                myReview.status === 'PENDING'
                  ? 'Your review is with the studio team for a quick check.'
                  : myReview.status === 'APPROVED'
                    ? 'Your review is live on this page.'
                    : 'This review did not meet the studio guidelines. Edit it and send it again.'
              }}
            </p>
          </div>
          <button type="button" class="btn-link" @click="openForm()">Edit</button>
        </div>

        <form v-if="formOpen" class="review-form" @submit.prevent="submit">
          <div class="review-form-head">
            <strong>{{ editing ? 'Edit your review' : 'Write a review' }}</strong>
            <button type="button" class="icon-btn" aria-label="Close review form" @click="formOpen = false">
              <UiIcon name="close" :size="17" />
            </button>
          </div>

          <fieldset class="review-rating">
            <legend class="label">Your rating</legend>
            <div role="radiogroup" aria-label="Your rating">
              <button
                v-for="star in 5"
                :key="star"
                type="button"
                role="radio"
                class="review-star-option"
                :class="{ active: star <= formRating }"
                :aria-checked="star === formRating"
                :aria-label="`${star} star${star === 1 ? '' : 's'}`"
                @click="formRating = star"
              >
                <UiIcon name="star" :size="20" />
              </button>
            </div>
          </fieldset>

          <div class="field">
            <label class="label" for="review-comment">Your note</label>
            <textarea
              id="review-comment"
              v-model="formComment"
              class="textarea"
              rows="4"
              maxlength="1000"
              placeholder="What did you notice after using it, or after your visit?"
            />
            <span class="hint mono review-counter">{{ formComment.length }} / 1000</span>
          </div>

          <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>

          <div class="review-form-actions">
            <button type="submit" class="btn btn-primary" :disabled="submitting">
              {{ submitting ? 'Sending…' : editing ? 'Update review' : 'Submit review' }}
            </button>
            <span class="hint">Published reviews show your first name and last initial.</span>
          </div>
        </form>

        <p v-if="summary.count === 0 && !formOpen" class="review-empty muted">Be the first to review this.</p>

        <ul v-if="items.length" class="review-items">
          <li v-for="review in items" :key="review.id" class="review-item">
            <div class="review-item-top">
              <span class="review-stars" role="img" :aria-label="`${review.rating} out of 5`">
                <UiIcon v-for="n in 5" :key="n" name="star" :size="13" :class="{ empty: n > review.rating }" />
              </span>
              <span class="mono review-date">{{ formatDate(review.createdAt) }}</span>
            </div>
            <blockquote>{{ review.comment }}</blockquote>
            <span class="review-author">{{ review.customerName }}</span>
          </li>
        </ul>

        <div v-if="items.length < total" class="review-more">
          <button type="button" class="btn btn-outline btn-sm" :disabled="loading" @click="loadMore()">
            {{ loading ? 'Loading…' : 'Load more reviews' }}
          </button>
        </div>
      </div>
    </div>
  </section>
</template>
