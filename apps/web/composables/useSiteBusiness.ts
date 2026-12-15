import type { BusinessInfo } from '@serein/types';

export interface SiteBusiness extends BusinessInfo {
  id: string;
  settings: Record<string, string | number>;
}

export function useSiteBusiness() {
  const api = useApi();
  return useAsyncData<SiteBusiness | null>('site:business', () => api.get<SiteBusiness>('/public/business'), {
    default: () => null,
  });
}
