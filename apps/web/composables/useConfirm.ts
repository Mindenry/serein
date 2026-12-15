export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
}

export interface ConfirmState extends ConfirmOptions {
  open: boolean;
  confirmLabel: string;
  cancelLabel: string;
  tone: 'danger' | 'primary';
}

let pendingResolver: ((value: boolean) => void) | null = null;

export function useConfirm() {
  const state = useState<ConfirmState>('ui:confirm', () => ({
    open: false,
    title: '',
    message: '',
    confirmLabel: 'Confirm',
    cancelLabel: 'Cancel',
    tone: 'primary',
  }));

  function confirm(options: ConfirmOptions): Promise<boolean> {
    pendingResolver?.(false);
    state.value = {
      open: true,
      ...options,
      confirmLabel: options.confirmLabel ?? 'Confirm',
      cancelLabel: options.cancelLabel ?? 'Cancel',
      tone: options.tone ?? 'primary',
    };
    return new Promise<boolean>((resolve) => {
      pendingResolver = resolve;
    });
  }

  function respond(value: boolean): void {
    state.value = { ...state.value, open: false };
    const resolve = pendingResolver;
    pendingResolver = null;
    resolve?.(value);
  }

  return { state, confirm, respond };
}
