import type { ReactNode } from "react";
import { AlertIcon, CheckIcon, InfoIcon } from "./Icons";

export const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
export const percent = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 1 });

export function CardHead({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <header className="cardHead">
      <span className="cardIcon">{icon}</span>
      <div>
        <h2>{title}</h2>
        {children && <p>{children}</p>}
      </div>
    </header>
  );
}

/** Inline "a • b • c" metadata line; the first item can be highlighted in the accent colour. */
export function MetaLine({ items, live }: { items: ReactNode[]; live?: boolean }) {
  return <>{items.map((item, index) => (
    <span key={index} style={{ display: "contents" }}>
      {index > 0 && <span className="dot" />}
      <span className={index === 0 && live ? "live" : undefined}>{item}</span>
    </span>
  ))}</>;
}

export function Notice({ tone = "info", children, action }: { tone?: "info" | "error" | "warn" | "ok"; children: ReactNode; action?: ReactNode }) {
  const Icon = tone === "ok" ? CheckIcon : tone === "info" ? InfoIcon : AlertIcon;
  return (
    <div className={"notice " + tone} role={tone === "error" ? "alert" : "status"}>
      <Icon size={16} />
      <span>{children}</span>
      {action}
    </div>
  );
}

export function RetryNotice({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <Notice tone="error" action={<button type="button" className="pill" onClick={onRetry}>Retry</button>}>{message}</Notice>;
}

export function Loading({ label, lines = 3 }: { label: string; lines?: number }) {
  return (
    <div className="loading" role="status" aria-label={label}>
      {Array.from({ length: lines }, (_, index) => <div key={index} className="skeleton" style={{ width: 100 - index * 18 + "%" }} />)}
    </div>
  );
}

export function Stat({ label, icon, children }: { label: string; icon?: ReactNode; children: ReactNode }) {
  return <div><dt>{icon}{label}</dt><dd>{children}</dd></div>;
}
