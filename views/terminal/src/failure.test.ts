// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import assert from "node:assert/strict";
import { test } from "node:test";
import { RpcError } from "@srctool/sprout";

import { startFailure } from "./failure.js";

test("FR-7 says why Croft refused, and where to change it", () => {
  const refused = new RpcError(
    -32000,
    "Trust this folder before a sprout can run programs in it.",
    {
      code: "croft-broker-call-denied",
    },
  );
  assert.equal(
    startFailure(refused),
    "The shell did not start. Trust this folder before a sprout can run programs in it. See Croft Settings › Permissions.",
  );
});

test("FR-7 passes on any other reason without pointing at permissions", () => {
  const gone = new RpcError(-32004, "That folder doesn't exist.", {
    code: "croft-process-call-notFound",
  });
  assert.equal(startFailure(gone), "The shell did not start. That folder doesn't exist.");
  assert.equal(startFailure("odd"), "The shell did not start.");
});
