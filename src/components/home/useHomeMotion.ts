import { useLayoutEffect, type RefObject } from 'react';

/**
 * Homepage motion: reveal-on-scroll, the header that slides away while reading down, and the
 * back-to-top button's progress ring. Presentation only. State lives in data attributes that
 * React does not manage, so re-renders keep it.
 */
export function useHomeMotion(root: RefObject<HTMLElement>) {
  useLayoutEffect(() => {
    const page = root.current;
    if (!page) return;
    const animate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const reveal = new IntersectionObserver(
      (entries) => {
        for (const { isIntersecting, target } of entries) {
          if (!isIntersecting) continue;
          (target as HTMLElement).dataset.shown = '';
          reveal.unobserve(target);
        }
      },
      { rootMargin: '0px 0px -10% 0px', threshold: 0.05 },
    );
    const observeNew = () =>
      page.querySelectorAll('[data-reveal]:not([data-shown])').forEach((el) => reveal.observe(el));
    // Doctors and products arrive after the first render.
    const added = new MutationObserver(observeNew);
    if (animate) {
      page.dataset.motion = '';
      observeNew();
      added.observe(page, { childList: true, subtree: true });
    }

    let last = window.scrollY;
    let frame = 0;
    const update = () => {
      frame = 0;
      const y = window.scrollY;
      if (animate && Math.abs(y - last) > 6) {
        page.toggleAttribute('data-nav-hidden', y > last && y > 380);
        last = y;
      }
      const toTop = page.querySelector<HTMLElement>('.pp-totop');
      if (toTop) {
        const range = document.documentElement.scrollHeight - window.innerHeight;
        toTop.style.setProperty('--sp', String(range > 0 ? Math.min(1, y / range) : 0));
        toTop.toggleAttribute('data-on', y > window.innerHeight * 0.8);
      }
    };
    const schedule = () => {
      frame ||= requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', schedule, { passive: true });

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      added.disconnect();
      reveal.disconnect();
    };
  }, [root]);
}
