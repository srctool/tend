// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

// Asked before a download that carries a licence (M2-3). Plain text only: `ui.confirm` has no
// links, so the message spells the address out.

import { en } from "./strings/en.js";

export interface LicenceClient {
  request(method: string, params?: unknown): Promise<unknown>;
}

export interface LicensedTool {
  name: string;
  version: string;
  /** Null when no licence link is known: then nothing is asked, and nothing downloaded. */
  licence: string | null;
}

/** True only on an explicit yes. */
export async function acceptLicence(client: LicenceClient, tool: LicensedTool): Promise<boolean> {
  const { name, version, licence } = tool;
  if (!licence) return false;
  try {
    const { confirmed } = (await client.request("ui.confirm", {
      title: en.licence.title(name),
      message: en.licence.message(name, version, licence),
      confirmLabel: en.licence.accept,
    })) as { confirmed: boolean };
    return confirmed === true;
  } catch {
    return false;
  }
}
