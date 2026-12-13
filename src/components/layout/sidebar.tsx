'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useProfile } from '@/hooks/use-profile';
import { useDoc, useDb, useUser } from '@/lib/data';
import { doc } from '@/lib/db';
import { getVisibleNavGroups } from './navigation-config';

interface SidebarProps {
  isCollapsed: boolean;
  onToggle: () => void;
}

export function Sidebar({ isCollapsed, onToggle }: SidebarProps) {
  const pathname = usePathname();
  const { user } = useUser();
  const { role, isSuperAdmin, profile } = useProfile();
  const firestore = useDb();

  const permissionsRef = useMemo(() => {
    if (!firestore || !user) return null;
    return doc(firestore, 'system', 'permissions');
  }, [firestore, user]);
  const { data: permMap } = useDoc<Record<string, string[]>>(permissionsRef);

  const visibleGroups = useMemo(
    () => getVisibleNavGroups({
      role,
      isSuperAdmin,
      assignedUnits: profile?.assignedUnits || [],
      permMap,
    }),
    [role, isSuperAdmin, profile?.assignedUnits, permMap]
  );

  // Supabase-style rail: collapsed 64px icon rail reserves layout space;
  // hover/focus expands an overlay panel (no main-content reflow). The
  // toggle button pins it open (persisted by the shell) for touch users.
  const pinnedOpen = !isCollapsed;
  const [hoverExpanded, setHoverExpanded] = useState(false);
  const [focusExpanded, setFocusExpanded] = useState(false);
  const [escapeSuppressed, setEscapeSuppressed] = useState(false);
  const [canHover, setCanHover] = useState(false);
  const closeTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    const query = window.matchMedia('(hover: hover) and (pointer: fine)');
    const update = () => setCanHover(query.matches);
    update();
    query.addEventListener('change', update);
    return () => {
      query.removeEventListener('change', update);
      if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

  const expanded = pinnedOpen || (!escapeSuppressed && (hoverExpanded || focusExpanded));

  const handleMouseEnter = () => {
    if (!canHover) return;
    if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
    setEscapeSuppressed(false);
    setHoverExpanded(true);
  };

  const handleMouseLeave = () => {
    if (!canHover) return;
    if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
    // Short close delay so grazing the edge does not flicker.
    closeTimerRef.current = window.setTimeout(() => {
      setHoverExpanded(false);
      setEscapeSuppressed(false);
    }, 120);
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape' && !pinnedOpen) {
      setEscapeSuppressed(true);
      setHoverExpanded(false);
      setFocusExpanded(false);
    }
  };

  return (
    <>
      {/* Reserved rail width — the ONLY layout space the sidebar takes.
          Expansion overlays content and never reflows the main area. */}
      <div aria-hidden="true" className="hidden w-16 shrink-0 md:block" />
      <aside
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onFocusCapture={() => setFocusExpanded(true)}
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setFocusExpanded(false);
          }
        }}
        onKeyDown={handleKeyDown}
        className={cn(
          'absolute inset-y-0 left-0 z-40 hidden min-h-0 flex-col overflow-hidden border-r border-zinc-200 bg-white transition-[width] duration-200 ease-out motion-reduce:transition-none md:flex',
          expanded
            ? 'w-[248px] shadow-[0_0_44px_rgba(16,24,40,0.14)]'
            : 'w-16 shadow-none',
        )}
      >
        <div className={cn(
          'flex h-16 shrink-0 items-center border-b border-zinc-100 px-3',
          expanded ? 'justify-between' : 'justify-center',
        )}>
          {expanded && (
            <span className="ua-mono-label px-2 whitespace-nowrap text-zinc-400">Workspace</span>
          )}
          <button
            type="button"
            onClick={onToggle}
            aria-label={pinnedOpen ? 'Collapse navigation' : 'Expand navigation'}
            aria-expanded={expanded}
            title={pinnedOpen ? 'Collapse navigation' : 'Expand navigation'}
            className="ua-icon-btn shrink-0 text-zinc-500 hover:text-primary"
          >
            {pinnedOpen ? <ChevronLeft className="h-5 w-5" /> : <ChevronRight className="h-5 w-5" />}
          </button>
        </div>

        <nav aria-label="Desktop navigation" className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-3 py-4">
          {visibleGroups.map(group => (
            <section key={group.title} aria-label={group.title} className="space-y-1.5">
              <h2
                className={cn(
                  'ua-mono-label mb-2 px-3 whitespace-nowrap text-zinc-400 transition-opacity duration-150 motion-reduce:transition-none',
                  expanded ? 'opacity-100' : 'sr-only',
                )}
              >
                {group.title}
              </h2>
              {group.items.map(item => {
                const active = pathname === item.href;
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? 'page' : undefined}
                    title={!expanded ? item.label : undefined}
                    className={cn(
                      'relative flex min-h-11 w-full items-center rounded-[14px] py-2.5 text-[13px] font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                      expanded ? 'gap-3 px-3' : 'justify-center px-2',
                      active ? 'bg-primary/10 text-primary' : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'
                    )}
                  >
                    <Icon className={cn('h-4 w-4 shrink-0', active ? 'text-primary' : 'text-zinc-400')} />
                    <span
                      className={cn(
                        'min-w-0 truncate transition-opacity duration-150 motion-reduce:transition-none',
                        expanded ? 'opacity-100' : 'opacity-0',
                      )}
                    >
                      {item.label}
                    </span>
                  </Link>
                );
              })}
            </section>
          ))}
        </nav>

        <div className="shrink-0 overflow-hidden border-t border-zinc-100 px-3 py-4 text-center">
          <p
            aria-hidden={!expanded}
            className={cn(
              'ua-mono-label whitespace-nowrap text-zinc-300 transition-opacity duration-150 motion-reduce:transition-none',
              expanded ? 'opacity-100' : 'opacity-0',
            )}
          >
            Urban Address
          </p>
        </div>
      </aside>
    </>
  );
}
