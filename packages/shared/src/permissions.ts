export const USER_ROLES = [
  'SUPER_ADMIN',
  'OWNER',
  'MANAGER',
  'RECEPTIONIST',
  'STAFF',
  'CUSTOMER',
] as const;

export type UserRole = (typeof USER_ROLES)[number];

export const STAFF_ROLES: UserRole[] = ['SUPER_ADMIN', 'OWNER', 'MANAGER', 'RECEPTIONIST', 'STAFF'];
export const ADMIN_ROLES: UserRole[] = ['SUPER_ADMIN', 'OWNER', 'MANAGER', 'RECEPTIONIST'];
export const MANAGEMENT_ROLES: UserRole[] = ['SUPER_ADMIN', 'OWNER', 'MANAGER'];

export const PERMISSIONS = [
  'dashboard:read',
  'appointments:read',
  'appointments:write',
  'appointments:own',
  'orders:read',
  'orders:write',
  'orders:own',
  'payments:read',
  'payments:write',
  'payments:own',
  'customers:read',
  'customers:write',
  'catalog:read',
  'catalog:write',
  'inventory:read',
  'inventory:write',
  'staff:read',
  'staff:write',
  'schedules:read',
  'schedules:write',
  'schedules:own',
  'promotions:read',
  'promotions:write',
  'membership:read',
  'membership:write',
  'reports:read',
  'settings:read',
  'settings:write',
  'audit:read',
  'content:write',
  'messages:read',
  'messages:write',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const RECEPTIONIST_PERMISSIONS: Permission[] = [
  'dashboard:read',
  'appointments:read',
  'appointments:write',
  'orders:read',
  'orders:write',
  'payments:read',
  'payments:write',
  'customers:read',
  'customers:write',
  'catalog:read',
  'inventory:read',
  'staff:read',
  'schedules:read',
  'schedules:write',
  'promotions:read',
  'membership:read',
  'messages:read',
  'messages:write',
];

// STAFF uses the dedicated /staff portal; it has no access to admin modules such as the dashboard.
const STAFF_PERMISSIONS: Permission[] = ['appointments:own', 'catalog:read', 'schedules:own'];

const MANAGER_PERMISSIONS: Permission[] = [
  'dashboard:read',
  'appointments:read',
  'appointments:write',
  'orders:read',
  'orders:write',
  'payments:read',
  'payments:write',
  'customers:read',
  'customers:write',
  'catalog:read',
  'catalog:write',
  'inventory:read',
  'inventory:write',
  'staff:read',
  'staff:write',
  'schedules:read',
  'schedules:write',
  'promotions:read',
  'promotions:write',
  'membership:read',
  'membership:write',
  'reports:read',
  'settings:read',
  'audit:read',
  'content:write',
  'messages:read',
  'messages:write',
];

/**
 * Single source of truth for role → permission grants.
 * SUPER_ADMIN and OWNER are platform-wide business owners and receive every permission.
 */
export const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  SUPER_ADMIN: PERMISSIONS,
  OWNER: PERMISSIONS,
  MANAGER: MANAGER_PERMISSIONS,
  RECEPTIONIST: RECEPTIONIST_PERMISSIONS,
  STAFF: STAFF_PERMISSIONS,
  CUSTOMER: ['appointments:own', 'orders:own', 'payments:own'],
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function isAdminRole(role: UserRole): boolean {
  return ADMIN_ROLES.includes(role);
}

export function isManagementRole(role: UserRole): boolean {
  return MANAGEMENT_ROLES.includes(role);
}
