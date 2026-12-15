export interface ToastItem {
  id: number;
  type: 'success' | 'error' | 'info';
  title: string;
  message?: string;
}

let toastSequence = 0;

export function useToast() {
  const toasts = useState<ToastItem[]>('ui:toasts', () => []);

  function remove(id: number): void {
    toasts.value = toasts.value.filter((toast) => toast.id !== id);
  }

  function push(input: Omit<ToastItem, 'id'>, duration = 5200): void {
    const id = ++toastSequence;
    toasts.value = [...toasts.value.slice(-3), { ...input, id }];
    if (import.meta.client) {
      window.setTimeout(() => remove(id), duration);
    }
  }

  return {
    toasts,
    remove,
    push,
    success: (title: string, message?: string) => push({ type: 'success', title, message }),
    error: (title: string, message?: string) => push({ type: 'error', title, message }, 7000),
    info: (title: string, message?: string) => push({ type: 'info', title, message }),
  };
}
