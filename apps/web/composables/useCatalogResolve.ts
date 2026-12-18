import type { Paginated, ProductSummary, ServiceSummary } from '@serein/types';

// Public catalogue id → slug maps. Fetched at most once per app session and
// shared by every account page that needs a deep link into a PDP.
let productSlugs: Map<string, string> | null = null;
let productLoad: Promise<Map<string, string>> | null = null;
let serviceSlugs: Map<string, string> | null = null;
let serviceLoad: Promise<Map<string, string>> | null = null;

function ensureProductSlugs(): Promise<Map<string, string>> {
  if (productSlugs) return Promise.resolve(productSlugs);
  if (!productLoad) {
    productLoad = useApi()
      .get<Paginated<ProductSummary>>('/public/products', { limit: 48, sort: 'name_asc' })
      .then((page) => {
        const map = new Map<string, string>(page.items.map((product) => [product.id, product.slug]));
        productSlugs = map;
        return map;
      })
      .catch(() => {
        // A failed catalogue load is not fatal to the page: forget this attempt
        // so a later call can retry, and answer this one with an empty map.
        productLoad = null;
        return new Map<string, string>();
      });
  }
  return productLoad;
}

function ensureServiceSlugs(): Promise<Map<string, string>> {
  if (serviceSlugs) return Promise.resolve(serviceSlugs);
  if (!serviceLoad) {
    serviceLoad = useApi()
      .get<ServiceSummary[]>('/public/services', { sort: 'name_asc' })
      .then((services) => {
        const map = new Map<string, string>(services.map((service) => [service.id, service.slug]));
        serviceSlugs = map;
        return map;
      })
      .catch(() => {
        serviceLoad = null;
        return new Map<string, string>();
      });
  }
  return serviceLoad;
}

/** Resolve a product id to its public shop slug, or null when unknown. */
export async function resolveProductSlug(productId: string): Promise<string | null> {
  if (import.meta.server) return null;
  const slugs = await ensureProductSlugs();
  return slugs.get(productId) ?? null;
}

/** Resolve a service id to its public detail slug, or null when unknown. */
export async function resolveServiceSlug(serviceId: string): Promise<string | null> {
  if (import.meta.server) return null;
  const slugs = await ensureServiceSlugs();
  return slugs.get(serviceId) ?? null;
}
