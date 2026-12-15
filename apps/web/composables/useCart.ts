export interface CartLine {
  variantId: string;
  productId: string;
  productName: string;
  variantName: string;
  slug: string;
  imageUrl: string | null;
  priceMinor: number;
  quantity: number;
  maxQuantity?: number;
}

const CART_KEY = 'serein.cart.v1';

export function useCart() {
  const items = useState<CartLine[]>('cart:items', () => []);
  const hydrated = useState<boolean>('cart:hydrated', () => false);

  const itemCount = computed(() => items.value.reduce((sum, item) => sum + item.quantity, 0));
  const subtotalMinor = computed(() => items.value.reduce((sum, item) => sum + item.priceMinor * item.quantity, 0));

  function persist(): void {
    if (!import.meta.client) return;
    try {
      localStorage.setItem(CART_KEY, JSON.stringify(items.value));
    } catch {
      /* storage unavailable (private mode) — cart remains in memory for this tab */
    }
  }

  function hydrate(): void {
    if (!import.meta.client || hydrated.value) return;
    hydrated.value = true;
    try {
      const raw = localStorage.getItem(CART_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as CartLine[];
      if (Array.isArray(parsed)) {
        items.value = parsed.filter(
          (line) => line && typeof line.variantId === 'string' && typeof line.quantity === 'number' && line.quantity > 0,
        );
      }
    } catch {
      items.value = [];
    }
  }

  function add(line: Omit<CartLine, 'quantity'>, quantity = 1): void {
    const max = Math.min(line.maxQuantity ?? 50, 50);
    const existing = items.value.find((item) => item.variantId === line.variantId);
    if (existing) {
      existing.quantity = Math.min(existing.quantity + quantity, max);
      existing.priceMinor = line.priceMinor;
      existing.maxQuantity = line.maxQuantity;
    } else {
      items.value.push({ ...line, quantity: Math.min(Math.max(quantity, 1), max) });
    }
    persist();
  }

  function updateQuantity(variantId: string, quantity: number): void {
    const line = items.value.find((item) => item.variantId === variantId);
    if (!line) return;
    const max = Math.min(line.maxQuantity ?? 50, 50);
    line.quantity = Math.min(Math.max(quantity, 1), Math.max(max, 1));
    persist();
  }

  function remove(variantId: string): void {
    items.value = items.value.filter((item) => item.variantId !== variantId);
    persist();
  }

  function clear(): void {
    items.value = [];
    persist();
  }

  function replace(next: CartLine[]): void {
    items.value = next;
    persist();
  }

  return { items, hydrated, itemCount, subtotalMinor, hydrate, add, updateQuantity, remove, clear, replace };
}
