export default defineNuxtRouteMiddleware(() => {
  const auth = useAuth();
  if (auth.isAuthenticated.value) return navigateTo(homeForRole(auth.role.value));
});
