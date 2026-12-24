/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { buildAsar } from "./lib/asar.ts";
import { createBundle, createDistribution } from "./lib/distribution.ts";
import { download, isNewer, latestRelease } from "./lib/releases.ts";
import { enabledPlugins, setPlugins } from "./lib/user-settings.ts";

function setup({ running = false } = {}) {
    const root = mkdtempSync(join(tmpdir(), "vencord-fork-"));
    const home = join(root, "home"), discordRoot = join(root, "Discord"), res = join(discordRoot, "app-1.0.9/resources"), build = join(root, "build");
    for (const d of [res, build]) mkdirSync(d, { recursive: true });
    writeFileSync(join(res, "app.asar"), "ORIGINAL");
    for (const f of ["patcher.js", "preload.js", "renderer.js", "renderer.css"]) writeFileSync(join(build, f), f);
    const options = { running };
    const dist = createDistribution({ home, discordRoot, isRunning: () => options.running });
    const bundle = (version: string) => createBundle(build, { version, vencordRevision: "abc", builtAt: "now" });
    return { home, res, dist, bundle, options, asar: () => readFileSync(join(res, "app.asar"), "latin1") };
}

test("install then uninstall gives back an unmodified client", () => {
    const { dist, bundle, res, asar, home } = setup();
    dist.addBuild(bundle("1.0.0"));
    dist.activate("1.0.0");
    dist.install();
    assert.deepEqual(dist.status().injection, { kind: "ours" });
    assert.ok(asar().includes(JSON.stringify(join(home, "loader.js"))));
    dist.install();
    dist.uninstall();
    assert.equal(asar(), "ORIGINAL");
    assert.ok(!existsSync(join(res, "_app.asar")));
});

test("uninstall gives back the mod that was there before", () => {
    const { dist, bundle, res, asar } = setup();
    const other = buildAsar({ "index.js": 'require("C:\\\\other\\\\patcher.js")', "package.json": "{}" });
    writeFileSync(join(res, "_app.asar"), "ORIGINAL");
    writeFileSync(join(res, "app.asar"), other);
    assert.deepEqual(dist.status().injection, { kind: "other", path: "C:\\other\\patcher.js" });
    dist.addBuild(bundle("1.0.0"));
    dist.activate("1.0.0");
    dist.install();
    assert.equal(dist.status().restoresOther, true);
    dist.uninstall();
    assert.equal(asar(), other.toString("latin1"));
    assert.equal(readFileSync(join(res, "_app.asar"), "utf8"), "ORIGINAL");
});

test("nothing changes while Discord is running", () => {
    const { dist, bundle, asar, options } = setup({ running: true });
    dist.addBuild(bundle("1.0.0"));
    dist.activate("1.0.0");
    assert.throws(() => dist.install(), /Quit Discord/);
    assert.equal(asar(), "ORIGINAL");
    options.running = false;
    dist.install();
    options.running = true;
    assert.throws(() => dist.uninstall(), /Quit Discord/);
    assert.equal(dist.status().injection.kind, "ours");
});

test("update and rollback switch the loaded version", () => {
    const { dist, bundle, home } = setup();
    for (const v of ["1.9.0", "1.10.0"]) { dist.addBuild(bundle(v)); dist.activate(v); }
    assert.deepEqual(dist.versions().map(v => v.version), ["1.10.0", "1.9.0"]);
    assert.equal(dist.status().previous, "1.9.0");
    dist.activate("1.9.0");
    assert.match(readFileSync(join(home, "loader.js"), "utf8"), /versions\/1\.9\.0\/patcher/);
});

test("damaged or hostile builds are refused", () => {
    const { dist, bundle, home } = setup();
    const tampered = bundle("1.0.0");
    tampered.files["renderer.js"] = Buffer.from("evil").toString("base64");
    assert.throws(() => dist.addBuild(tampered), /checksum/);
    const escaping = bundle("1.0.0");
    escaping.files["../x.js"] = escaping.files["patcher.js"];
    assert.throws(() => dist.addBuild(escaping), /Invalid file name/);
    assert.throws(() => dist.addBuild({ ...bundle("1.0.0"), manifest: { ...bundle("1.0.0").manifest, version: "../../x" } }), /Invalid version/);
    assert.equal(dist.versions().length, 0);
    dist.addBuild(bundle("1.0.0"));
    writeFileSync(join(home, "versions/1.0.0/preload.js"), "changed");
    assert.throws(() => dist.activate("1.0.0"), /damaged/);
});

test("a later Discord version is the one that gets installed into", () => {
    const { dist, bundle, res } = setup();
    const newer = join(res, "../../app-1.0.10/resources");
    mkdirSync(newer, { recursive: true });
    writeFileSync(join(newer, "app.asar"), "NEW");
    dist.addBuild(bundle("1.0.0"));
    dist.activate("1.0.0");
    dist.install();
    assert.equal(dist.status().discordVersion, "1.0.10");
    assert.equal(readFileSync(join(newer, "_app.asar"), "utf8"), "NEW");
});

test("release downloads must match the published checksum", async () => {
    const body = Buffer.from("release"), digest = createHash("sha256").update(body).digest("hex");
    const server = createServer((req, res) => {
        const base = `http://127.0.0.1:${(server.address() as any).port}`;
        res.end(req.url === "/file" ? body : JSON.stringify({ tag_name: "v2", assets: [{ name: "build.json", size: body.length, digest: `sha256:${digest}`, browser_download_url: `${base}/file` }] }));
    });
    await new Promise<void>(r => server.listen(0, "127.0.0.1", r));
    try {
        const release = await latestRelease("a/b", /^build\.json$/, `http://127.0.0.1:${(server.address() as any).port}`);
        assert.equal((await download(release)).toString(), "release");
        await assert.rejects(download({ ...release, digest: "0".repeat(64) }), /discarded/);
        await assert.rejects(latestRelease("a/b", /missing/, `http://127.0.0.1:${(server.address() as any).port}`), /no matching file/);
    } finally {
        server.close();
    }
});

test("only a later release is an update", () => {
    const current = "1.15.23-n3k.2";
    for (const tag of ["v1.15.23-n3k.3", "v1.15.23-n3k.10", "v1.15.24-n3k.1", "v1.16.0-n3k.1", "v2.0.0-n3k.1"]) assert.ok(isNewer(tag, current), tag);
    for (const tag of ["v1.15.23-n3k.2", "v1.15.23-n3k.1", "v1.15.22-n3k.9", "v1.9.30-n3k.5", "nightly"]) assert.ok(!isNewer(tag, current), tag);
});

test("toggling a plugin keeps its options and other settings, and backs up first", () => {
    const root = mkdtempSync(join(tmpdir(), "vencord-fork-")), source = join(root, "settings"), backups = join(root, "backups");
    setPlugins({ A: true }, source, backups);
    writeFileSync(join(source, "settings.json"), JSON.stringify({ useQuickCss: true, plugins: { A: { enabled: true, mode: 3 } } }));
    setPlugins({ A: false, B: true }, source, backups);
    assert.deepEqual(JSON.parse(readFileSync(join(source, "settings.json"), "utf8")), { useQuickCss: true, plugins: { A: { enabled: false, mode: 3 }, B: { enabled: true } } });
    assert.deepEqual(enabledPlugins(source), { A: false, B: true });
    assert.ok(existsSync(backups));
});
