// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// T5: the panel's terminals, shown again in the companion (FR-12). The panel owns the tabs and
// tells the companion about them over the sprout's own topics; output reaches both from the host.

export const HELLO = "srctool.tend.companion.hello";
export const STATE = "srctool.tend.terminals.state";

/** What each terminal hands over of its past output; 16 of them stay under an event's 1 MB. */
export const LOG_LIMIT = 40_000;

export const keepEnd = (log: string, more: string) => (log + more).slice(-LOG_LIMIT);

export interface SharedTerminal {
  id: number;
  name: string;
  /** Absent for a read-only mirror, which has no process. */
  terminalId?: string;
  cols: number;
  rows: number;
  log: string;
}

export interface SharedState {
  active?: number;
  terminals: SharedTerminal[];
}

/** What the companion shows: the panel's tabs, and which of them is on its screen. */
export class Followed {
  terminals: SharedTerminal[] = [];
  shown: number | undefined;

  /** True when the screen has to be drawn again from the shown terminal's log. */
  apply(state: SharedState): boolean {
    const before = this.current();
    const kept = new Map(this.terminals.map((each) => [each.id, each]));
    // A process's output is followed live here, so the panel's older copy is not taken back.
    this.terminals = state.terminals.map((next) => {
      const old = kept.get(next.id);
      return old?.terminalId ? { ...next, log: old.log } : next;
    });
    if (!this.current()) this.shown = state.active ?? this.terminals[0]?.id;
    const now = this.current();
    return now?.id !== before?.id || (!now?.terminalId && now?.log !== before?.log);
  }

  show(id: number): void {
    if (this.terminals.some((each) => each.id === id)) this.shown = id;
  }

  current(): SharedTerminal | undefined {
    return this.terminals.find((each) => each.id === this.shown);
  }

  /** True when the chunk belongs on the screen. */
  data(terminalId: string, chunk: string): boolean {
    const terminal = this.terminals.find((each) => each.terminalId === terminalId);
    if (!terminal) return false;
    terminal.log = keepEnd(terminal.log, chunk);
    return terminal.id === this.shown;
  }
}
