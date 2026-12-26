// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

abstract class Greeter {
  String greet();
}

class Polite implements Greeter {
  @override
  String greet() => 'good day';
}

String run(Greeter greeter) => greeter.greet();

void main() {
  run(Polite());
}
