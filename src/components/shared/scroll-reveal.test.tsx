import { render, screen, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ScrollReveal } from './scroll-reveal';

type WindowWithIO = Window & { IntersectionObserver: typeof IntersectionObserver };

function mockMatchMedia(reducedMotion: boolean) {
  const impl = (query: string): MediaQueryList => ({
    matches: reducedMotion && query.includes('prefers-reduced-motion'),
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(() => true),
  });
  window.matchMedia = impl as typeof window.matchMedia;
}

describe('ScrollReveal', () => {
  const originalMatchMedia = window.matchMedia;
  const originalIO = (window as WindowWithIO).IntersectionObserver;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    window.matchMedia = originalMatchMedia;
    (window as WindowWithIO).IntersectionObserver = originalIO;
  });

  it('renders the progress bar and reveals content immediately with reduced motion', () => {
    mockMatchMedia(true);

    render(
      <>
        <ScrollReveal />
        <div data-reveal>Reduced motion content</div>
      </>,
    );

    expect(screen.getByText('Reduced motion content').classList.contains('is-revealed')).toBe(true);
  });

  it('reveals once when the element intersects and cleans up observers', () => {
    mockMatchMedia(false);

    let intersectCallback: IntersectionObserverCallback | null = null;
    const unobserve = vi.fn();
    const disconnect = vi.fn();
    (window as WindowWithIO).IntersectionObserver = class {
      constructor(callback: IntersectionObserverCallback) {
        intersectCallback = callback;
      }
      observe = vi.fn();
      unobserve = unobserve;
      disconnect = disconnect;
      takeRecords = () => [];
      root = null;
      rootMargin = '';
      thresholds = [];
    } as unknown as typeof IntersectionObserver;

    const { unmount } = render(
      <>
        <ScrollReveal />
        <div data-reveal>Scroll target</div>
      </>,
    );

    const target = screen.getByText('Scroll target');
    expect(target.classList.contains('is-revealed')).toBe(false);

    act(() => {
      intersectCallback?.([{ isIntersecting: true, target } as unknown as IntersectionObserverEntry], {} as IntersectionObserver);
    });

    expect(target.classList.contains('is-revealed')).toBe(true);
    expect(unobserve).toHaveBeenCalledWith(target);

    unmount();
    expect(disconnect).toHaveBeenCalled();
  });
});
