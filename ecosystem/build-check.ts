/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Builds Vencord the way the app does on someone's computer: in Electron, with only what the app ships, and outside this
// repository, whose packages would hide a missing one. Usage: node ecosystem/build-check.ts [N3kCordManager.exe]
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { STAGE_ENV } from "./lib/paths.ts";

if (!process.versions.electron) {
    const electron = process.argv[2] ?? createRequire(join(import.meta.dirname, "desktop/package.json"))("electron");
    const child = spawn(electron, [import.meta.filename], { stdio: ["ignore", "pipe", "inherit"], env: { ...process.env, ...STAGE_ENV, ELECTRON_RUN_AS_NODE: "1", VENCORD_FORK_HOME: mkdtempSync(join(tmpdir(), "n3kcord-")) } });
    const timer = setTimeout(() => { console.error("The check did not finish"); process.exit(1); }, 240_000);
    child.stdout.on("data", d => {
        process.stdout.write(d);
        if (!String(d).includes("ALL OK")) return;
        clearTimeout(timer);
        process.exit(0);
    });
    child.on("exit", code => process.exit(code || 1));
} else {
    const { buildVencord, checkOfficial, downloadOfficial } = await import("./lib/vencord-source.ts");
    const { CUSTOM_PLUGINS } = await import("./lib/custom-plugins.ts");
    const included = { version: "1.15.22-n3k.1", vencordVersion: "1.15.22", revision: "0".repeat(40), date: "2020-01-01T00:00:00.000Z" };
    const plugin = (code: string) => {
        mkdirSync(join(CUSTOM_PLUGINS, "One"), { recursive: true });
        writeFileSync(join(CUSTOM_PLUGINS, "One/index.ts"), code);
    };
    const definition = 'import definePlugin from "@utils/types";\nexport default definePlugin({ name: "OneTest", description: "", authors: [] });';
    const renderer = (b: Awaited<ReturnType<typeof buildVencord>>) => Buffer.from(b.files["renderer.js"], "base64").toString();

    plugin(definition);
    const own = await buildVencord(included);
    assert.ok(renderer(own).includes("OneTest") && renderer(own).includes("ForkInfo"));
    console.log("ok  Builds with a custom plugin");

    plugin(`import "./missing";\n${definition}`);
    await assert.rejects(buildVencord(included), /One\/index\.ts:1:7: ERROR/);
    console.log("ok  Names the file and line of a broken plugin");

    plugin(definition);
    const { latest } = await checkOfficial("69557744dcd57933f60172bb725d8967eb2b1b9f~1");
    let updated!: typeof own;
    await downloadOfficial(latest!, async () => { updated = await buildVencord(included); });
    assert.equal(updated.manifest.vencordRevision, latest!.revision);
    assert.ok(renderer(updated).includes("OneTest") && renderer(updated).includes("ForkInfo"));
    console.log(`ok  Builds official Vencord ${latest!.revision.slice(0, 9)}`);
    console.log("ALL OK");
}
