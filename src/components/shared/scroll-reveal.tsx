'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';

/**
 * Scroll-reveal + progress bar + header-shadow utility.
 *
 * - Observes `[data-reveal]` / `[data-reveal-group]` elements and adds
 *   `.is-revealed` once (~15% visible). CSS animates transform/opacity only.
 * - Content is hidden only under `html.js` (set inline in layout.tsx), so a
 *   JS failure still shows everything; `prefers-reduced-motion` reveals
 *   immediately with no observer.
 * - Re-runs on route change (Next client navigation remounts page content);
 *   observers/listeners are cleaned up on unmount/route change.
 * - The progress bar listens to whichever scroller is active (window for
 *   public pages, `#app-main-content` for the staff shell) and only writes
 *   `transform` via rAF. Theme changes do not touch this component.
 */
export function ScrollReveal() {
  const pathname = usePathname();
  const barRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const revealTargets = Array.from(
      document.querySelectorAll<HTMLElement>('[data-reveal]:not(.is-revealed), [data-reveal-group]:not(.is-revealed)'),
    );

    let observer: IntersectionObserver | null = null;
    let fallbackTimer: number | undefined;

    if (reduceMotion) {
      revealTargets.forEach((el) => el.classList.add('is-revealed'));
    } else if (revealTargets.length > 0 && 'IntersectionObserver' in window) {
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              entry.target.classList.add('is-revealed');
              observer?.unobserve(entry.target);
            }
          }
        },
        { threshold: 0.15, rootMargin: '0px 0px -8% 0px' },
      );
      revealTargets.forEach((el) => observer?.observe(el));

      // Tall elements may never reach 15% visibility; reveal anything already
      // in (or above) the viewport shortly after mount as a safety net.
      fallbackTimer = window.setTimeout(() => {
        const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
        revealTargets.forEach((el) => {
          if (el.classList.contains('is-revealed')) return;
          const rect = el.getBoundingClientRect();
          if (rect.top < viewportHeight * 0.9) {
            el.classList.add('is-revealed');
            observer?.unobserve(el);
          }
        });
      }, 1200);
    }

    // --- Scroll progress + header shadow (transform/class only, rAF-throttled)
    let raf = 0;
    const computeProgress = () => {
      const main = document.getElementById('app-main-content');
      let progress = 0;
      let scrolled = false;

      if (main && main.scrollHeight > main.clientHeight + 4) {
        progress = main.scrollTop / (main.scrollHeight - main.clientHeight);
        scrolled = main.scrollTop > 8;
      } else {
        const doc = document.documentElement;
        const max = doc.scrollHeight - doc.clientHeight;
        progress = max > 0 ? window.scrollY / max : 0;
        scrolled = window.scrollY > 8;
      }

      const clamped = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0));
      if (barRef.current) {
        barRef.current.style.transform = `scaleX(${clamped})`;
      }
      document.documentElement.classList.toggle('ua-scrolled', scrolled);
    };
    const onScroll = () => {
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        computeProgress();
      });
    };

    const mainEl = document.getElementById('app-main-content');
    window.addEventListener('scroll', onScroll, { passive: true });
    mainEl?.addEventListener('scroll', onScroll, { passive: true });
    computeProgress();

    return () => {
      observer?.disconnect();
      if (fallbackTimer) window.clearTimeout(fallbackTimer);
      if (raf) window.cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll);
      mainEl?.removeEventListener('scroll', onScroll);
    };
  }, [pathname]);

  return <div ref={barRef} className="ua-scroll-progress" aria-hidden="true" />;
}
