// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// Back and Forward across files (FR-22). Places are offsets that edits move with the text.

export interface Place {
  uri: string;
  offset: number;
}

const KEPT = 100;

export class History {
  #back: Place[] = [];
  #forward: Place[] = [];

  /** Before a jump from `from`: a new jump ends what could be gone forward to. */
  push(from: Place): void {
    const last = this.#back.at(-1);
    if (last?.uri !== from.uri || last.offset !== from.offset) this.#back.push({ ...from });
    if (this.#back.length > KEPT) this.#back.shift();
    this.#forward = [];
  }

  /** Where to go from `current`, or undefined at the end of the way. */
  back(current: Place | undefined): Place | undefined {
    const place = this.#back.pop();
    if (place && current) this.#forward.push({ ...current });
    return place;
  }

  forward(current: Place | undefined): Place | undefined {
    const place = this.#forward.pop();
    if (place && current) this.#back.push({ ...current });
    return place;
  }

  /** After an edit of `uri`. */
  map(uri: string, move: (offset: number) => number): void {
    for (const place of [...this.#back, ...this.#forward]) {
      if (place.uri === uri) place.offset = move(place.offset);
    }
  }
}
