// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

package dev.tendprobe.probe_app

interface Greeter {
    fun greet(): String
}

class Polite : Greeter {
    override fun greet(): String = "good day"
}
