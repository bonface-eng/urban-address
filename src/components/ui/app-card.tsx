import * as React from "react";
import Link from "next/link";
import { ArrowRight, Package } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Design-system card (see tokens in globals.css :root):
 * white container, 1px --card-border, 12px radius, 12px padding.
 * Anatomy: thumbnail area → title → meta line → footer row (label + pill)
 * → full-width primary action. All colors come from tokens; states
 * (hover/pressed/selected/disabled/loading) are built in.
 */

export interface AppCardProps {
  /** Thumbnail/illustration content (icon or image), centered in the thumb area. */
  thumbnail?: React.ReactNode;
  title: React.ReactNode;
  /** Muted meta line, e.g. "8 lessons · 42 min" (middle-dot separated). */
  meta?: React.ReactNode;
  /** Left footer label (name / secondary text). */
  footerLabel?: React.ReactNode;
  /** Right footer status pill text. */
  statusLabel?: React.ReactNode;
  /** Full-width primary action label; renders an arrow on the right. */
  actionLabel?: React.ReactNode;
  /** When set, the action is a link; otherwise a button using onAction. */
  actionHref?: string;
  onAction?: () => void;
  disabled?: boolean;
  loading?: boolean;
  selected?: boolean;
  className?: string;
  children?: React.ReactNode;
}

const containerClasses =
  "group flex min-w-0 flex-col gap-3 rounded-xl border border-[var(--card-border)] bg-white p-3 text-left shadow-none transition-[transform,border-color,box-shadow] duration-200 ease-out hover:-translate-y-0.5 hover:border-zinc-300 hover:shadow-[0_8px_24px_-12px_rgba(16,24,40,0.18)] active:translate-y-0 focus-within:outline-none focus-within:ring-2 focus-within:ring-[var(--card-action)] focus-within:ring-offset-2 motion-reduce:transition-none motion-reduce:hover:translate-y-0";

export function AppCard({
  thumbnail,
  title,
  meta,
  footerLabel,
  statusLabel,
  actionLabel,
  actionHref,
  onAction,
  disabled = false,
  loading = false,
  selected = false,
  className,
  children,
}: AppCardProps) {
  if (loading) {
    return (
      <article
        aria-busy="true"
        className={cn(containerClasses, "hover:translate-y-0 hover:shadow-none", className)}
      >
        <div className="h-[100px] rounded-[10px] bg-[var(--card-thumb)] animate-pulse motion-reduce:animate-none" />
        <div className="h-5 w-3/4 rounded bg-zinc-100 animate-pulse motion-reduce:animate-none" />
        <div className="h-4 w-1/2 rounded bg-zinc-100 animate-pulse motion-reduce:animate-none" />
        <div className="mt-auto h-11 rounded-lg bg-zinc-100 animate-pulse motion-reduce:animate-none" />
        <span className="sr-only">Loading</span>
      </article>
    );
  }

  const actionClasses =
    "mt-auto flex h-11 w-full items-center justify-between rounded-lg bg-[var(--card-action)] px-4 text-sm font-semibold text-white transition hover:bg-[var(--card-action)]/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--card-action)] focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50";

  return (
    <article
      aria-disabled={disabled || undefined}
      className={cn(
        containerClasses,
        selected && "border-[var(--card-action)] ring-2 ring-[var(--card-action)] ring-offset-2",
        disabled && "pointer-events-none opacity-50",
        className,
      )}
    >
      <div
        aria-hidden={thumbnail ? undefined : true}
        className="relative flex h-[100px] items-center justify-center overflow-hidden rounded-[10px] bg-[var(--card-thumb)] text-[var(--card-action)]"
      >
        {thumbnail ?? <Package className="h-10 w-10" strokeWidth={1.5} />}
      </div>

      <h3 className="text-[20px] font-semibold leading-snug tracking-tight text-[var(--ua-ink)]">
        {title}
      </h3>

      {meta != null && (
        <p className="-mt-2 truncate text-sm text-[var(--ua-muted-text)]">{meta}</p>
      )}

      {(footerLabel != null || statusLabel != null) && (
        <div className="flex items-center justify-between gap-3">
          <span className="min-w-0 truncate text-sm text-zinc-800">{footerLabel}</span>
          {statusLabel != null && (
            <span className="shrink-0 rounded-full bg-[var(--card-pill-bg)] px-2.5 py-1 text-[13px] font-semibold leading-none text-[var(--card-pill-text)]">
              {statusLabel}
            </span>
          )}
        </div>
      )}

      {children}

      {actionLabel != null &&
        (actionHref ? (
          <Link href={actionHref} aria-disabled={disabled || undefined} tabIndex={disabled ? -1 : undefined} className={actionClasses}>
            <span>{actionLabel}</span>
            <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </Link>
        ) : (
          <button type="button" onClick={onAction} disabled={disabled} className={actionClasses}>
            <span>{actionLabel}</span>
            <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </button>
        ))}
    </article>
  );
}

export interface CardGroupProps {
  title?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

/** White rounded panel on the light page surface holding an equal 3-col grid. */
export function CardGroup({ title, className, children }: CardGroupProps) {
  return (
    <section className={cn("rounded-2xl bg-white p-4 shadow-none", className)}>
      {title != null && (
        <h2 className="mb-4 text-[20px] font-semibold tracking-tight text-[var(--ua-ink)]">{title}</h2>
      )}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
    </section>
  );
}

export interface InfoTileProps {
  icon: React.ReactNode;
  title: React.ReactNode;
  subtext?: React.ReactNode;
  className?: string;
}

/** Stat/feature tile: blue rounded-square icon left, title + muted subtext. */
export function InfoTile({ icon, title, subtext, className }: InfoTileProps) {
  return (
    <div
      className={cn(
        "flex min-w-0 items-center gap-3 rounded-xl border border-[var(--card-border)] bg-white p-4 transition-[transform,border-color] duration-200 ease-out hover:-translate-y-0.5 hover:border-zinc-300 motion-reduce:transition-none motion-reduce:hover:translate-y-0",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--card-action)] text-white [&_svg]:h-5 [&_svg]:w-5"
      >
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-base font-bold tracking-tight text-[var(--ua-ink)]">{title}</span>
        {subtext != null && (
          <span className="block truncate text-sm text-[var(--ua-muted-text)]">{subtext}</span>
        )}
      </span>
    </div>
  );
}
