/** Phone chrome: FAB and filter sheet. Landscape phones stay in this band. */
export function isPhoneLayout(): boolean {
  return window.innerWidth <= 767 || (window.innerHeight <= 430 && window.innerWidth <= 932);
}

/** Compact chrome through tablet: window scrolling, touch tooltips, and sheet modals. */
export function isCompactLayout(): boolean {
  return window.innerWidth <= 1100;
}
