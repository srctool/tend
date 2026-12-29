// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// The editor's right-click menu. Croft draws none for a view, so it is the view's own.

export interface Item {
  label: string;
  run(): void;
}

let close: (() => void) | undefined;

export function contextMenu(at: { x: number; y: number }, items: readonly Item[]): void {
  close?.();
  const back = document.activeElement as HTMLElement | null;
  const menu = document.createElement("div");
  menu.className = "context-menu";
  menu.setAttribute("role", "menu");
  const outside = (event: Event) => {
    if (!menu.contains(event.target as Node)) close?.();
  };
  close = () => {
    close = undefined;
    document.removeEventListener("pointerdown", outside, true);
    window.removeEventListener("blur", outside);
    menu.remove();
  };
  for (const { label, run } of items) {
    const button = menu.appendChild(document.createElement("button"));
    button.type = "button";
    button.setAttribute("role", "menuitem");
    button.textContent = label;
    button.addEventListener("click", () => {
      close?.();
      back?.focus();
      run();
    });
  }
  menu.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    close?.();
    back?.focus();
  });
  document.body.append(menu);
  // Kept on screen when the click was near an edge.
  menu.style.left = `${Math.min(at.x, window.innerWidth - menu.offsetWidth - 4)}px`;
  menu.style.top = `${Math.min(at.y, window.innerHeight - menu.offsetHeight - 4)}px`;
  document.addEventListener("pointerdown", outside, true);
  window.addEventListener("blur", outside);
  menu.querySelector("button")?.focus();
}
