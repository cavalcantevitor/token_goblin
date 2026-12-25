import { esc, ic } from '../core/format';

export interface ToastOptions {
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
}

export function showToast(msg: string, options?: ToastOptions): void {
  const stack = document.getElementById('toastStack');
  if (!stack) return;
  // Keep feedback crisp: replace existing transient toasts when stepping rapidly
  stack.innerHTML = '';

  const t = document.createElement('div');
  t.className = 'ds-toast ds-toast--ok';
  t.innerHTML = `${ic('check')}<span>${esc(msg)}</span>${
    options?.actionLabel
      ? `<button class="ds-toast-undo" type="button">${esc(options.actionLabel)}</button>`
      : ''
  }`;
  stack.appendChild(t);

  const dismiss = () => {
    t.style.opacity = '0';
    t.style.transform = 'translateY(4px)';
    t.style.transition = 'opacity 140ms ease, transform 140ms ease';
    window.setTimeout(() => t.remove(), 160);
  };

  let timer = window.setTimeout(dismiss, options?.durationMs ?? (options?.actionLabel ? 4200 : 2400));

  if (options?.actionLabel && options?.onAction) {
    t.querySelector('.ds-toast-undo')?.addEventListener('click', () => {
      window.clearTimeout(timer);
      t.remove();
      options.onAction!();
    });
  }
}
