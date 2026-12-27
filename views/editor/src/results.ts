// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// T12: several places to go to, under the editor. Arrows move, Enter goes, Escape closes.

import { en } from "@srctool/tend-shared";

export interface Row {
  label: string;
  detail: string;
  go(): void;
}

export class Results {
  readonly #root: HTMLElement;

  constructor(parent: HTMLElement) {
    this.#root = parent.appendChild(document.createElement("div"));
    this.#root.className = "results";
    this.#root.hidden = true;
  }

  close(): void {
    this.#root.hidden = true;
    this.#root.replaceChildren();
  }

  show(title: string, rows: Row[]): void {
    this.#root.replaceChildren();
    this.#root.hidden = false;
    const head = this.#root.appendChild(document.createElement("div"));
    head.className = "results-head";
    head.appendChild(document.createElement("span")).textContent = title;
    const shut = head.appendChild(document.createElement("button"));
    shut.type = "button";
    shut.textContent = "×";
    shut.setAttribute("aria-label", en.navigation.close);
    shut.addEventListener("click", () => this.close());
    const list = this.#root.appendChild(document.createElement("ul"));
    const buttons = rows.map(({ label, detail, go }) => {
      const button = list
        .appendChild(document.createElement("li"))
        .appendChild(document.createElement("button"));
      button.type = "button";
      button.appendChild(document.createElement("span")).textContent = label;
      button.appendChild(document.createElement("code")).textContent = detail;
      button.addEventListener("click", go);
      return button;
    });
    this.#root.onkeydown = (event) => {
      if (event.key === "Escape") return this.close();
      const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (step === undefined) return;
      event.preventDefault();
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
      buttons[(at + step + buttons.length) % buttons.length]?.focus();
    };
    (buttons[0] ?? shut).focus();
  }
}
