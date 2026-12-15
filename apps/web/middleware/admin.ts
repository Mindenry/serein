export default defineNuxtRouteMiddleware((to) => {
  const auth = useAuth();
  if (!auth.isAuthenticated.value) {
    return navigateTo({ path: '/login', query: { redirect: to.fullPath } });
  }
  if (auth.isStaff.value) return navigateTo('/staff');
  if (!auth.isAdmin.value) return navigateTo('/account');
});
