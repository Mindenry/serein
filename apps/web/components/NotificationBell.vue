<script setup lang="ts">
import type { NotificationItem } from '@serein/types';

const api = useApi();
const toast = useToast();

const open = ref(false);
const loading = ref(false);
const items = ref<NotificationItem[]>([]);
const unread = ref(0);
const wrap = ref<HTMLElement | null>(null);
let timer: ReturnType<typeof setInterval> | null = null;

async function load(silent = false): Promise<void> {
  if (!silent) loading.value = true;
  try {
    const result = await api.get<{ items: NotificationItem[]; unreadCount: number }>('/notifications', { limit: 12 });
    items.value = result.items;
    unread.value = result.unreadCount;
  } catch (error) {
    if (!silent) toast.error('Notifications unavailable', error instanceof Error ? error.message : 'Please try again.');
  } finally {
    loading.value = false;
  }
}

async function markAll(): Promise<void> {
  try {
    await api.post('/notifications/read-all');
    items.value = items.value.map((item) => ({ ...item, isRead: true }));
    unread.value = 0;
  } catch (error) {
    toast.error('Could not update notifications', error instanceof Error ? error.message : undefined);
  }
}

async function openItem(item: NotificationItem): Promise<void> {
  if (!item.isRead) {
    try {
      await api.post(`/notifications/${item.id}/read`);
      item.isRead = true;
      unread.value = Math.max(0, unread.value - 1);
    } catch {
      // Navigation should still work if marking as read fails.
    }
  }
  open.value = false;
  if (item.link) await navigateTo(item.link);
}

function onDocumentClick(event: MouseEvent): void {
  if (open.value && wrap.value && !wrap.value.contains(event.target as Node)) open.value = false;
}

onMounted(() => {
  void load(true);
  timer = setInterval(() => void load(true), 60_000);
  document.addEventListener('click', onDocumentClick);
});
onBeforeUnmount(() => {
  if (timer) clearInterval(timer);
  document.removeEventListener('click', onDocumentClick);
});
</script>

<template>
  <div ref="wrap" class="dropdown-wrap" data-dropdown>
    <button
      type="button"
      class="icon-btn"
      :aria-label="`Notifications, ${unread} unread`"
      :aria-expanded="open"
      aria-haspopup="true"
      @click="open = !open"
    >
      <UiIcon name="bell" :size="19" />
      <span v-if="unread > 0" class="cart-count" style="background: var(--danger)">{{ unread > 9 ? '9+' : unread }}</span>
    </button>
    <div v-if="open" class="dropdown-panel" role="menu" aria-label="Notifications">
      <div class="dropdown-panel-head">
        <span>Notifications</span>
        <button v-if="unread > 0" type="button" class="btn-link" style="min-height: 0; font-size: 12px" @click="markAll">Mark all read</button>
      </div>
      <div class="dropdown-list">
        <div v-if="loading && items.length === 0" class="dropdown-item"><span>Loading…</span></div>
        <div v-else-if="items.length === 0" class="dropdown-item"><strong>You're all caught up</strong><span>New updates will appear here.</span></div>
        <button
          v-for="item in items"
          v-else
          :key="item.id"
          type="button"
          class="dropdown-item"
          :class="{ unread: !item.isRead }"
          role="menuitem"
          @click="openItem(item)"
        >
          <strong>{{ item.title }}</strong>
          <span>{{ item.message }}</span>
          <small>{{ new Date(item.createdAt).toLocaleString('en-GB', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) }}</small>
        </button>
      </div>
    </div>
  </div>
</template>
