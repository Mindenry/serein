<script setup lang="ts">
import type { NotificationItem } from '@serein/types';

definePageMeta({ layout: 'account', middleware: 'auth' });

const api = useApi();
const fmt = useFormat();
const toast = useToast();

const { data, pending, error, refresh } = await useAsyncData('account:notifications', () =>
  api.get<{ items: NotificationItem[]; unreadCount: number }>('/notifications', { limit: 80 }),
);

const busy = ref(false);

async function markRead(item: NotificationItem): Promise<void> {
  if (item.isRead) return;
  try {
    await api.post(`/notifications/${item.id}/read`);
    if (data.value) {
      data.value = {
        items: data.value.items.map((entry) => (entry.id === item.id ? { ...entry, isRead: true } : entry)),
        unreadCount: Math.max(0, data.value.unreadCount - 1),
      };
    }
  } catch (err) {
    toast.error('Could not update notification', err instanceof Error ? err.message : undefined);
  }
}

async function markAll(): Promise<void> {
  busy.value = true;
  try {
    await api.post('/notifications/read-all');
    await refresh();
    toast.success('All notifications marked as read');
  } catch (err) {
    toast.error('Could not update notifications', err instanceof Error ? err.message : undefined);
  } finally {
    busy.value = false;
  }
}

async function open(item: NotificationItem): Promise<void> {
  await markRead(item);
  if (item.link) await navigateTo(item.link);
}

useHead({ title: 'Notifications' });
</script>

<template>
  <div>
    <div class="account-head">
      <div>
        <span class="eyebrow">Stay in the loop</span>
        <h1>Notifications</h1>
        <p>Payment reviews, appointment updates, order progress and membership rewards.</p>
      </div>
      <button v-if="data && data.unreadCount > 0" type="button" class="btn btn-outline btn-sm" :disabled="busy" @click="markAll"><UiIcon name="check" :size="15" /> Mark all as read</button>
    </div>

    <div v-if="pending && !data" class="loading-block panel"><span class="spinner" /> Loading notifications…</div>
    <div v-else-if="error" class="empty-state panel">
      <h3>We couldn't load your notifications.</h3>
      <p>{{ error.message }}</p>
      <button type="button" class="btn btn-primary btn-sm" @click="refresh()">Try again</button>
    </div>
    <div v-else-if="!data || data.items.length === 0" class="empty-state panel">
      <UiIcon name="bell" :size="28" />
      <h3>No notifications yet.</h3>
      <p>Updates about your orders, payments and appointments will appear here.</p>
    </div>
    <div v-else class="list-card">
      <div v-for="item in data.items" :key="item.id" class="list-row" :style="!item.isRead ? { background: '#f5f8f4' } : undefined">
        <div class="list-row-main">
          <strong>
            <span v-if="!item.isRead" class="badge info" style="margin-right: 6px">New</span>{{ item.title }}
          </strong>
          <span>{{ item.message }}</span>
          <span>{{ fmt.formatDateTime(item.createdAt) }}</span>
        </div>
        <div class="flex gap-8 items-center wrap-flex">
          <button v-if="!item.isRead" type="button" class="btn btn-ghost btn-xs" @click="markRead(item)">Mark read</button>
          <button v-if="item.link" type="button" class="btn btn-outline btn-xs" @click="open(item)">Open <UiIcon name="arrow-right" :size="13" /></button>
        </div>
      </div>
    </div>
  </div>
</template>
