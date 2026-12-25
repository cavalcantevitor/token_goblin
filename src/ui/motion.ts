/** Subtle motion utilities: sliding indicators, KPI number tween, FLIP row reorder, reduced motion. */

export const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Sync a sliding underline or pill indicator inside a tablist or segmented control. */
export function syncSlidingIndicator(
  container: HTMLElement | null,
  activeSelector: string,
  sliderClass: string,
  animate = true,
): void {
  if (!container) return;
  let slider = container.querySelector<HTMLElement>(`.${sliderClass}`);
  if (!slider) {
    slider = document.createElement('span');
    slider.className = sliderClass;
    slider.setAttribute('aria-hidden', 'true');
    container.appendChild(slider);
    container.classList.add('has-slider');
  }
  const active = container.querySelector<HTMLElement>(activeSelector);
  if (!active || active.offsetWidth === 0) {
    slider.classList.remove('is-ready');
    return;
  }
  const left = active.offsetLeft;
  const width = active.offsetWidth;
  if (!animate || prefersReducedMotion() || !slider.classList.contains('is-ready')) {
    slider.style.transition = 'none';
    slider.style.transform = `translateX(${left}px)`;
    slider.style.width = `${width}px`;
    void slider.offsetWidth;
    slider.style.transition = '';
    slider.classList.add('is-ready');
  } else {
    slider.style.transform = `translateX(${left}px)`;
    slider.style.width = `${width}px`;
  }
}

const tweenTimers = new WeakMap<HTMLElement, number>();
const lastValues = new Map<string, number>();

/** Smooth, quick tabular-nums value interpolation (~200ms) for KPI hero numbers. */
export function tweenNumber(
  key: string,
  el: HTMLElement | null,
  target: number,
  formatFn: (v: number) => string,
  durationMs = 210,
): void {
  if (!el) return;
  const prev = lastValues.get(key);
  lastValues.set(key, target);

  if (prev === undefined || Math.abs(target - prev) < 1e-6 || prefersReducedMotion()) {
    el.textContent = formatFn(target);
    return;
  }

  const prevRaf = tweenTimers.get(el);
  if (prevRaf) cancelAnimationFrame(prevRaf);

  const start = performance.now();
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / durationMs);
    const eased = 1 - Math.pow(1 - t, 3);
    el.textContent = formatFn(prev + (target - prev) * eased);
    if (t < 1) {
      tweenTimers.set(el, requestAnimationFrame(step));
    } else {
      el.textContent = formatFn(target);
      tweenTimers.delete(el);
    }
  };
  tweenTimers.set(el, requestAnimationFrame(step));
}

/** Capture row top positions before DOM re-render for lightweight FLIP animation. */
export function captureFlipPositions(container: HTMLElement, attr: string): Map<string, number> {
  const map = new Map<string, number>();
  if (prefersReducedMotion()) return map;
  container.querySelectorAll<HTMLElement>(`[${attr}]`).forEach(el => {
    const id = el.getAttribute(attr);
    if (id) map.set(id, el.getBoundingClientRect().top);
  });
  return map;
}

/** Animate rows smoothly from their previous Y position to their new rank position. */
export function playFlipPositions(container: HTMLElement, attr: string, prevTops: Map<string, number>): void {
  if (!prevTops.size || prefersReducedMotion()) return;
  container.querySelectorAll<HTMLElement>(`[${attr}]`).forEach(el => {
    const id = el.getAttribute(attr);
    if (!id || !prevTops.has(id)) return;
    const oldTop = prevTops.get(id)!;
    const newTop = el.getBoundingClientRect().top;
    const dy = oldTop - newTop;
    if (Math.abs(dy) < 2) return;
    el.style.transition = 'none';
    el.style.transform = `translateY(${dy}px)`;
    void el.offsetHeight;
    el.style.transition = 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)';
    el.style.transform = '';
    const cleanup = () => {
      el.style.transition = '';
      el.removeEventListener('transitionend', cleanup);
    };
    el.addEventListener('transitionend', cleanup);
  });
}

/** Animate bar height/width transitions from previous cached % sizes when re-rendering charts. */
export function animateBarSizes(
  container: HTMLElement,
  attr: string,
  prop: 'height' | 'width',
  prevSizes: Map<string, string>,
): void {
  if (!prevSizes.size || prefersReducedMotion()) return;
  container.querySelectorAll<HTMLElement>(`[${attr}]`).forEach(el => {
    const id = el.getAttribute(attr);
    if (!id || !prevSizes.has(id)) return;
    const targetVal = el.style[prop];
    const oldVal = prevSizes.get(id)!;
    if (!targetVal || oldVal === targetVal) return;
    el.style.transition = 'none';
    el.style[prop] = oldVal;
    void el.offsetHeight;
    el.style.transition = `${prop} 260ms cubic-bezier(0.22, 1, 0.36, 1)`;
    el.style[prop] = targetVal;
  });
}
