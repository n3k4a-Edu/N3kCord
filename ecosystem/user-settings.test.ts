/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { buildAsar } from "./lib/asar.ts";
import { createBackup, listBackups, migrationReport, restoreBackup } from "./lib/user-settings.ts";

function fixture(settings: object) {
    const root = mkdtempSync(join(tmpdir(), "vencord-fork-"));
    const source = join(root, "settings");
    mkdirSync(source);
    writeFileSync(join(source, "settings.json"), JSON.stringify(settings));
    return { source, backups: join(root, "backups"), read: () => JSON.parse(readFileSync(join(source, "settings.json"), "utf8")) };
}

test("restore brings back the backup and keeps the replaced settings", async () => {
    const f = fixture({ v: 1 });
    const first = createBackup(f.source, f.backups);
    writeFileSync(join(f.source, "settings.json"), JSON.stringify({ v: 2 }));
    await new Promise(r => setTimeout(r, 5));
    const safety = restoreBackup(first, f.source, f.backups);
    assert.deepEqual(f.read(), { v: 1 });
    assert.deepEqual(JSON.parse(readFileSync(join(f.backups, safety!, "settings.json"), "utf8")), { v: 2 });
    assert.equal(listBackups(f.backups).length, 2);
});

test("restore rejects unknown names and corrupt backups without touching settings", () => {
    const f = fixture({ v: 1 });
    assert.throws(() => restoreBackup("../settings", f.source, f.backups), /Unknown backup/);
    const name = createBackup(f.source, f.backups);
    writeFileSync(join(f.backups, name, "settings.json"), "{broken");
    assert.throws(() => restoreBackup(name, f.source, f.backups), SyntaxError);
    assert.deepEqual(f.read(), { v: 1 });
});

test("migration report covers enabled plugins only and flags unknown ones", () => {
    const f = fixture({ plugins: { A: { enabled: true }, B: { enabled: false }, Mine: { enabled: true } } });
    const catalog = [{ id: "A", phoenix: { classification: "Included" } }] as any;
    assert.deepEqual(migrationReport(catalog, f.source), [{ id: "A", phoenix: "Included" }, { id: "Mine", phoenix: "Not an official plugin" }]);
});

test("restore works when the current settings are gone", () => {
    const f = fixture({ v: 1 }), name = createBackup(f.source, f.backups);
    rmSync(f.source, { recursive: true });
    assert.equal(restoreBackup(name, f.source, f.backups), null);
    assert.deepEqual(f.read(), { v: 1 });
});

test("asar header offsets point at the file contents", () => {
    const asar = buildAsar({ "a.js": "hello", "b.json": "{}" });
    const header = JSON.parse(asar.subarray(16, 16 + asar.readUInt32LE(12)).toString());
    const base = 8 + asar.readUInt32LE(4), b = header.files["b.json"];
    assert.equal(asar.subarray(base + +b.offset, base + +b.offset + b.size).toString(), "{}");
});
