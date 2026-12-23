import { type ReactNode, useEffect, useState } from "react";

export const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
export const percent = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 1 });

export function CardHead({ title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <header className="cardHead">
      <h2>{title}</h2>
      {children && <p>{children}</p>}
    </header>
  );
}

/** One plain sentence on the AI idea a screen shows. */
export function Concept({ children }: { children: ReactNode }) {
  return <p className="concept">{children}</p>;
}

/** Progress bar with a running clock, for requests that take many seconds. */
export function TimedLoading({ label }: { label: string }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const id = setInterval(() => setSeconds((Date.now() - start) / 1000), 200);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="simLoader" role="status" aria-label={label}>
      <div className="simLoaderHead"><span>{label}</span><strong className="mono" aria-hidden>{seconds.toFixed(1)}s</strong></div>
      <div className="simBar" />
    </div>
  );
}

/** Inline "a · b · c" metadata line. */
export function MetaLine({ items, live }: { items: ReactNode[]; live?: boolean }) {
  return <>{items.map((item, index) => (
    <span key={index} style={{ display: "contents" }}>
      {index > 0 && <span className="metaSep" aria-hidden>·</span>}
      <span className={index === 0 && live ? "live" : undefined}>{item}</span>
    </span>
  ))}</>;
}

export function Notice({ tone = "info", children, action }: { tone?: "info" | "error" | "warn" | "ok"; children: ReactNode; action?: ReactNode }) {
  return (
    <div className={"notice " + tone} role={tone === "error" ? "alert" : "status"}>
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

export function Stat({ label, children }: { label: string; icon?: ReactNode; children: ReactNode }) {
  return <div><dt>{label}</dt><dd>{children}</dd></div>;
}
