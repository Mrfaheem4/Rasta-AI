import type { ReactNode } from "react";
import type { BackendInfo } from "../../shared/Bridge";
import { CalendarIcon, ChatIcon, LogoIcon, RiskIcon, RouteIcon, TruckIcon } from "./Icons";

export type Screen = "routes" | "schedule" | "risk" | "fleet" | "dispatcher";

export const screens: { id: Screen; title: string; icon: ReactNode }[] = [
  { id: "routes", title: "Map & routes", icon: <RouteIcon /> },
  { id: "schedule", title: "Schedule", icon: <CalendarIcon /> },
  { id: "risk", title: "Risk", icon: <RiskIcon /> },
  { id: "fleet", title: "Fleet day", icon: <TruckIcon /> },
  { id: "dispatcher", title: "Dispatcher", icon: <ChatIcon /> },
];

import type { ThemeMode } from "./MapView";

const themeLabel: Record<ThemeMode, string> = { glade: "Glade", dark: "Obsidian", light: "Stone" };

interface SidebarProps {
  screen: Screen;
  onScreen: (screen: Screen) => void;
  /** Short status per screen: [highlighted text, rest]. */
  meta: Record<Screen, [string, string]>;
  backend: BackendInfo | null;
  online: boolean;
  instanceLabel: string | null;
  theme: ThemeMode;
  onCycleTheme: () => void;
}

export function Sidebar({ screen, onScreen, meta, backend, online, instanceLabel, theme, onCycleTheme }: SidebarProps) {
  const address = backend?.baseUrl.replace(/^https?:\/\//, "") ?? "127.0.0.1:8000";
  return (
    <aside className="sidebar">
      <div className="brandRow">
        <div className="brandIdentity">
          <span className="brandMark"><LogoIcon size={18} /></span>
          <div className="brandText">
            <strong>Rasta AI</strong>
            <span>Control tower</span>
          </div>
        </div>
        <button type="button" className="themeToggle" onClick={onCycleTheme} title="Cycle theme (Glade / Obsidian / Stone)"
          aria-label={"Current theme " + themeLabel[theme] + ". Click to switch theme."}>
          {themeLabel[theme]}
        </button>
      </div>

      <p className="sectionLabel">Operations</p>
      <nav aria-label="Screens">
        <ul className="navList">
          {screens.map((item) => {
            const [highlight, rest] = meta[item.id];
            return (
              <li key={item.id}>
                <button type="button" className="navItem" aria-current={screen === item.id ? "page" : undefined} onClick={() => onScreen(item.id)}>
                  <span className="navIcon">{item.icon}</span>
                  <span>
                    <span className="navTitle">{item.title}</span>
                    <span className="navMeta"><span className="live">{highlight}</span><span className="dot" />{rest}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="sidebarFooter">
        <div className="statusCard">
          <span className="statusLine"><span className="statusDot" data-state={online ? "up" : "down"} />{online ? "Backend connected" : "Backend unreachable"}</span>
          <span className="statusDetail">{backend?.origin === "reused" ? "Reused running server" : "Started by the app"} · <span className="mono">{address}</span></span>
        </div>
        {instanceLabel && <div className="statusCard">
          <span className="statusLine">Instance <span className="mono">{instanceLabel}</span></span>
          <span className="statusDetail">Generated from the four CMS IDs</span>
        </div>}
      </div>
    </aside>
  );
}
