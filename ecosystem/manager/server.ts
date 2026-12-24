/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";

import type { CatalogEntry } from "../catalog.ts";
import { type Bundle, createBundle, createDistribution } from "../lib/distribution.ts";
import { CATALOG_FILE, DISCORD_ROOT, HOME, MANAGER_ASSETS, PRODUCT_FILE, RELEASE_BUILD, REPO, REPORTS, SEED_REPORTS } from "../lib/paths.ts";
import { findPhoecord, importVencordSettings, installPhoecord, latestPhoecord, launchPhoenix } from "../lib/phoecord.ts";
import { download, getJson, hasRelease, latestRelease } from "../lib/releases.ts";
import { restoreShortcuts } from "../lib/system-state.ts";
import { createBackup, enabledPlugins, isUserDiscordRunning, listBackups, migrationReport, restoreBackup, setPlugins } from "../lib/user-settings.ts";

interface Product { version: string; releaseRepo: string; vencordVersion: string; vencordRevision: string; }

const LOG = join(HOME, "manager.log");
const CLOSE_DISCORD = "Quit Discord first, including its icon next to the clock. A running client would overwrite the change.";
const product: Product = JSON.parse(readFileSync(PRODUCT_FILE, "utf8"));
const catalog: CatalogEntry[] = JSON.parse(readFileSync(CATALOG_FILE, "utf8"));
const known = new Set(catalog.map(p => p.id));
const fileName = (id: string) => id.replace(/[^\w.-]/g, "_");
const distribution = createDistribution({ home: HOME, discordRoot: DISCORD_ROOT, isRunning: isUserDiscordRunning });

let run: { proc: ChildProcess; label: string; output: string; exitCode: number | null; } | null = null;

function log(text: string) {
    mkdirSync(HOME, { recursive: true });
    appendFileSync(LOG, `${new Date().toISOString()} ${text}\n`);
}

function phoenixVersion() {
    if (!existsSync(DISCORD_ROOT)) return null;
    return readdirSync(DISCORD_ROOT).filter(d => d.startsWith("phoenix-")).sort((a, b) => a.localeCompare(b, "en", { numeric: true })).at(-1)?.slice(8) ?? null;
}

/** Adds the build that ships with this app once. An updated app therefore brings its build, and a later rollback is kept. */
function addBundledBuild() {
    if (!existsSync(join(RELEASE_BUILD, "patcher.js"))) return;
    if (distribution.versions().some(v => v.version === product.version && v.vencordRevision === product.vencordRevision)) return;
    distribution.addBuild(createBundle(RELEASE_BUILD, { version: product.version, vencordRevision: product.vencordRevision, builtAt: new Date().toISOString() }));
    distribution.activate(product.version);
}

function state() {
    const enabled = enabledPlugins();
    const none = { status: "NOT TESTED", reason: "No test has been run" };
    return {
        product, versions: distribution.versions(), classic: { ...distribution.status(), running: isUserDiscordRunning() },
        phoenix: { version: phoenixVersion(), phoecord: findPhoecord() }, backups: listBackups(),
        plugins: catalog.map(p => {
            const file = join(REPORTS, `${fileName(p.id)}.json`);
            const report = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
            return { ...p, enabled: p.required || (enabled[p.id] ?? p.enabledByDefault), classicResult: report?.classic ?? none, phoenixResult: report?.phoenix ?? none };
        }),
        run: run && { label: run.label, output: run.output, exitCode: run.exitCode }
    };
}

function startCampaign(ids: unknown) {
    if (run && run.exitCode === null) throw new Error("A test run is already in progress");
    if (ids !== "all" && ids !== "failed" && !(Array.isArray(ids) && ids.length && ids.every(id => known.has(id)))) throw new Error("Choose at least one known plugin");
    const args = ids === "all" ? [] : ids === "failed" ? ["--retry-failed"] : ["--only", (ids as string[]).join(",")];
    const script = process.env.VENCORD_FORK_RES ? join(REPO, "campaign.mjs") : join(REPO, "ecosystem/campaign.ts");
    const proc = spawn(process.execPath, [script, "--workers", "6", ...args], { cwd: HOME, windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } });
    const label = ids === "all" ? "All plugins" : ids === "failed" ? "Failed plugins" : (ids as string[]).join(", ");
    const current = run = { proc, label, output: "", exitCode: null as number | null };
    const append = (chunk: Buffer) => { current.output = (current.output + chunk).slice(-20_000); };
    proc.stdout.on("data", append);
    proc.stderr.on("data", append);
    proc.on("error", e => { current.output += e.message; current.exitCode = 1; });
    proc.on("exit", code => { current.exitCode = code ?? 1; });
}

function requireClosed() {
    if (isUserDiscordRunning()) throw new Error(CLOSE_DISCORD);
}

async function checkUpdates() {
    // Two separate tracks: Classic follows official Vencord, Phoenix follows PhoeCord.
    const [upstream, phoecord] = await Promise.all([
        getJson(`https://api.github.com/repos/Vencord/Vencord/compare/${product.vencordRevision}...main`)
            .then(d => ({ count: d.total_commits as number, commits: d.commits.slice(-50).reverse().map((c: any) => c.commit.message.split("\n")[0]) as string[] })),
        latestPhoecord().then(r => ({ latest: r.tag.replace(/^v/, ""), installed: findPhoecord()?.version ?? null }))
    ]);
    const release = product.releaseRepo && await hasRelease(product.releaseRepo) ? await latestRelease(product.releaseRepo, /^vencord-build\.json$/) : null;
    return { upstream, phoecord, release: release && { tag: release.tag, notes: release.notes, isNew: !distribution.versions().some(v => `v${v.version}` === release.tag) } };
}

async function update() {
    if (!product.releaseRepo) throw new Error("This build has no release source yet");
    const bundle: Bundle = JSON.parse((await download(await latestRelease(product.releaseRepo, /^vencord-build\.json$/))).toString("utf8"));
    distribution.addBuild(bundle);
    distribution.activate(bundle.manifest.version);
    return { version: bundle.manifest.version };
}

const actions: Record<string, (input: any) => unknown> = {
    "GET /api/state": state,
    "GET /api/migration": () => migrationReport(catalog),
    "GET /api/updates": checkUpdates,
    "GET /api/logs": () => ({ text: existsSync(LOG) ? readFileSync(LOG, "utf8").slice(-50_000) : "" }),
    "GET /api/phoecord": async () => { const { tag, name, size } = await latestPhoecord(); return { tag, name, size }; },
    "POST /api/classic/install": () => { distribution.install(); return {}; },
    "POST /api/classic/uninstall": () => { distribution.uninstall(); return {}; },
    "POST /api/classic/open": () => {
        const exe = join(DISCORD_ROOT, "Discord.exe");
        if (!existsSync(exe)) throw new Error("Discord Classic is not installed");
        spawn(exe, ["--processStart", "Discord.exe"], { detached: true, stdio: "ignore" }).unref();
        return {};
    },
    "POST /api/phoenix/install": async () => ({ tag: await installPhoecord() }),
    "POST /api/phoenix/open": () => { launchPhoenix(); return {}; },
    "POST /api/phoenix/import": async () => ({ output: await importVencordSettings() }),
    "POST /api/plugins": ({ id, enabled }) => {
        const plugin = catalog.find(p => p.id === id);
        if (!plugin || typeof enabled !== "boolean") throw new Error("Unknown plugin");
        if (plugin.required) throw new Error("Vencord needs this plugin, so it cannot be turned off");
        requireClosed();
        setPlugins({ [plugin.id]: enabled });
        return {};
    },
    "POST /api/activate": ({ version }) => { distribution.activate(String(version)); return {}; },
    "POST /api/update": update,
    "POST /api/test": ({ plugins }) => { startCampaign(plugins); return {}; },
    "POST /api/backup": () => ({ name: createBackup() }),
    "POST /api/restore": ({ name }) => { requireClosed(); return { safety: restoreBackup(String(name)) }; }
};

async function readBody(req: IncomingMessage) {
    let text = "";
    for await (const chunk of req) if ((text += chunk).length > 100_000) throw new Error("Request too large");
    return text ? JSON.parse(text) : {};
}

/** Starts the manager on a free local port and returns the address to open. */
export async function startManager(port = 0) {
    mkdirSync(HOME, { recursive: true });
    if (SEED_REPORTS && !existsSync(REPORTS)) cpSync(SEED_REPORTS, REPORTS, { recursive: true });
    addBundledBuild();
    // A test run that was cut off can leave a Discord shortcut pointing at the test copy.
    restoreShortcuts();

    const token = randomBytes(24).toString("hex");
    const assets: Record<string, string> = { "/": "text/html", "/app.js": "text/javascript", "/style.css": "text/css" };
    let host = "";

    const server = createServer(async (req, res) => {
        const send = (code: number, type: string, data: string | Buffer) => {
            res.writeHead(code, {
                "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
                "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'"
            });
            res.end(data);
        };
        const { pathname } = new URL(req.url ?? "/", "http://localhost");

        // Other websites must not reach this server through DNS rebinding or cross-site requests.
        if (req.headers.host !== host) return send(403, "text/plain", "Forbidden");
        if (assets[pathname]) return send(200, `${assets[pathname]}; charset=utf-8`, readFileSync(join(MANAGER_ASSETS, pathname === "/" ? "index.html" : pathname)));
        if (pathname.startsWith("/screenshots/")) {
            const file = join(REPORTS, "screenshots", fileName(pathname.slice(13)));
            return existsSync(file) ? send(200, "image/png", readFileSync(file)) : send(404, "text/plain", "Not found");
        }

        if (req.headers["x-manager-token"] !== token) return send(403, "application/json", '{"error":"Open the manager from the link it printed"}');
        const name = `${req.method} ${pathname}`, action = actions[name];
        if (!action) return send(404, "application/json", '{"error":"Not found"}');
        try {
            const result = await action(req.method === "POST" ? await readBody(req) : {});
            if (req.method === "POST") log(`${pathname.slice(5)} ok`);
            send(200, "application/json", JSON.stringify(result));
        } catch (e) {
            log(`${pathname.slice(5)} failed: ${(e as Error).message}`);
            send(400, "application/json", JSON.stringify({ error: (e as Error).message }));
        }
    });

    await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, "127.0.0.1", resolve);
    });
    host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
    return { url: `http://${host}/#${token}`, close: () => {
        if (run?.proc.pid && run.exitCode === null) {
            spawnSync("taskkill", ["/pid", String(run.proc.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
            restoreShortcuts();
        }
        server.close();
    } };
}
