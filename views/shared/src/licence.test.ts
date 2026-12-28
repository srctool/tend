// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import assert from "node:assert/strict";
import { test } from "node:test";

import { acceptLicence, type LicenceClient } from "./licence.js";

const TOOL = { name: "Kotlin server", version: "1.0", licence: "https://example.invalid/licence" };

function host(answer: () => Promise<unknown>) {
  const asked: Array<[string, Record<string, unknown>]> = [];
  const client: LicenceClient = {
    request: (method, params) => {
      asked.push([method, params as Record<string, unknown>]);
      return answer();
    },
  };
  return { client, asked };
}

test("FR-19 the licence dialog names the server and links the licence", async () => {
  const { client, asked } = host(async () => ({ confirmed: true }));
  assert.equal(await acceptLicence(client, TOOL), true);
  const [method, params] = asked[0] ?? [];
  assert.equal(method, "ui.confirm");
  for (const part of [TOOL.name, TOOL.version, TOOL.licence]) {
    assert.ok(String(params?.message).includes(part), part);
  }
  assert.ok(params?.title);
  assert.ok(params?.confirmLabel);
});

test("FR-19 anything but a yes refuses the licence", async () => {
  assert.equal(await acceptLicence(host(async () => ({ confirmed: false })).client, TOOL), false);
  const failing = host(async () => {
    throw new Error("closed");
  });
  assert.equal(await acceptLicence(failing.client, TOOL), false);
});

test("FR-19 without a licence link nothing is asked or accepted", async () => {
  const { client, asked } = host(async () => ({ confirmed: true }));
  assert.equal(await acceptLicence(client, { ...TOOL, licence: null }), false);
  assert.deepEqual(asked, []);
});
