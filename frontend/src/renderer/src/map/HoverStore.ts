import { useSyncExternalStore } from "react";
import type { Cell } from "./Types";

export interface HoverState {
  cell: Cell;
  /** Which board in compare mode (0 = left / only). */
  board: number;
  /** Pointer position relative to the map container, for the tooltip. */
  x: number;
  y: number;
}

/**
 * Hover lives outside React state so moving the pointer re-renders only the tooltip and the
 * highlight, not the whole scene graph.
 */
export function createHoverStore() {
  let state: HoverState | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set(next: HoverState | null) {
      const same = next && state && next.board === state.board && next.cell[0] === state.cell[0] && next.cell[1] === state.cell[1]
        && Math.abs(next.x - state.x) < 1 && Math.abs(next.y - state.y) < 1;
      if (same || (!next && !state)) return;
      state = next;
      listeners.forEach((listener) => listener());
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export type HoverStore = ReturnType<typeof createHoverStore>;

export function useHover(store: HoverStore): HoverState | null {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}
