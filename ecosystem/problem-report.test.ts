/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { homedir } from "node:os";
import { test } from "node:test";

import { createReport, scrub } from "./lib/problem-report.ts";

const clean = (text: string) => scrub(text, ["Secret", "SecretSniper"], String.raw`C:\Users\robin.x`, "robin.x");

test("a report says nothing about who made it", () => {
    for (const [text, wanted] of [
        [String.raw`failed: C:\Users\Robin.X\AppData\Local\a.js: no such file`, String.raw`failed: %USERPROFILE%\AppData\Local\a.js: no such file`],
        [String.raw`"C:\\Users\\robin.x\\AppData\\a"`, String.raw`"%USERPROFILE%\\AppData\\a"`],
        ["\"C:/Users/robin.x/My diary\" failed", "\"(folder)\" failed"],
        [String.raw`copy of D:\My Friends\Ann's plugins failed`, "copy of (folder)'s plugins failed"],
        ["SecretSniper failed: Error, Secret too", "(own plugin) failed: Error, (own plugin) too"],
        ["user 123456789012345678 of robin@example.com, robin.x", "user (id) of (email), (user)"],
        [`x ${"MTIz".repeat(6)}.Gabcde.${"a1_-".repeat(8)} y`, "x (token) y"]
    ]) assert.equal(clean(text), wanted);
});

test("what helps to find the problem stays", () => {
    const line = "2026-12-26T01:02:03.004Z MessageLogger failed: TypeError at onDispatch (engine.mjs:120:14)";
    assert.equal(clean(line), line);
});

test("a report has the versions, the plugins and the end of the log", () => {
    const log = Array.from({ length: 100 }, (_, i) => `line ${i} ${homedir()}\\AppData`).join("\n");
    const text = createReport({ versions: { N3kCord: "1.2.3" }, phoenixPlugins: ["Translate", "Secret"], ownPlugins: ["Secret"], log });
    assert.match(text, /^N3kCord: 1\.2\.3\nWindows: .+\nPhoenix plugins that are on: Translate\nOwn plugins: 1, names left out\n\nLast lines of the log:\nline 60 %USERPROFILE%\\AppData\n/);
    assert.ok(text.endsWith("line 99 %USERPROFILE%\\AppData") && !text.includes("Secret"));
    assert.match(createReport({ versions: {}, phoenixPlugins: [], ownPlugins: [], log: "" }), /that are on: none\n\nLast lines of the log:\nThe log is empty\.$/);
});
