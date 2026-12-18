import { ADMIN_ROLES, hasPermission, type Permission, type UserRole } from '@serein/shared';
import type { AuthResponse, AuthUser, AuthVerificationInfo, RegisterResponse } from '@serein/types';

export interface LoginPayload {
  email: string;
  password: string;
}

export interface RegisterPayload extends LoginPayload {
  fullName: string;
  phone?: string;
}

export function homeForRole(role: UserRole | null | undefined): string {
  if (!role) return '/login';
  if (role === 'CUSTOMER') return '/account';
  if (role === 'STAFF') return '/staff';
  if (ADMIN_ROLES.includes(role)) return '/admin';
  return '/account';
}

export function useAuth() {
  const user = useState<AuthUser | null>('auth:user', () => null);
  const api = useApi();
  const toast = useToast();

  const isAuthenticated = computed(() => Boolean(user.value));
  const role = computed<UserRole | null>(() => user.value?.role ?? null);
  const isCustomer = computed(() => role.value === 'CUSTOMER');
  const isStaff = computed(() => role.value === 'STAFF');
  const isAdmin = computed(() => Boolean(role.value && ADMIN_ROLES.includes(role.value)));

  const can = (permission: Permission): boolean => Boolean(role.value && hasPermission(role.value, permission));

  async function login(payload: LoginPayload): Promise<AuthUser> {
    const response = await api.post<AuthResponse>('/auth/login', payload, { skipRefresh: true });
    user.value = response.user;
    return response.user;
  }

  async function register(payload: RegisterPayload): Promise<{ user: AuthUser; verification?: AuthVerificationInfo }> {
    const response = await api.post<RegisterResponse>('/auth/register', payload, { skipRefresh: true });
    user.value = response.user;
    return { user: response.user, verification: response.verification };
  }

  async function logout(): Promise<void> {
    try {
      await api.post('/auth/logout', undefined, { skipRefresh: true });
    } finally {
      user.value = null;
    }
  }

  async function logoutEverywhere(): Promise<void> {
    try {
      await api.post('/auth/logout-all', undefined, { skipRefresh: true });
    } finally {
      user.value = null;
    }
  }

  async function refreshMe(): Promise<AuthUser | null> {
    try {
      const me = await api.get<AuthUser>('/auth/me');
      user.value = me;
      return me;
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 401) {
        user.value = null;
        return null;
      }
      throw error;
    }
  }

  function showError(error: unknown, fallback = 'Something went wrong. Please try again.'): void {
    const message = error instanceof Error && error.message ? error.message : fallback;
    toast.error('Request failed', message);
  }

  return {
    user,
    role,
    isAuthenticated,
    isCustomer,
    isStaff,
    isAdmin,
    can,
    login,
    register,
    logout,
    logoutEverywhere,
    refreshMe,
    showError,
  };
}
