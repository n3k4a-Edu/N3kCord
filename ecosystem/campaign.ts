/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Tests plugins one at a time in real, isolated Discord Classic clients.
// Usage: node ecosystem/campaign.ts [--workers 6] [--only A,B] [--retry-failed]
// With a signed-in test copy: node ecosystem/campaign.ts --signed-in --only A,B
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import type { CatalogEntry } from "./catalog.ts";
import { drainPatches } from "./drain-patches.ts";
import { functionalTests } from "./functional.ts";
import { DiscordClassicAdapter, prepareClassic } from "./lib/classic-adapter.ts";
import { CATALOG_FILE, PRODUCT_FILE, REPORTS } from "./lib/paths.ts";
import { productInfo } from "./lib/product.ts";
import { backupShortcuts, diffSystemState, restoreShortcuts, snapshotSystemState } from "./lib/system-state.ts";

const { values: args } = parseArgs({
    options: { workers: { type: "string", default: "6" }, only: { type: "string" }, "retry-failed": { type: "boolean" }, "signed-in": { type: "boolean" } }
});

const HARNESS_PLUGIN = "ConsoleShortcuts";
const DESKTOP_TARGETS = ["all", "desktop", "discordDesktop", "dev"];
const reportFile = (id: string) => join(REPORTS, `${id.replace(/[^\w.-]/g, "_")}.json`);

const catalog: CatalogEntry[] = JSON.parse(readFileSync(CATALOG_FILE, "utf8"));
const byId = new Map(catalog.map(p => [p.id, p]));
const only = args.only?.split(",");
const unknown = only?.filter(id => !byId.has(id)) ?? [];
if (unknown.length) throw new Error(`Unknown plugins: ${unknown.join(", ")}`);
// Every test reloads Discord, so a signed-in account would connect again each time
const MAX_SIGNED_IN = 5, SIGNED_IN_GAP = 30_000;
if (args["signed-in"] && !(only && only.length <= MAX_SIGNED_IN)) throw new Error(`--signed-in needs --only with at most ${MAX_SIGNED_IN} plugins`);
const workers = args["signed-in"] ? 1 : +args.workers!;

const queue = catalog.filter(p => {
    if (only) return only.includes(p.id);
    if (args["retry-failed"]) return existsSync(reportFile(p.id)) && JSON.parse(readFileSync(reportFile(p.id), "utf8")).classic.status === "FAIL";
    return true;
});

// In the packaged app this script runs inside Electron, which would otherwise treat .asar files as folders.
(process as any).noAsar = true;
delete process.env.ELECTRON_RUN_AS_NODE;

const revision: string = process.env.VENCORD_FORK_RES ? JSON.parse(readFileSync(PRODUCT_FILE, "utf8")).vencordRevision : productInfo().vencordRevision;
const READY = "window.loadLazyChunks && document.querySelector('input[name=email], nav[class*=guilds]')";
const js = JSON.stringify;

const setOnly = (id: string) => `(() => {
    const { plugins } = Vencord.Settings, defs = Vencord.Plugins.plugins;
    for (const name in defs) if (!defs[name].required) plugins[name].enabled = name === ${js(id)} || name === ${js(HARNESS_PLUGIN)};
})()`;

const inspect = (id: string, previous?: string) => `(() => {
    const p = Vencord.Plugins.plugins[${js(id)}], prev = Vencord.Plugins.plugins[${js(previous ?? "")}];
    return {
        exists: !!p, enabled: p && Vencord.Plugins.isPluginEnabled(${js(id)}), started: !!p?.started,
        patches: p?.patches?.length ?? 0, dependencies: p?.dependencies ?? [],
        settings: Object.entries(p?.settings?.def ?? {}).filter(([, d]) => !d.hidden).map(([k]) => k),
        active: Object.values(Vencord.Plugins.plugins).filter(x => x.started).map(x => x.name),
        previousDisabled: prev ? prev.required || prev.isDependency || !(prev.started || Vencord.Plugins.isPluginEnabled(prev.name)) : null,
        loggedIn: !!Vencord.Webpack.Common.UserStore?.getCurrentUser?.(),
        build: window.GLOBAL_ENV?.SENTRY_TAGS?.buildId
    };
})()`;

const toggle = (id: string) => `(() => {
    const p = Vencord.Plugins.plugins[${js(id)}];
    const stopped = Vencord.Plugins.stopPlugin(p) && !p.started;
    const restarted = Vencord.Plugins.startPlugin(p) && p.started;
    return { stopped, restarted };
})()`;

// Present with no plugin enabled: signed-out client, blocked analytics, RPC port held by the user's own client.
const BASELINE_NOISE = /Sentry successfully disabled|EADDRINUSE|RPCServer|Sentry SDK failed|VencordPreload/;

async function testPlugin(client: DiscordClassicAdapter, plugin: CatalogEntry, previous?: string) {
    const started = Date.now();
    await client.evaluate(setOnly(plugin.id));
    await new Promise(r => setTimeout(r, 250));
    if (args["signed-in"]) await new Promise(r => setTimeout(r, SIGNED_IN_GAP));
    client.logs = [];
    await client.page.send("Page.reload");
    await new Promise(r => setTimeout(r, 500));
    if (!await client.waitFor(READY, 25_000)) throw new Error("Client did not become ready after reload");

    const state = await client.evaluate(inspect(plugin.id, previous));
    const persisted = client.readSettings().plugins?.[plugin.id]?.enabled === true;

    // Vencord starts most plugins on CONNECTION_OPEN, which a signed-out client never receives.
    let startedBy: "vencord" | "harness" | null = state.started ? "vencord" : null;
    if (!startedBy && !state.loggedIn && await client.evaluate(`Vencord.Plugins.startPlugin(Vencord.Plugins.plugins[${js(plugin.id)}])`)) startedBy = "harness";

    const functional = functionalTests[plugin.id];
    let feature = null;
    let screenshot: string | undefined;
    if (functional && (!functional.needsLogin || state.loggedIn)) {
        feature = await functional.run(client);
        screenshot = `screenshots/${plugin.id}.png`;
        mkdirSync(join(REPORTS, "screenshots"), { recursive: true });
        await client.screenshot(join(REPORTS, screenshot));
    }

    const lifecycle = startedBy ? await client.evaluate(toggle(plugin.id)) : null;
    const errors = client.logs.filter(l => /^(error|exception|assert)$/.test(l.level) && !BASELINE_NOISE.test(l.text)).map(l => l.text.slice(0, 300));

    // Last, because requiring every module out of order makes Discord's own modules throw.
    const drained = await client.evaluate(drainPatches, 60_000);
    const own = new Set([plugin.id, ...state.dependencies]);
    const patchLogs = client.logs.filter(l => [...own].some(n => l.text.includes(`Patch by ${n} `))).map(l => l.text.slice(0, 300));
    const unmatched = drained.left.filter((p: any) => own.has(p.plugin));

    return {
        seconds: +((Date.now() - started) / 1000).toFixed(1),
        discordBuild: state.build, loggedIn: state.loggedIn, screenshot, feature, previousDisabled: state.previousDisabled,
        load: {
            discovered: state.exists, enabled: state.enabled, startedBy, persisted, lifecycle,
            patches: state.patches, unmatchedPatches: unmatched, patchWarnings: patchLogs, allChunksSearched: drained.complete,
            modulesLoaded: drained.modules, visibleSettings: state.settings, otherActivePlugins: state.active.filter((n: string) => n !== plugin.id),
            unexpectedErrors: [...new Set(errors)].slice(0, 5)
        }
    };
}

type Outcome = Awaited<ReturnType<typeof testPlugin>>;

function judge(plugin: CatalogEntry, o: Outcome) {
    const { load, feature } = o;
    const problems = [
        !load.discovered && "plugin missing from the build",
        !load.enabled && "could not be enabled",
        !load.startedBy && o.loggedIn && "did not start",
        !plugin.required && !load.persisted && "enabled state was not saved to disk",
        o.loggedIn && load.lifecycle && !load.lifecycle.stopped && "failed to stop",
        o.loggedIn && load.lifecycle && !load.lifecycle.restarted && "failed to start again",
        load.unmatchedPatches.length && `${load.unmatchedPatches.length} patch(es) matched no Discord module`,
        load.patchWarnings.length && `${load.patchWarnings.length} patch warning(s)`,
        feature?.result === "fail" && `feature check failed: ${feature.actual}`
    ].filter(Boolean) as string[];
    if (problems.length) return { status: "FAIL", reason: problems.join("; ") };
    if (feature) return { status: feature.result === "pass" ? "PASS" : "PARTIAL", reason: feature.actual };
    if (!o.loggedIn) return { status: "BLOCKED", reason: load.unexpectedErrors.length ? "Patches cleanly, but logs errors without a signed-in user, so it needs a signed-in test account" : load.startedBy ? "Loads and patches cleanly, but its feature needs a signed-in test account" : "Patches cleanly, but cannot start without a signed-in test account" };
    return { status: "NOT TESTED", reason: "Loads cleanly, but no functional test has been written yet" };
}

const written: { id: string; status: string; reason: string; seconds?: number; }[] = [];
function writeReport(plugin: CatalogEntry, classic: { status: string; reason: string; }, evidence: object) {
    writeFileSync(reportFile(plugin.id), JSON.stringify({
        plugin: plugin.id, source: plugin.source, pluginRevision: plugin.revision,
        classic: { ...classic, testedAt: new Date().toISOString(), client: "Discord Classic (stable, Windows)", ...evidence }
    }, null, 2) + "\n");
    written.push({ id: plugin.id, ...classic, ...evidence });
}

const { version } = prepareClassic();
const EXPECTED = "Discovered, enables, every patch lands in the live client, starts, stops, restarts, state persists; then the plugin's own feature is observed";

async function worker(index: number) {
    const client = new DiscordClassicAdapter(`w${index}`, index);
    let previous: string | undefined;
    const open = async () => {
        previous = undefined;
        for (let attempt = 1; ; attempt++) {
            try {
                client.writeSettings({ [HARNESS_PLUGIN]: { enabled: true } });
                await client.launch();
                if (!await client.waitFor(READY, 40_000)) throw new Error("Client did not become ready");
                return;
            } catch (e) {
                await client.close();
                if (attempt === 3) throw e;
            }
        }
    };
    let active: CatalogEntry | undefined;
    try {
        await open();
        if (!args["signed-in"] && await client.evaluate("!!Vencord.Webpack.Common.UserStore?.getCurrentUser?.()"))
            throw new Error(`Test copy w${index} is signed in, so it was not used. To test in it, pass --signed-in with --only and a few plugins`);
        for (let plugin = queue.shift(); plugin; plugin = queue.shift()) {
            active = plugin;
            for (let attempt = 1; ; attempt++) {
                try {
                    const { previousDisabled, ...outcome } = await testPlugin(client, plugin, previous);
                    if (previous && previous !== HARNESS_PLUGIN && previousDisabled === false) console.log(`!! ${previous} was still running after being disabled`);
                    const verdict = judge(plugin, outcome as Outcome);
                    if (verdict.status === "FAIL" && attempt < 2) continue;
                    writeReport(plugin, verdict, { clientVersion: version, vencordRevision: revision, expected: EXPECTED, attempts: attempt, ...outcome });
                    previous = plugin.id;
                    break;
                } catch (e) {
                    // A crash or hang belongs to this plugin only: record it and continue on a fresh client.
                    const lastLogs = client.logs.slice(-5).map(l => l.text.slice(0, 200));
                    await client.close();
                    await open();
                    if (attempt < 2) continue;
                    writeReport(plugin, { status: "FAIL", reason: `Client crashed or hung twice: ${(e as Error).message}` }, { clientVersion: version, vencordRevision: revision, expected: EXPECTED, attempts: attempt, lastLogs });
                    break;
                }
            }
            active = undefined;
        }
    } catch (e) {
        // The client itself is unusable, so another worker takes over the plugin that was in progress.
        if (active) queue.push(active);
        throw e;
    } finally {
        await client.close();
    }
}

mkdirSync(REPORTS, { recursive: true });
for (let i = queue.length - 1; i >= 0; i--) {
    if (DESKTOP_TARGETS.includes(queue[i].target)) continue;
    const [plugin] = queue.splice(i, 1);
    writeReport(plugin, { status: "NOT APPLICABLE", reason: `Only built for target "${plugin.target}", so it is not part of the desktop client` }, {});
}

const before = snapshotSystemState();
backupShortcuts();
const t0 = Date.now();
const results = await Promise.allSettled(Array.from({ length: Math.min(workers, queue.length) }, (_, i) => worker(i)));
// Plugins handed back after the other workers had finished get one last client.
if (queue.length) results.push(...await Promise.allSettled([worker(workers)]));
restoreShortcuts();
for (const r of results) if (r.status === "rejected") console.error("worker failed:", r.reason);

const leaks = diffSystemState(before, snapshotSystemState());
const counts: Record<string, number> = {};
for (const w of written) counts[w.status] = (counts[w.status] ?? 0) + 1;
for (const w of written.filter(w => w.status === "FAIL" || w.status === "PASS")) console.log(`${w.status} ${w.id}: ${w.reason}`);
console.log(counts, `${((Date.now() - t0) / 1000).toFixed(0)}s`, `untested in queue: ${queue.length}`, leaks.length ? leaks : "no changes outside the test directory");
process.exitCode = leaks.length || queue.length ? 1 : 0;
