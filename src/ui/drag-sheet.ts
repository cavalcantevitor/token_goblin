/** Native-feeling vertical drag-to-dismiss for mobile Bottom Sheets (full header + scroll-top body). */
export interface DragSheetOptions {
  scrollEl?: HTMLElement | null;
  backdropEl?: HTMLElement | null;
  extraHandles?: (HTMLElement | null)[];
  isEnabled?: () => boolean;
}

export function attachDragToDismiss(
  handleEl: HTMLElement | null,
  sheetEl: HTMLElement | null,
  onClose: () => void,
  options: DragSheetOptions = {},
): void {
  if (!sheetEl) return;
  const handles = [handleEl, ...(options.extraHandles || [])].filter(Boolean) as HTMLElement[];
  const scrollEl = options.scrollEl || sheetEl;
  const backdropEl = options.backdropEl || null;

  let startX = 0;
  let startY = 0;
  let startT = 0;
  let dy = 0;
  let eligible = false;
  let fromHandle = false;
  let dragging = false;

  const isTargetInsideHandles = (target: EventTarget | null): boolean => {
    if (!(target instanceof Node)) return false;
    return handles.some(h => h.contains(target));
  };

  sheetEl.addEventListener(
    'touchstart',
    e => {
      const enabled = options.isEnabled ? options.isEnabled() : window.innerWidth <= 1100;
      if (!enabled || e.touches.length !== 1) return;
      const target = e.target as HTMLElement | null;
      fromHandle = isTargetInsideHandles(target);
      const isInteractive = !!target?.closest('input, select, textarea, button, a, .ds-menu');
      const atTop = (scrollEl?.scrollTop ?? 0) <= 1;
      if (!fromHandle && (isInteractive || !atTop)) {
        eligible = false;
        return;
      }
      eligible = true;
      dragging = false;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      startT = Date.now();
      dy = 0;
    },
    { passive: true },
  );

  sheetEl.addEventListener(
    'touchmove',
    e => {
      if (!eligible || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - startX;
      const rawDy = e.touches[0].clientY - startY;

      if (!dragging) {
        if (rawDy < 0 && !fromHandle) {
          eligible = false;
          return;
        }
        if (Math.abs(rawDy) > 8 && rawDy > 0 && Math.abs(rawDy) > Math.abs(dx) * 1.2) {
          dragging = true;
          sheetEl.classList.add('is-dragging');
        } else if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(rawDy)) {
          eligible = false;
          return;
        } else {
          return;
        }
      }

      dy = Math.max(0, rawDy);
      sheetEl.style.transform = `translateY(${dy}px)`;
      if (backdropEl) {
        const opacity = Math.max(0.15, 1 - dy / 360);
        backdropEl.style.opacity = opacity.toFixed(3);
      }
    },
    { passive: true },
  );

  const finish = () => {
    if (!eligible) return;
    eligible = false;
    if (!dragging) return;
    dragging = false;
    sheetEl.classList.remove('is-dragging');
    const dt = Math.max(1, Date.now() - startT);
    const velocity = dy / dt;
    sheetEl.style.transform = '';
    if (backdropEl) backdropEl.style.opacity = '';
    if (dy > 85 || (dy > 32 && velocity > 0.42)) {
      onClose();
    }
  };

  sheetEl.addEventListener('touchend', finish, { passive: true });
  sheetEl.addEventListener('touchcancel', finish, { passive: true });
}
