import { esc } from '../core/format';
import { t } from '../i18n';
import { isCompactLayout } from './layout';

const isTouchOnly = () =>
  typeof window !== 'undefined' && window.matchMedia
    ? !window.matchMedia('(hover: hover) and (pointer: fine)').matches
    : isCompactLayout();

export function hideTip(): void {
  const tip = document.getElementById('tip');
  tip?.classList.remove('is-show');
  tip?.setAttribute('aria-hidden', 'true');
  document.getElementById('touchTipSheet')?.classList.remove('is-open');
}

function positionTip(tip: HTMLElement, x: number, y: number): void {
  const tw = tip.offsetWidth;
  const th = tip.offsetHeight;
  let lx = x;
  let ly = y;
  if (lx + tw > window.innerWidth - 10) lx = Math.max(10, window.innerWidth - tw - 10);
  if (ly + th > window.innerHeight - 10) ly = Math.max(10, y - th - 26);
  tip.style.left = `${lx}px`;
  tip.style.top = `${ly}px`;
}

export function showTouchTip(title: string, detail: string): void {
  const sheet = document.getElementById('touchTipSheet');
  const tEl = document.getElementById('touchTipTitle');
  const bEl = document.getElementById('touchTipBody');
  if (sheet && tEl && bEl) {
    tEl.textContent = title || '';
    bEl.textContent = detail || '';
    sheet.classList.add('is-open');
  }
}

export function showRichTip(
  html: string,
  cx?: number,
  cy?: number,
  touchTitle?: string,
  touchBody?: string,
): void {
  if (isTouchOnly() && cx == null && cy == null) {
    showTouchTip(touchTitle || '', touchBody || '');
    return;
  }
  const tip = document.getElementById('tip');
  if (!tip) return;
  tip.classList.add('is-wide');
  tip.innerHTML = html;
  tip.classList.add('is-show');
  tip.setAttribute('aria-hidden', 'false');
  tip.setAttribute('aria-label', touchTitle || t('modal.tipAria'));
  if (cx != null && cy != null) {
    positionTip(tip, cx + 14, cy + 14);
  }
}

export function showTipForEl(el: HTMLElement, cx?: number, cy?: number): void {
  const raw = el.dataset.tip;
  if (!raw) return;
  const [title, detail] = raw.split('|');

  if (isTouchOnly() && cx == null && cy == null) {
    showTouchTip(title || '', detail || '');
    return;
  }

  const tip = document.getElementById('tip');
  if (!tip) return;
  tip.classList.toggle('is-wide', el.hasAttribute('data-tip-wide'));
  tip.innerHTML = `<b>${esc(title)}</b><span>${esc(detail || '')}</span>`;
  tip.classList.add('is-show');
  tip.setAttribute('aria-hidden', 'false');
  tip.setAttribute('aria-label', title || t('modal.tipAria'));
  if (cx != null && cy != null) {
    positionTip(tip, cx + 14, cy + 14);
  } else {
    const r = el.getBoundingClientRect();
    positionTip(tip, r.left, r.bottom + 8);
  }
}

/** Attach horizontal scrubbing (touch drag + mouse hover) across evenly spaced chart items. */
export function attachScrubber(
  container: Element | null,
  itemSelector: string,
  onFocus: (index: number, el: Element) => void,
  onEnd?: () => void,
): void {
  if (!container) return;
  let lastIdx = -1;

  const resolveIndex = (clientX: number): { idx: number; el: Element } | null => {
    const items = Array.from(container.querySelectorAll(itemSelector));
    if (!items.length) return null;
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0) return null;
    const ratio = Math.max(0, Math.min(0.9999, (clientX - rect.left) / rect.width));
    const idx = Math.min(items.length - 1, Math.floor(ratio * items.length));
    return { idx, el: items[idx] };
  };

  const handlePoint = (clientX: number) => {
    const hit = resolveIndex(clientX);
    if (!hit || hit.idx === lastIdx) return;
    lastIdx = hit.idx;
    onFocus(hit.idx, hit.el);
  };

  const finish = () => {
    if (lastIdx !== -1) {
      lastIdx = -1;
      onEnd?.();
    }
  };

  container.addEventListener(
    'touchstart',
    e => {
      const te = e as TouchEvent;
      if (te.touches.length === 1) handlePoint(te.touches[0].clientX);
    },
    { passive: true },
  );
  container.addEventListener(
    'touchmove',
    e => {
      const te = e as TouchEvent;
      if (te.touches.length === 1) handlePoint(te.touches[0].clientX);
    },
    { passive: true },
  );
  container.addEventListener('touchend', finish, { passive: true });
  container.addEventListener('touchcancel', finish, { passive: true });
  container.addEventListener('mousemove', e => {
    handlePoint((e as MouseEvent).clientX);
  });
  container.addEventListener('mouseleave', finish);
}

export function initTooltips(): void {
  document.addEventListener('mousemove', e => {
    if (isTouchOnly()) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-rich-tip]')) return;
    const el = target?.closest<HTMLElement>('[data-tip]');
    if (!el) {
      hideTip();
      return;
    }
    showTipForEl(el, e.clientX, e.clientY);
  });

  document.addEventListener('click', e => {
    if (!isTouchOnly()) return;
    const target = e.target as HTMLElement | null;
    const tipEl = target?.closest<HTMLElement>('.anatomy .s[data-tip], .ctx-row[data-tip]');
    if (tipEl) {
      e.stopImmediatePropagation();
      showTipForEl(tipEl);
    }
  });

  document.addEventListener('focusin', e => {
    const el = (e.target as HTMLElement | null)?.closest<HTMLElement>('.info-tip[data-tip]');
    if (el && !isTouchOnly()) showTipForEl(el);
  });

  document.addEventListener('focusout', e => {
    if ((e.target as HTMLElement | null)?.closest('.info-tip')) {
      hideTip();
    }
  });

  document.addEventListener('mouseleave', () => {
    hideTip();
  });

  document.getElementById('touchTipClose')?.addEventListener('click', hideTip);
}
