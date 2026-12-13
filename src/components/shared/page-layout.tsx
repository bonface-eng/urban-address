import * as React from "react";
import { cn } from "@/lib/utils";

type PageHeaderProps = {
  title: string;
  description?: string;
  breadcrumb?: string[];
  actions?: React.ReactNode;
  className?: string;
};

export function PageHeader({ title, description, breadcrumb = [], actions, className }: PageHeaderProps) {
  return (
    <div data-reveal className={cn("ua-page-header mb-5 flex min-w-0 flex-col gap-3 rounded-[1.25rem] border border-zinc-200 bg-white px-4 py-4 shadow-[0_1px_2px_rgb(16_24_40/4%)] sm:flex-row sm:items-center sm:justify-between sm:px-5", className)}>
      <div className="min-w-0">
        <div className="ua-mono-label mb-1.5 flex flex-wrap items-center gap-2 text-zinc-500">
          {breadcrumb.map((item, index) => (
            <React.Fragment key={item}>
              {index > 0 && <span aria-hidden="true">/</span>}
              <span>{item}</span>
            </React.Fragment>
          ))}
        </div>
        <h1 title={title} className="font-headline truncate text-[clamp(1.25rem,2.5vw,1.5rem)] font-bold leading-tight tracking-tight text-zinc-900">{title}</h1>
        {description && <p className="mt-1 text-sm leading-relaxed text-zinc-500">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

type ContentPanelProps = React.HTMLAttributes<HTMLDivElement> & { title?: string; toolbar?: React.ReactNode };
export function ContentPanel({ title, toolbar, className, children, ...props }: ContentPanelProps) {
  return (
    <section className={cn("min-w-0 overflow-hidden rounded-[1.25rem] border border-zinc-200 bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04),0_12px_32px_-16px_rgba(16,24,40,0.10)]", className)} {...props}>
      {(title || toolbar) && (
        <div className="flex flex-col gap-3 border-b border-zinc-100 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          {title && <h2 className="text-sm font-semibold text-zinc-900">{title}</h2>}
          {toolbar && <div className="flex flex-wrap items-center gap-2">{toolbar}</div>}
        </div>
      )}
      {children}
    </section>
  );
}
