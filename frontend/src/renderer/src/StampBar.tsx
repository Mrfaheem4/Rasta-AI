import { stampLine } from "../../shared/Stamp";

/** Group stamp, shown on every screen (course rule). Uses the backend's line once it has loaded. */
export function StampBar({ stamp }: { stamp?: string | undefined }) {
  return (
    <footer className="stamp" aria-label="Group stamp">
      <span>{stamp || stampLine}</span>
    </footer>
  );
}
