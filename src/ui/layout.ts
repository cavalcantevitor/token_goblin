/** Phone chrome: FAB and filter sheet. Landscape phones stay in this band. */
export function isPhoneLayout(): boolean {
  return window.innerWidth <= 767 || (window.innerHeight <= 430 && window.innerWidth <= 932);
}

/** Compact chrome through tablet: window scrolling, touch tooltips, and sheet modals. */
export function isCompactLayout(): boolean {
  return window.innerWidth <= 1100;
}

const boundTableShells = new WeakSet<HTMLElement>();

/** Toggle right-edge fade cue on horizontally overflowing tables. */
export function syncTableScrollFades(): void {
  document.querySelectorAll<HTMLElement>('.table-scroll-shell').forEach(shell => {
    const wrap = shell.querySelector<HTMLElement>('.ds-table-wrap');
    if (!wrap) return;
    const update = () => {
      const hasMore = wrap.scrollWidth - wrap.clientWidth - wrap.scrollLeft > 8;
      shell.classList.toggle('has-scroll-right', hasMore);
    };
    if (!boundTableShells.has(shell)) {
      boundTableShells.add(shell);
      wrap.addEventListener('scroll', update, { passive: true });
    }
    update();
  });
}
