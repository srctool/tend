// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Tend contributors

import { chromium, webkit } from "playwright-core";

/** WebKit is what Croft uses on macOS, Chromium what WebView2 on Windows is built on. */
export const browsers = [
  { name: "webkit", launch: () => webkit.launch() },
  { name: "chrome", launch: () => chromium.launch({ channel: "chrome" }) },
];
