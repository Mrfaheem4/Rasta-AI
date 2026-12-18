import { stampLine } from "../../shared/Stamp";
import { BadgeIcon } from "./Icons";

/** Group stamp, shown on every screen (course rule). Uses the backend's line once it has loaded. */
export function StampBar({ stamp }: { stamp?: string | undefined }) {
  return (
    <footer className="stamp" aria-label="Group stamp">
      <BadgeIcon size={14} />
      <span>{stamp || stampLine}</span>
    </footer>
  );
}
