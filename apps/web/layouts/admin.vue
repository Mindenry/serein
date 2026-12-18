<script setup lang="ts">
import type { Permission } from '@serein/shared';

const route = useRoute();
const auth = useAuth();
const fmt = useFormat();

interface NavItem {
  to: string;
  label: string;
  icon: string;
  permission: Permission;
  exact?: boolean;
}
const NAV: Array<{ label: string; items: NavItem[] }> = [
  {
    label: 'Overview',
    items: [
      { to: '/admin', label: 'Dashboard', icon: 'dashboard', permission: 'dashboard:read', exact: true },
      { to: '/admin/calendar', label: 'Calendar', icon: 'calendar', permission: 'appointments:read' },
      { to: '/admin/appointments', label: 'Appointments', icon: 'clock', permission: 'appointments:read' },
      { to: '/admin/orders', label: 'Orders', icon: 'orders', permission: 'orders:read' },
      { to: '/admin/payments', label: 'Payments', icon: 'payments', permission: 'payments:read' },
    ],
  },
  {
    label: 'Commerce',
    items: [
      { to: '/admin/products', label: 'Products', icon: 'products', permission: 'catalog:read' },
      { to: '/admin/inventory', label: 'Inventory', icon: 'inventory', permission: 'inventory:read' },
      { to: '/admin/promotions', label: 'Promotions', icon: 'promotions', permission: 'promotions:read' },
    ],
  },
  {
    label: 'Studio',
    items: [
      { to: '/admin/services', label: 'Services', icon: 'services', permission: 'catalog:read' },
      { to: '/admin/staff', label: 'Staff', icon: 'staff', permission: 'staff:read' },
      { to: '/admin/schedules', label: 'Schedules', icon: 'calendar', permission: 'schedules:read' },
      { to: '/admin/customers', label: 'Customers', icon: 'customers', permission: 'customers:read' },
      { to: '/admin/reviews', label: 'Reviews', icon: 'star', permission: 'settings:read' },
      { to: '/admin/membership', label: 'Membership', icon: 'membership', permission: 'membership:read' },
    ],
  },
  {
    label: 'Insights',
    items: [
      { to: '/admin/reports', label: 'Reports', icon: 'reports', permission: 'reports:read' },
      { to: '/admin/audit-logs', label: 'Audit logs', icon: 'audit', permission: 'audit:read' },
      { to: '/admin/settings', label: 'Settings', icon: 'settings', permission: 'settings:read' },
    ],
  },
];

const collapsed = ref(false);
const mobileOpen = ref(false);
const searchQuery = ref('');
const searchFocused = ref(false);
const profileOpen = ref(false);
const profileWrap = ref<HTMLElement | null>(null);

const visibleGroups = computed(() =>
  NAV.map((group) => ({ ...group, items: group.items.filter((item) => auth.can(item.permission)) })).filter((group) => group.items.length > 0),
);
const allItems = computed(() => visibleGroups.value.flatMap((group) => group.items.map((item) => ({ ...item, group: group.label }))));
const searchResults = computed(() => {
  const query = searchQuery.value.trim().toLowerCase();
  if (!query) return allItems.value.slice(0, 6);
  return allItems.value.filter((item) => item.label.toLowerCase().includes(query) || item.group.toLowerCase().includes(query)).slice(0, 8);
});
const currentTitle = computed(() => {
  const match = allItems.value.find((item) => (item.exact ? route.path === item.to : route.path === item.to || route.path.startsWith(`${item.to}/`)));
  return match?.label ?? 'Admin';
});
const breadcrumbs = computed(() => (route.path === '/admin' ? [{ label: 'Overview' }] : [{ label: 'Admin', to: '/admin' }, { label: currentTitle.value }]));

function isActive(item: NavItem): boolean {
  return item.exact ? route.path === item.to : route.path === item.to || route.path.startsWith(`${item.to}/`);
}

function selectSearch(item: { to: string }): void {
  searchQuery.value = '';
  searchFocused.value = false;
  void navigateTo(item.to);
}

function onSearchBlur(): void {
  window.setTimeout(() => {
    searchFocused.value = false;
  }, 150);
}

function onProfileDocumentClick(event: MouseEvent): void {
  if (profileOpen.value && profileWrap.value && !profileWrap.value.contains(event.target as Node)) profileOpen.value = false;
}

function toggleCollapsed(): void {
  collapsed.value = !collapsed.value;
  if (import.meta.client) localStorage.setItem('serein.admin.collapsed', collapsed.value ? '1' : '0');
}

async function signOut(): Promise<void> {
  profileOpen.value = false;
  await auth.logout();
  await navigateTo('/login');
}

watch(
  () => route.fullPath,
  () => {
    mobileOpen.value = false;
    profileOpen.value = false;
  },
);

onMounted(() => {
  collapsed.value = localStorage.getItem('serein.admin.collapsed') === '1' && window.innerWidth > 980;
  document.addEventListener('click', onProfileDocumentClick);
});
onBeforeUnmount(() => document.removeEventListener('click', onProfileDocumentClick));

useHead({ title: computed(() => `${currentTitle.value} · Admin`) });
</script>

<template>
  <div class="admin-root">
    <a href="#admin-content" class="skip-link">Skip to content</a>
    <div v-if="mobileOpen" class="sidebar-backdrop" @click="mobileOpen = false" />
    <aside class="admin-sidebar" :class="{ collapsed, 'mobile-open': mobileOpen }" aria-label="Admin navigation">
      <div class="admin-brand">
        <NuxtLink to="/admin" class="brand">
          <span class="brand-text">SEREIN<small>Studio operations</small></span>
        </NuxtLink>
        <button type="button" class="sidebar-collapse" :aria-label="collapsed ? 'Expand sidebar' : 'Collapse sidebar'" @click="toggleCollapsed">
          <UiIcon :name="collapsed ? 'chevron-right' : 'chevron-left'" :size="15" />
        </button>
      </div>
      <nav class="admin-nav">
        <div v-for="group in visibleGroups" :key="group.label" class="admin-nav-group">
          <div class="admin-nav-label">{{ group.label }}</div>
          <NuxtLink
            v-for="item in group.items"
            :key="item.to"
            :to="item.to"
            class="admin-nav-link"
            :class="{ active: isActive(item) }"
            :title="collapsed ? item.label : undefined"
          >
            <UiIcon :name="item.icon" :size="18" />
            <span>{{ item.label }}</span>
          </NuxtLink>
        </div>
      </nav>
      <div class="admin-sidebar-foot">
        SEREIN Studio · single branch<br />
        Asia/Bangkok · THB · Sandbox payments
      </div>
    </aside>

    <div class="admin-main" :class="{ collapsed }">
      <header class="admin-topbar">
        <button type="button" class="icon-btn admin-mobile-menu" aria-label="Open admin menu" @click="mobileOpen = true">
          <UiIcon name="menu" :size="20" />
        </button>
        <nav class="admin-breadcrumbs" aria-label="Breadcrumbs">
          <template v-for="(crumb, index) in breadcrumbs" :key="index">
            <UiIcon v-if="index > 0" name="chevron-right" :size="12" />
            <NuxtLink v-if="crumb.to" :to="crumb.to">{{ crumb.label }}</NuxtLink>
            <span v-else aria-current="page">{{ crumb.label }}</span>
          </template>
        </nav>

        <div class="admin-search">
          <UiIcon name="search" :size="16" />
          <input
            v-model="searchQuery"
            type="search"
            placeholder="Jump to a module…"
            aria-label="Search admin modules"
            @focus="searchFocused = true"
            @blur="onSearchBlur"
            @keydown.enter.prevent="searchResults[0] && selectSearch(searchResults[0])"
          />
          <div v-if="searchFocused" class="admin-search-results">
            <button v-for="item in searchResults" :key="item.to" type="button" @mousedown.prevent="selectSearch(item)">
              <UiIcon :name="item.icon" :size="15" />
              <span>{{ item.label }}<small>{{ item.group }}</small></span>
            </button>
            <div v-if="searchResults.length === 0" class="dropdown-item"><span>No modules match “{{ searchQuery }}”.</span></div>
          </div>
        </div>

        <div class="admin-top-actions">
          <NotificationBell />
          <div ref="profileWrap" class="dropdown-wrap" data-dropdown>
            <button type="button" class="user-chip" :aria-expanded="profileOpen" aria-haspopup="true" @click="profileOpen = !profileOpen">
              <span class="user-avatar">{{ fmt.initials(auth.user.value?.fullName) }}</span>
              <span class="user-chip-text">
                <strong>{{ auth.user.value?.fullName }}</strong>
                <span>{{ fmt.roleLabel(auth.user.value?.role) }}</span>
              </span>
              <UiIcon name="chevron-down" :size="14" />
            </button>
            <div v-if="profileOpen" class="dropdown-panel" style="width: 248px" role="menu">
              <div style="padding: 14px 15px; border-bottom: 1px solid var(--line)">
                <strong style="display: block; font-size: 13px">{{ auth.user.value?.fullName }}</strong>
                <span style="display: block; font-size: 12px; color: var(--muted); margin-top: 2px">{{ auth.user.value?.email }}</span>
                <span class="badge plain" style="margin-top: 8px">{{ fmt.roleLabel(auth.user.value?.role) }}</span>
              </div>
              <NuxtLink v-if="auth.can('settings:read')" to="/admin/settings" class="dropdown-item" role="menuitem"><strong>Workspace settings</strong><span>Business rules and content</span></NuxtLink>
              <NuxtLink to="/" class="dropdown-item" role="menuitem"><strong>View storefront</strong><span>Open the public site</span></NuxtLink>
              <button type="button" class="dropdown-item" role="menuitem" @click="signOut"><strong>Sign out</strong><span>End this session</span></button>
            </div>
          </div>
        </div>
      </header>

      <main id="admin-content" class="admin-content" tabindex="-1">
        <slot />
      </main>
    </div>
  </div>
</template>

<style scoped>
.sidebar-backdrop {
  position: fixed;
  inset: 0;
  z-index: 65;
  background: rgba(15, 22, 18, 0.45);
}
</style>
