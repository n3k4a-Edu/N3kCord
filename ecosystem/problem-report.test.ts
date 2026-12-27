/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { createReport, scrub } from "./lib/problem-report.ts";

const clean = (text: string) => scrub(text, ["Secret", "SecretSniper"], String.raw`C:\Users\robin.x`, "robin.x");

test("a report says nothing about who made it", () => {
    for (const [text, wanted] of [
        [String.raw`failed: C:\Users\Robin.X\AppData\Local\a.js: no such file`, String.raw`failed: %USERPROFILE%\AppData\Local\a.js: no such file`],
        [String.raw`"C:\\Users\\robin.x\\AppData\\a"`, String.raw`"%USERPROFILE%\\AppData\\a"`],
        ["\"C:/Users/robin.x/My diary\" failed", "\"(folder)\" failed"],
        [String.raw`copy of D:\My Friends\Ann's plugins failed`, "copy of (folder)"],
        [String.raw`open "\\NAS\Ann Smith\plugins" failed`, 'open "(folder)" failed'],
        [String.raw`open \\?\D:\Ann`, "open (folder)"],
        ["SecretSniper failed: Error, Secret too", "(own plugin) failed: Error, (own plugin) too"],
        ["user 123456789012345678 of robin@example.com, robin.x", "user (id) of (email), (user)"],
        [`x ${"MTIz".repeat(6)}.Gabcde.${"a1_-".repeat(8)} y`, "x (token) y"]
    ]) assert.equal(clean(text), wanted);
});

test("what helps to find the problem stays", () => {
    const line = "2026-12-26T01:02:03.004Z MessageLogger failed: TypeError at onDispatch (engine.mjs:120:14)";
    assert.equal(clean(line), line);
});

const report = (log: string[], own: Partial<Parameters<typeof createReport>[0]> = {}) =>
    createReport({ versions: { N3kCord: "1.2.3" }, phoenixPlugins: ["Translate", "Secret"], knownPlugins: ["Translate"], ownNames: [], ownCount: 0, log: log.map(line => line && `2026-12-26T01:02:03.004Z ${line}`).join("\n"), ...own });

test("a report has the versions, the plugins and the end of the log", () => {
    const text = report([...Array(100).fill("backup ok"), "Translate failed: TypeError at a.mjs:1:2"], { ownCount: 1, ownNames: ["Secret"] });
    assert.match(text, /^N3kCord: 1\.2\.3\nWindows: .+\nPhoenix plugins that are on: Translate\nOwn plugins: 1, names left out\n\nLast lines of the log:\n2026\S+ backup ok\n/);
    assert.ok(text.endsWith("Translate failed: TypeError at a.mjs:1:2") && !text.includes("Secret"));
    assert.equal(text.split("\n").length, 46);
    assert.match(report([]), /Last lines of the log:\nThe log is empty\.$/);
});

test("what the engine writes about known plugins stays", () => {
    for (const line of ["Translate: no answer", "Translate took too long", "Translate failed 3 times and is stopped", "Plugins ask Discord nothing for 60 seconds: Discord asked to wait", "Could not remember GUILD_CREATE: TypeError"])
        assert.ok(report([line]).endsWith(`Z ${line}`), line);
});

test("nothing about an own plugin gets out, also when it was removed or never loaded", () => {
    for (const line of ["Hidden failed: Error", "Hidden: said something", "Hidden took too long", "Phoenix plugin hidden.ts did not load: Hidden", "The Hidden thing: x", "Translate Hidden failed: Error", "Translate.hidden took too long", "Plugins Hidden: x"])
        assert.ok(report([line]).endsWith("Z (about an own plugin)"), line);
    const failed = "build failed: src/userplugins/Hidden/index.ts: error";
    assert.ok(report(["custom/add ok", failed]).endsWith("build failed, but the reason may name own plugins and is left out"));
    assert.ok(report(["custom/add ok", String.raw`edition failed: EPERM userplugins\Hidden\a.ts`]).endsWith("edition failed, but the reason may name own plugins and is left out"));
    assert.ok(report(["custom/add ok", String.raw`browser/update failed: EPERM userplugins\Hidden\a.ts`]).endsWith("browser/update failed, but the reason may name own plugins and is left out"));
    assert.ok(report([failed], { ownCount: 1 }).endsWith("is left out"));
    assert.ok(report(["build failed: No space left\nmore Hidden lines"]).endsWith("build failed: No space left"));
});
