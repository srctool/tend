// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import { RpcError } from "@srctool/sprout";
import { en } from "@srctool/tend-shared";

/**
 * What the panel shows when `terminal.open` fails. Croft's own message names the cause (an
 * untrusted folder, for one), which no view can find out any other way.
 */
export function startFailure(error: unknown): string {
  if (!(error instanceof RpcError)) return en.terminal.failed;
  const denied = error.errorCode === "croft-broker-call-denied";
  return [en.terminal.failed, error.message, denied ? en.terminal.permissions : ""]
    .filter(Boolean)
    .join(" ");
}
