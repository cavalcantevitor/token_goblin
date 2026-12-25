import { syncSlidingIndicator } from './motion';

const segmentedSyncers: (() => void)[] = [];

export function syncAllSegmentedSliders(): void {
  for (const fn of segmentedSyncers) fn();
}

export function bindSegmented<T extends string>(
  id: string,
  initialVal: T,
  onChange: (val: T) => void,
): (val: T) => void {
  const el = document.getElementById(id);
  if (!el) return () => {};

  const syncSlider = (animate: boolean) => {
    syncSlidingIndicator(el, '.ds-seg-btn[aria-pressed="true"]', 'seg-slider', animate);
  };

  const sync = (val: T, animate = true) => {
    el.querySelectorAll<HTMLButtonElement>('.ds-seg-btn').forEach(b => {
      b.setAttribute('aria-pressed', String(b.dataset.val === val));
    });
    requestAnimationFrame(() => syncSlider(animate));
  };

  segmentedSyncers.push(() => syncSlider(false));
  sync(initialVal, false);

  el.addEventListener('click', e => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.ds-seg-btn');
    if (!btn || !btn.dataset.val) return;
    const v = btn.dataset.val as T;
    sync(v, true);
    onChange(v);
  });

  return (val: T) => sync(val, true);
}
