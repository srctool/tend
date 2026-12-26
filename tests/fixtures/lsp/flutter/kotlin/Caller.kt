// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

package dev.tendprobe.probe_app

fun run(greeter: Greeter): String = greeter.greet()

fun start() {
    run(Polite())
}
