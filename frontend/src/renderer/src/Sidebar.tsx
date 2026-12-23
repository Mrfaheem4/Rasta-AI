import type { BackendInfo } from "../../shared/Bridge";
import { LogoMark } from "./Icons";
import type { ThemeMode } from "./MapView";

export type Screen = "routes" | "schedule" | "risk" | "fleet" | "dispatcher" | "parameters";

export const screens: { id: Screen; title: string }[] = [
  { id: "routes", title: "Routes" },
  { id: "schedule", title: "Schedule" },
  { id: "risk", title: "Risk" },
  { id: "fleet", title: "Fleet" },
  { id: "dispatcher", title: "Dispatcher" },
  { id: "parameters", title: "Parameters" },
];

const themeLabel: Record<ThemeMode, string> = { glade: "Glade", dark: "Obsidian", light: "Stone" };

interface TopBarProps {
  screen: Screen;
  onScreen: (screen: Screen) => void;
  backend: BackendInfo | null;
  online: boolean;
  instanceLabel: string | null;
  /** Parameters differ from the official instance. */
  edited: boolean;
  theme: ThemeMode;
  onCycleTheme: () => void;
  present: boolean;
  onPresent: () => void;
}

export function Sidebar({ screen, onScreen, backend, online, instanceLabel, edited, theme, onCycleTheme, present, onPresent }: TopBarProps) {
  const address = backend?.baseUrl.replace(/^https?:\/\//, "") ?? "127.0.0.1:8000";
  return (
    <header className="topbar">
      <div className="brandIdentity">
        <LogoMark />
        <strong className="brandName">Rasta AI</strong>
        {instanceLabel && <>
          <span className="brandSep" aria-hidden>/</span>
          <span className="mono brandInstance" title="Instance ID">{instanceLabel}</span>
          {edited && <span className="editedTag" title="Parameters differ from the official instance">edited</span>}
        </>}
      </div>

      <nav className="topNav" aria-label="Screens">
        {screens.map((item) => (
          <button
            key={item.id}
            type="button"
            className="topNavItem"
            aria-current={screen === item.id ? "page" : undefined}
            onClick={() => onScreen(item.id)}
          >
            {item.title}
          </button>
        ))}
      </nav>

      <div className="topRight">
        <span className="apiIndicator" title={(backend?.origin === "reused" ? "Reused server at " : "Backend at ") + address}>
          <span className="statusDot" data-state={online ? "up" : "down"} />
          <span>{online ? "online" : "offline"}</span>
        </span>
        <button type="button" className="themeToggle" aria-pressed={present} onClick={onPresent}
          title="Larger, brighter text for a projector">
          Present
        </button>
        <button
          type="button"
          className="themeToggle"
          onClick={onCycleTheme}
          title="Switch theme (Glade / Obsidian / Stone)"
          aria-label={"Current theme " + themeLabel[theme] + ". Click to switch theme."}
        >
          {themeLabel[theme]}
        </button>
      </div>
    </header>
  );
}
