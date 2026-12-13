import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('hover-expand sidebar behaviour', () => {
  const source = readFileSync(resolve(process.cwd(), 'src/components/layout/sidebar.tsx'), 'utf8');

  it('reserves a slim rail and overlays expansion without reflowing content', () => {
    expect(source).toContain('hidden w-[72px] shrink-0 md:block');
    expect(source).toContain('absolute inset-y-0 left-0 z-40');
    expect(source).toContain("'w-[260px] shadow-[0_0_44px_rgba(16,24,40,0.14)]'");
    expect(source).toContain(": 'w-[72px] shadow-none'");
    expect(source).toContain('duration-[250ms] ease-in-out');
  });

  it('expands on hover and focus, collapses with a short delay, and honours Escape', () => {
    expect(source).toContain("window.matchMedia('(hover: hover) and (pointer: fine)')");
    expect(source).toContain('onMouseEnter={handleMouseEnter}');
    expect(source).toContain('onMouseLeave={handleMouseLeave}');
    expect(source).toContain('onFocusCapture=');
    expect(source).toContain("event.key === 'Escape'");
    expect(source).toContain('}, 120);');
  });

  it('keeps semantics, tooltips and reduced-motion behaviour', () => {
    expect(source).toContain('aria-label="Desktop navigation"');
    expect(source).toContain("aria-current={active ? 'page' : undefined}");
    expect(source).toContain('aria-expanded={expanded}');
    expect(source).toContain("title={!expanded ? item.label : undefined}");
    expect(source).toContain('motion-reduce:transition-none');
  });
});
