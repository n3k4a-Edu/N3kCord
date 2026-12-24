/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { addCustomPlugins, listCustomPlugins, removeCustomPlugin } from "./lib/custom-plugins.ts";
import { removeTree } from "./lib/files.ts";

function fixture(folders: Record<string, string>) {
    const root = mkdtempSync(join(tmpdir(), "vencord-fork-"));
    for (const [folder, code] of Object.entries(folders)) {
        mkdirSync(join(root, "from", folder), { recursive: true });
        writeFileSync(join(root, "from", folder, "index.ts"), code);
    }
    return { from: join(root, "from"), to: join(root, "to"), root };
}
const plugin = (name: string) => `export default definePlugin({\n    name: "${name}",\n});`;

test("a folder of plugins brings the shared code but nothing else", () => {
    const f = fixture({ One: plugin("One"), two: plugin("Second"), _shared: "export const x = 1;", notes: "// not a plugin", "One/node_modules/x": "" });
    assert.deepEqual(addCustomPlugins(f.from, f.to), ["One", "Second"]);
    assert.deepEqual(readdirSync(f.to).sort(), ["One", "_shared", "two"]);
    assert.deepEqual(listCustomPlugins(f.to), [{ folder: "One", name: "One" }, { folder: "two", name: "Second" }]);
    assert.ok(!existsSync(join(f.to, "One/node_modules")));
});

test("one plugin's own folder can be added, replaced and removed", () => {
    const f = fixture({ One: plugin("One") });
    addCustomPlugins(join(f.from, "One"), f.to);
    writeFileSync(join(f.from, "One/index.ts"), plugin("Renamed"));
    addCustomPlugins(join(f.from, "One"), f.to);
    assert.deepEqual(listCustomPlugins(f.to), [{ folder: "One", name: "Renamed" }]);
    assert.throws(() => removeCustomPlugin("../from", f.to), /Unknown plugin/);
    removeCustomPlugin("One", f.to);
    assert.ok(!existsSync(f.to) && existsSync(join(f.from, "One/index.ts")));
});

test("a folder without plugins is refused", () => {
    const f = fixture({ notes: "// nothing" });
    assert.throws(() => addCustomPlugins(f.from, f.to), /No Vencord plugin/);
});

test("removing a plugin never deletes what a link in its folder points at", () => {
    const f = fixture({ One: plugin("One") }), mine = join(f.root, "mine");
    mkdirSync(mine);
    writeFileSync(join(mine, "keep.txt"), "x");
    symlinkSync(mine, join(f.from, "One/linked"), "junction");
    addCustomPlugins(join(f.from, "One"), f.to);
    assert.ok(!lstatSync(join(f.to, "One/linked")).isSymbolicLink());
    removeCustomPlugin("One", f.to);
    removeTree(f.from);
    assert.ok(existsSync(join(mine, "keep.txt")) && !existsSync(f.from));
});
