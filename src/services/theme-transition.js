let themeTransitionTimeout;

export function beginThemeTransition() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const root = document.documentElement;
  const prefersReducedMotion = window.matchMedia?.(
    '(prefers-reduced-motion: reduce)',
  )?.matches === true;

  window.clearTimeout(themeTransitionTimeout);
  if (prefersReducedMotion) {
    root.classList.remove('theme-transitioning');
    return;
  }

  root.classList.add('theme-transitioning');
  themeTransitionTimeout = window.setTimeout(() => {
    root.classList.remove('theme-transitioning');
  }, 240);
}
