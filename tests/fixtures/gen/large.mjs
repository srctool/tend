// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

/** A Dart-like file of exactly `lines` lines, the same for the same seed. */
export function generate(lines, seed = 1) {
  let state = seed >>> 0 || 1;
  const next = (n) => {
    // xorshift32: small, and the same on every machine.
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state % n;
  };
  const words = ["user", "order", "item", "total", "cache", "route", "state", "value"];
  const out = [];
  for (let i = 0; out.length < lines; i++) {
    const name = words[next(words.length)];
    out.push(
      `/// Loads the ${name} number ${i}.`,
      `class ${name[0].toUpperCase()}${name.slice(1)}${i} extends StatelessWidget {`,
      `  final String label = '${name} ${next(1000)}';`,
      `  int compute(int input) => input * ${next(97)} + ${next(13)};`,
      "  @override",
      "  Widget build(BuildContext context) {",
      `    return Text('$label: \${compute(${next(50)})}', key: const Key('${name}-${i}'));`,
      "  }",
      "}",
      "",
    );
  }
  return out.slice(0, lines).join("\n");
}
