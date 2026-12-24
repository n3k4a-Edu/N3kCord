/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("turning on the plugins used in Vencord leaves off the ones that act on their own", async t => {
    const dir = mkdtempSync(join(tmpdir(), "n3kcord-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    process.env.VENCORD_FORK_HOME = dir;
    const { copyFromVencord, phoenixState, setPhoenix } = await import("./lib/phoenix.ts");
    const on = () => phoenixState().plugins.filter(p => p.enabled).map(p => p.name);

    const used = { ClearURLs: true, NewGuildSettings: true, ViewRaw: false };
    assert.deepEqual(copyFromVencord(used), { names: ["ClearURLs"], left: ["NewGuildSettings"] });
    assert.deepEqual(on(), ["ClearURLs"]);

    setPhoenix("NewGuildSettings", "enabled", true);
    assert.deepEqual(copyFromVencord(used), { names: [], left: [] });
    assert.deepEqual(on(), ["ClearURLs", "NewGuildSettings"]);
});
