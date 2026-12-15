<script setup lang="ts">
import type { AppointmentSummary, MembershipSummary, NotificationItem, OrderSummary, Paginated } from '@serein/types';

definePageMeta({ layout: 'account', middleware: 'auth' });

const api = useApi();
const auth = useAuth();
const fmt = useFormat();

const { data, pending, error, refresh } = await useAsyncData('account:overview', async () => {
  const [appointments, upcoming, orders, membership, notifications] = await Promise.all([
    api.get<Paginated<AppointmentSummary>>('/me/appointments', { limit: 1 }),
    api.get<Paginated<AppointmentSummary>>('/me/appointments', { upcoming: 'true', limit: 1 }),
    api.get<Paginated<OrderSummary>>('/orders', { limit: 3 }),
    api.get<MembershipSummary>('/me/membership'),
    api.get<{ items: NotificationItem[]; unreadCount: number }>('/notifications', { limit: 4 }),
  ]);
  return {
    nextAppointment: upcoming.items[0] ?? null,
    appointmentsTotal: appointments.total,
    orders: orders.items,
    ordersTotal: orders.total,
    membership,
    notifications: notifications.items,
    unread: notifications.unreadCount,
  };
});

const firstName = computed(() => auth.user.value?.fullName.split(' ')[0] ?? 'there');
useHead({ title: 'Your account' });
</script>

<template>
  <div>
    <div class="account-head">
      <div>
        <span class="eyebrow">Your space</span>
        <h1>Good to see you, {{ firstName }}.</h1>
        <p>Appointments, orders, payments and membership — all in one calm place.</p>
      </div>
      <div class="flex gap-8 wrap-flex">
        <NuxtLink to="/booking" class="btn btn-primary btn-sm"><UiIcon name="calendar" :size="15" /> Book a treatment</NuxtLink>
        <NuxtLink to="/shop" class="btn btn-outline btn-sm">Shop the collection</NuxtLink>
      </div>
    </div>

    <div v-if="pending && !data" class="loading-block"><span class="spinner" /> Loading your account…</div>
    <div v-else-if="error" class="empty-state panel">
      <h3>We couldn't load your account.</h3>
      <p>{{ error.message }}</p>
      <button type="button" class="btn btn-primary btn-sm" @click="refresh()">Try again</button>
    </div>

    <template v-else-if="data">
      <div class="stat-grid">
        <div class="stat-card accent">
          <span class="stat-label">Membership points</span>
          <div class="stat-value">{{ data.membership.pointsBalance.toLocaleString('en-US') }}</div>
          <div class="stat-hint">{{ fmt.statusLabel(data.membership.tier) }} member<span v-if="data.membership.nextTier"> · {{ data.membership.nextTier.pointsNeeded }} to {{ fmt.statusLabel(data.membership.nextTier.tier) }}</span></div>
        </div>
        <div class="stat-card">
          <span class="stat-label">Upcoming appointments</span>
          <div class="stat-value">{{ data.nextAppointment ? '1+' : '0' }}</div>
          <div class="stat-hint">{{ data.nextAppointment ? fmt.formatDateTime(data.nextAppointment.startAt) : 'Nothing booked yet' }}</div>
        </div>
        <div class="stat-card">
          <span class="stat-label">Orders</span>
          <div class="stat-value">{{ data.ordersTotal }}</div>
          <div class="stat-hint">Across your account history</div>
        </div>
        <div class="stat-card">
          <span class="stat-label">Unread updates</span>
          <div class="stat-value">{{ data.unread }}</div>
          <div class="stat-hint">{{ data.unread ? 'Payment or appointment news' : 'You are all caught up' }}</div>
        </div>
      </div>

      <div class="stack-lg" style="margin-top: 24px">
        <section class="list-card" aria-labelledby="next-appt-title">
          <div class="list-card-head">
            <h2 id="next-appt-title">Your next appointment</h2>
            <NuxtLink to="/account/appointments" class="btn-link">All appointments <UiIcon name="arrow-right" :size="14" /></NuxtLink>
          </div>
          <div v-if="data.nextAppointment" class="panel-pad">
            <div class="flex gap-16 wrap-flex items-center">
              <img :src="data.nextAppointment.serviceImageUrl || '/images/services/facial.jpg'" :alt="data.nextAppointment.serviceName" width="92" height="92" style="width: 92px; height: 92px; object-fit: cover; border-radius: 8px" />
              <div class="grow">
                <StatusBadge :status="data.nextAppointment.status" />
                <h3 class="serif" style="font-size: 30px; margin: 8px 0 4px">{{ data.nextAppointment.serviceName }}</h3>
                <p class="muted" style="font-size: 13.5px">
                  {{ fmt.formatDate(data.nextAppointment.startAt) }} · {{ fmt.formatTime(data.nextAppointment.startAt) }}–{{ fmt.formatTime(data.nextAppointment.endAt) }} with {{ data.nextAppointment.staffName }}
                </p>
                <p v-if="data.nextAppointment.status === 'PENDING_PAYMENT'" class="error-text" style="margin-top: 6px">
                  {{ data.nextAppointment.paymentDueAt ? `Complete your demo deposit before ${fmt.formatTime(data.nextAppointment.paymentDueAt)} to keep this time.` : 'Complete your demo deposit to confirm this time.' }}
                </p>
              </div>
              <NuxtLink :to="`/account/appointments/${data.nextAppointment.id}`" class="btn btn-primary btn-sm">{{ data.nextAppointment.status === 'PENDING_PAYMENT' ? 'Complete payment' : 'View appointment' }}</NuxtLink>
            </div>
          </div>
          <div v-else class="empty-state compact">
            <UiIcon name="calendar" :size="26" />
            <h3 style="font-size: 24px">No upcoming appointments.</h3>
            <p>When you're ready for an hour to yourself, the treatment menu is open.</p>
            <NuxtLink to="/booking" class="btn btn-outline btn-sm">Book a treatment</NuxtLink>
          </div>
        </section>

        <div class="admin-grid-2 even">
          <section class="list-card" aria-labelledby="recent-orders-title">
            <div class="list-card-head">
              <h2 id="recent-orders-title" style="font-size: 24px">Recent orders</h2>
              <NuxtLink to="/account/orders" class="btn-link">All orders <UiIcon name="arrow-right" :size="14" /></NuxtLink>
            </div>
            <div v-if="data.orders.length === 0" class="empty-state compact">
              <p>You haven't placed an order yet.</p>
              <NuxtLink to="/shop" class="btn btn-outline btn-sm">Shop the collection</NuxtLink>
            </div>
            <div v-else>
              <div v-for="order in data.orders" :key="order.id" class="list-row">
                <div class="list-row-main">
                  <strong>{{ order.orderNumber }} <StatusBadge :status="order.status" style="margin-left: 6px" /></strong>
                  <span>{{ fmt.formatDate(order.createdAt) }} · {{ order.itemCount }} item{{ order.itemCount === 1 ? '' : 's' }} · {{ fmt.statusLabel(order.fulfillmentType) }}</span>
                </div>
                <strong style="font-size: 14px">{{ fmt.minorToTHB(order.totalMinor) }}</strong>
                <NuxtLink :to="`/account/orders/${order.id}`" class="btn-link">View</NuxtLink>
              </div>
            </div>
          </section>

          <section class="list-card" aria-labelledby="updates-title">
            <div class="list-card-head">
              <h2 id="updates-title" style="font-size: 24px">Latest updates</h2>
              <NuxtLink to="/account/notifications" class="btn-link">All updates <UiIcon name="arrow-right" :size="14" /></NuxtLink>
            </div>
            <div v-if="data.notifications.length === 0" class="empty-state compact"><p>No updates yet.</p></div>
            <div v-else>
              <div v-for="note in data.notifications" :key="note.id" class="list-row">
                <div class="list-row-main">
                  <strong>{{ note.title }}</strong>
                  <span>{{ note.message }}</span>
                </div>
                <span class="hint nowrap">{{ fmt.formatDateShort(note.createdAt) }}</span>
              </div>
            </div>
          </section>
        </div>
      </div>
    </template>
  </div>
</template>
