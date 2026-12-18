import type { RastaBridge } from "../../shared/Bridge";

declare global {
  interface Window {
    rasta: RastaBridge;
  }
}
