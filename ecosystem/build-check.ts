/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Builds Vencord the way the app does on someone's computer: in Electron, with only what the app ships, and outside this
// repository, whose packages would hide a missing one. Usage: node ecosystem/build-check.ts [N3kCordManager.exe]
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { CatalogEntry } from "./catalog.ts";
import { CATALOG_FILE, STAGE_ENV } from "./lib/paths.ts";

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
    const { buildExtension, buildVencord, checkOfficial, downloadOfficial } = await import("./lib/vencord-source.ts");
    const { CUSTOM_PLUGINS } = await import("./lib/custom-plugins.ts");
    const arabic = (JSON.parse(readFileSync(CATALOG_FILE, "utf8")) as CatalogEntry[]).filter(({ origin }) => origin === "arabic");
    const included = { version: "1.15.22-n3k.1", vencordVersion: "1.15.22", revision: "0".repeat(40), date: "2020-01-01T00:00:00.000Z" };
    const plugin = (code: string) => {
        mkdirSync(join(CUSTOM_PLUGINS, "One"), { recursive: true });
        writeFileSync(join(CUSTOM_PLUGINS, "One/index.ts"), code);
    };
    const definition = 'import definePlugin from "@utils/types";\nexport default definePlugin({ name: "OneTest", description: "", authors: [] });';
    const renderer = (b: Awaited<ReturnType<typeof buildVencord>>) => Buffer.from(b.files["renderer.js"], "base64").toString();

    plugin(definition);
    const has = (b: typeof own, isArabic: boolean) => {
        assert.ok(renderer(b).includes("OneTest") && renderer(b).includes("ForkInfo"));
        for (const { id } of arabic) assert.equal(renderer(b).includes(`name:"${id}"`), isArabic, id);
        assert.equal(b.manifest.version.includes(".arabic"), isArabic);
    };
    const own = await buildVencord(included, "vencord");
    has(own, false);
    has(await buildVencord(included, "arabic"), true);
    console.log("ok  Builds both editions with a custom plugin");

    plugin(`import "./missing";\n${definition}`);
    await assert.rejects(buildVencord(included, "vencord"), /One\/index\.ts:1:7: ERROR/);
    console.log("ok  Names the file and line of a broken plugin");

    plugin(definition);
    const { latest } = await checkOfficial("69557744dcd57933f60172bb725d8967eb2b1b9f~1");
    let updated!: typeof own, updatedArabic!: typeof own, extension!: Awaited<ReturnType<typeof buildExtension>>;
    await downloadOfficial(latest!, async () => {
        updated = await buildVencord(included, "vencord");
        updatedArabic = await buildVencord(included, "arabic");
        extension = await buildExtension(included, "arabic");
    });
    assert.equal(updated.manifest.vencordRevision, latest!.revision);
    has(updated, false);
    has(updatedArabic, true);
    const code = Buffer.from(extension["dist/Vencord.js"]).toString();
    for (const id of ["OneTest", ...arabic.map(({ id }) => id)]) assert.ok(code.includes(`name:"${id}"`), id);
    for (const name of ["fflate", "gifenc", "@intrnl/xxhash64", "Apache License", "Monaco"]) assert.ok(Buffer.from(extension["THIRD_PARTY_LICENSES.txt"]).toString().includes(name), name);
    assert.ok(extension["vendor/monaco/index.js"] && JSON.parse(Buffer.from(extension["manifest.json"]).toString()).version_name.includes(latest!.revision.slice(0, 9)));
    console.log(`ok  Builds official Vencord and its extension from ${latest!.revision.slice(0, 9)}`);
    console.log("ALL OK");
}
