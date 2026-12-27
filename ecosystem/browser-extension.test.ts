/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

process.env.VENCORD_FORK_HOME = mkdtempSync(join(tmpdir(), "n3kcord-extension-"));
const { extensionState, readExtension, recoverExtension, removeExtension, saveExtension } = await import("./lib/browser-extension.ts");
const { HOME, REPO } = await import("./lib/paths.ts");

const official = JSON.parse(readFileSync(join(REPO, "browser/manifest.json"), "utf8"));

test("the extension has this project's name, and asks for nothing more than Vencord's", () => {
    const dist = mkdtempSync(join(tmpdir(), "n3kcord-dist-"));
    mkdirSync(join(dist, "chromium-unpacked/dist"), { recursive: true });
    writeFileSync(join(dist, "chromium-unpacked/manifest.json"), JSON.stringify({ ...official, version: "1.15.23" }));
    writeFileSync(join(dist, "chromium-unpacked/dist/Vencord.js"), "code");
    writeFileSync(join(dist, "extension.js.LEGAL.txt"), "legal");
    const files = readExtension(dist, "1.15.23-n3k.8.arabic.abcdef123.custom", "1.15.23", "all MIT");
    const { name, version, version_name, author, description, homepage_url, ...rest } = JSON.parse(Buffer.from(files["manifest.json"]).toString());
    assert.deepEqual([name, version, version_name, author], ["N3kCord", "1.15.23.8", "1.15.23-n3k.8.arabic.abcdef123.custom", "n3k4a-Edu"]);
    assert.match(description, /Not the official/);
    assert.ok(description.length <= 132, "Chrome refuses a longer one");
    const { name: _name, author: _author, description: _description, homepage_url: _homepage, ...same } = official;
    assert.deepEqual(rest, same);
    assert.equal(Buffer.from(files["dist/Vencord.js"]).toString(), "code");
    assert.match(Buffer.from(files["THIRD_PARTY_LICENSES.txt"]).toString(), /^legal[\s\S]*MIT/);
});

test("an update replaces every file in the same folder and leaves nothing else behind", async () => {
    const files = (version: string, extra: string) => ({ "manifest.json": Buffer.from(JSON.stringify({ version_name: version })), [`dist/${extra}`]: Buffer.from("x") });
    assert.equal(extensionState().version, null);
    await saveExtension(files("1", "a.js"));
    const { path } = extensionState();
    await saveExtension(files("2", "b.js"));
    assert.deepEqual([extensionState(), readdirSync(join(path, "dist")), readdirSync(HOME)], [{ version: "2", edition: "vencord", path }, ["b.js"], ["browser-extension"]]);

    // The app was closed between the two moves
    renameSync(path, `${path}.previous`);
    await recoverExtension();
    assert.deepEqual([extensionState().version, readdirSync(HOME)], ["2", ["browser-extension"]]);
    removeExtension();
    assert.ok(!existsSync(path));
    assert.equal(extensionState().version, null);
});
