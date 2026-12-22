// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

interface Greeter {
    fun greet(): String
}

class Polite : Greeter {
    override fun greet(): String = "good day"
}

fun run(greeter: Greeter): String = greeter.greet()

fun main() {
    run(Polite())
}
