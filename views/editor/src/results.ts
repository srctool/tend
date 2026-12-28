// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// T12, T13 and T14: places to go to, under the editor, as a list or a tree. Arrows move, Enter
// goes, right and left open and close a level, Escape closes.

import { en } from "@srctool/tend-shared";

export interface Row {
  label: string;
  detail: string;
  go(): void;
  depth?: number;
  /** The level under this row, asked for when it is first opened. */
  open?: () => Promise<Row[]>;
}

export interface Shown {
  /** A box to type in that keeps the rows whose label holds what was typed. */
  filter?: boolean;
  /** The row to start on. */
  current?: number;
}

export class Results {
  readonly #root: HTMLElement;

  constructor(parent: HTMLElement) {
    this.#root = parent.appendChild(document.createElement("div"));
    this.#root.className = "results";
    this.#root.hidden = true;
  }

  #buttons: HTMLButtonElement[] = [];

  close(): void {
    this.#root.hidden = true;
    this.#buttons = [];
    this.#root.replaceChildren();
  }

  /** Marks the row the cursor is now in, without taking the focus. */
  mark(index: number): void {
    for (const [i, button] of this.#buttons.entries()) {
      if (i === index) button.setAttribute("aria-current", "true");
      else button.removeAttribute("aria-current");
    }
  }

  #row({ label, detail, go, depth = 0, open }: Row): HTMLLIElement {
    const item = document.createElement("li");
    const button = item.appendChild(document.createElement("button"));
    button.type = "button";
    button.style.paddingLeft = `${8 + depth * 16}px`;
    button.appendChild(document.createElement("span")).textContent = label;
    button.appendChild(document.createElement("code")).textContent = detail;
    button.addEventListener("click", go);
    if (!open) return item;
    button.setAttribute("aria-expanded", "false");
    let under: HTMLLIElement[] = [];
    const toggle = async (wanted: boolean) => {
      if (wanted === (button.getAttribute("aria-expanded") === "true")) return;
      button.setAttribute("aria-expanded", String(wanted));
      if (!wanted) {
        for (const child of under) {
          // A level that was open below goes with it.
          child.firstChild?.dispatchEvent(new Event("collapse"));
          child.remove();
        }
        under = [];
      } else {
        const rows = await open();
        if (button.getAttribute("aria-expanded") !== "true") return;
        under = rows.map((row) => this.#row({ ...row, depth: depth + 1 }));
        item.after(...under);
      }
      this.#buttons = [...this.#root.querySelectorAll<HTMLButtonElement>("li button")];
    };
    button.addEventListener("collapse", () => void toggle(false));
    button.addEventListener("keydown", (event) => {
      if (event.key === "ArrowRight") void toggle(true);
      if (event.key === "ArrowLeft") void toggle(false);
    });
    return item;
  }

  show(title: string, rows: Row[], { filter = false, current = 0 }: Shown = {}): void {
    this.#root.replaceChildren();
    this.#root.hidden = false;
    const head = this.#root.appendChild(document.createElement("div"));
    head.className = "results-head";
    head.appendChild(document.createElement("span")).textContent = title;
    const box = filter ? head.appendChild(document.createElement("input")) : undefined;
    const shut = head.appendChild(document.createElement("button"));
    shut.type = "button";
    shut.textContent = "×";
    shut.setAttribute("aria-label", en.navigation.close);
    shut.addEventListener("click", () => this.close());
    const list = this.#root.appendChild(document.createElement("ul"));
    list.append(...rows.map((row) => this.#row(row)));
    this.#buttons = [...list.querySelectorAll<HTMLButtonElement>("button")];
    const shown = () => this.#buttons.filter((button) => !button.parentElement?.hidden);
    if (box) {
      box.setAttribute("aria-label", en.navigation.filter);
      box.placeholder = en.navigation.filter;
      box.addEventListener("input", () => {
        const wanted = box.value.toLowerCase();
        for (const [i, button] of this.#buttons.entries()) {
          const row = button.parentElement as HTMLElement;
          row.hidden = !rows[i]?.label.toLowerCase().includes(wanted);
        }
      });
    }
    this.#root.onkeydown = (event) => {
      if (event.key === "Escape") return this.close();
      if (event.key === "Enter" && event.target === box) {
        event.preventDefault();
        shown()[0]?.click();
        return;
      }
      const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (step === undefined) return;
      event.preventDefault();
      const buttons = shown();
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const next = at < 0 ? (step > 0 ? 0 : buttons.length - 1) : at + step;
      buttons[(next + buttons.length) % buttons.length]?.focus();
    };
    this.mark(current);
    (box ?? this.#buttons[current] ?? shut).focus();
  }
}
