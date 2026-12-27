/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";

import type { CatalogEntry } from "../catalog.ts";
import { checkArabic, downloadedText, downloadText } from "../lib/arabic-source.ts";
import { extensionState, recoverExtension, removeExtension, saveExtension } from "../lib/browser-extension.ts";
import { addCustomPlugins, CUSTOM_PLUGINS, hasCustomPlugins, listCustomPlugins, removeCustomPlugin } from "../lib/custom-plugins.ts";
import { createBundle, createDistribution } from "../lib/distribution.ts";
import { type Edition, editionOf, EDITIONS, versionFor } from "../lib/editions.ts";
import { copyTree, removeTree } from "../lib/files.ts";
import { CATALOG_FILE, CLASSICS, HOME, LOGO, MANAGER_ASSETS, PRODUCT_FILE, RELEASE_BUILDS, REPO, REPORTS, SEED_REPORTS } from "../lib/paths.ts";
import { closeEngine, copyFromVencord, findPhoenixPlugins, loadCustomPhoenix, openPhoenix, phoenixState, preparePhoenixPlugins, removePhoenixPlugin, setPhoenix } from "../lib/phoenix.ts";
import { createReport } from "../lib/problem-report.ts";
import { download, hasRelease, isNewer, latestRelease } from "../lib/releases.ts";
import { restoreShortcuts } from "../lib/system-state.ts";
import { createBackup, enabledPlugins, isUserDiscordRunning, listBackups, migrationReport, restoreBackup, runningDiscords, setPlugins } from "../lib/user-settings.ts";
import { buildExtension, buildVencord, checkOfficial, currentSource, discardLeftovers, downloadOfficial, type Included } from "../lib/vencord-source.ts";

interface Product { version: string; releaseRepo: string; vencordVersion: string; vencordRevision: string; vencordDate: string; }

const LOG = join(HOME, "manager.log");
const ARABIC_USED = join(HOME, "arabic-used");
const CLOSE_DISCORD = "Quit Discord first, including its icon next to the clock. A running client would overwrite the change.";
const product: Product = JSON.parse(readFileSync(PRODUCT_FILE, "utf8"));
const included: Included = { version: product.version, vencordVersion: product.vencordVersion, revision: product.vencordRevision, date: product.vencordDate };
const catalog: CatalogEntry[] = JSON.parse(readFileSync(CATALOG_FILE, "utf8"));
const known = new Set(catalog.map(p => p.id));
const fileName = (id: string) => id.replace(/[^\w.-]/g, "_");
const distribution = createDistribution({ home: HOME, roots: Object.fromEntries(CLASSICS.map(({ id, root }) => [id, root])), isRunning: id => runningDiscords().includes(id) });

type PickFolder = (title: string) => Promise<string | null>;
let pickFolder: PickFolder | null = null;
let openFolder: Desktop["openFolder"] | null = null;
let notify: Desktop["notify"] = () => { };
let building = false;
let extensionProblem: string | null = null;

let run: { proc: ChildProcess; label: string; output: string; exitCode: number | null; } | null = null;

function log(text: string) {
    mkdirSync(HOME, { recursive: true });
    appendFileSync(LOG, `${new Date().toISOString()} ${text}\n`);
}

const currentEdition = () => editionOf(distribution.status(CLASSICS[0].id).active);

/** Adds the builds that ship with this app once. An updated app therefore brings its builds, and a later rollback is kept. */
function addBundledBuilds() {
    const edition = currentEdition(), has = (version: string) => distribution.versions().some(v => v.version === version && v.vencordRevision === product.vencordRevision);
    const missing = EDITIONS.filter(e => existsSync(join(RELEASE_BUILDS[e], "patcher.js")) && !has(versionFor(product.version, e)))
        // The one in use comes last, so that a start that was cut off is made up for by the next one
        .sort((a, b) => Number(a === edition) - Number(b === edition));
    for (const e of missing) {
        distribution.addBuild(createBundle(RELEASE_BUILDS[e], { version: versionFor(product.version, e), vencordRevision: product.vencordRevision, builtAt: new Date().toISOString() }));
    }
    if (missing.includes(edition)) distribution.activate(versionFor(product.version, edition));
    return missing.includes(edition);
}

/** Makes the build that fits the person: the one this app brought, or a new one when they have their own plugins or a newer Vencord. */
async function rebuild(edition: Edition = currentEdition()) {
    await rebuildDesktop(edition);
    if (extensionState().version) await prepareExtension(edition).catch(() => { });
}

/** Builds the extension for browsers. When that fails, the one from before stays, Discord is not affected, and the page says so. */
async function prepareExtension(edition: Edition) {
    try {
        await saveExtension(await buildExtension(included, edition));
        extensionProblem = null;
    } catch (e) {
        extensionProblem = (e as Error).message;
        log(`browser/update failed: ${extensionProblem}`);
        throw e;
    }
}

async function rebuildDesktop(edition: Edition) {
    if (!listCustomPlugins().length && !currentSource(included).downloaded && !(edition === "arabic" && downloadedText())) {
        const version = versionFor(product.version, edition);
        if (distribution.versions().some(v => v.version === version)) distribution.activate(version);
        return;
    }
    const bundle = await buildVencord(included, edition);
    distribution.addBuild(bundle);
    distribution.activate(bundle.manifest.version);
}

async function exclusively<T>(work: () => Promise<T>) {
    if (building) throw new Error("A build is already running");
    building = true;
    try {
        return await work();
    } finally {
        building = false;
    }
}

/** Changes the custom plugins and builds. If the build fails, the plugins are put back as they were. */
const changeCustom = <T>(change: () => T) => exclusively(async () => {
    const previous = `${CUSTOM_PLUGINS}.previous`;
    removeTree(previous);
    if (existsSync(CUSTOM_PLUGINS)) copyTree(CUSTOM_PLUGINS, previous);
    try {
        const result = change();
        await rebuild();
        return result;
    } catch (e) {
        removeTree(CUSTOM_PLUGINS);
        if (existsSync(previous)) renameSync(previous, CUSTOM_PLUGINS);
        throw e;
    } finally {
        removeTree(previous);
    }
});

/** Installs official Vencord alone, or together with the plugins from Vencord Arabic. Every Discord loads the same build. */
const changeEdition = (edition: Edition) => exclusively(async () => {
    if (!EDITIONS.includes(edition)) throw new Error("Unknown edition");
    requireClosed();
    await rebuild(edition);
    if (edition === "arabic") turnOnArabic();
});

/** Only the first time, as the person may turn it off later. Vencord's settings do not tell, because it also stores what is off by default. */
function turnOnArabic() {
    if (existsSync(ARABIC_USED)) return;
    // Someone may have opened it while Vencord was built
    requireClosed();
    setPlugins({ ArabicUI: true });
    writeFileSync(ARABIC_USED, "");
}

async function choose(title: string, given: unknown) {
    if (typeof given === "string" && given) return given;
    if (!pickFolder) throw new Error("Choosing a folder needs the desktop app");
    return pickFolder(title);
}

function state() {
    const enabled = enabledPlugins();
    const { vencordVersion, revision } = currentSource(included), running = runningDiscords();
    const none = { status: "NOT TESTED", reason: "No test has been run" };
    return {
        product, edition: currentEdition(),
        vencord: { version: vencordVersion, revision },
        versions: distribution.versions(),
        // The ones for testers only when they are there
        classics: CLASSICS.map(({ id, name, root }) => ({ id, name, ...distribution.status(id), path: root, running: running.includes(id) })).filter(({ id, discordVersion }) => id === "classic" || discordVersion),
        phoenix: phoenixState(), browser: { ...extensionState(), problem: extensionProblem }, backups: listBackups(),
        custom: listCustomPlugins().map(p => ({ ...p, enabled: !!enabled[p.name] })), building,
        plugins: catalog.map(p => {
            const file = join(REPORTS, `${fileName(p.id)}.json`);
            const report = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
            return { ...p, enabled: p.required || (enabled[p.id] ?? p.enabledByDefault), classicResult: report?.classic ?? none };
        }),
        run: run && { label: run.label, output: run.output, exitCode: run.exitCode }
    };
}

function problemReport() {
    const { version, plugins } = phoenixState(), { vencordVersion, revision } = currentSource(included), custom = listCustomPlugins(), own = plugins.filter(({ file }) => file);
    const mods = { none: "without a mod", ours: "with N3kCord", other: "with another mod" };
    const classics = CLASSICS.map(({ id, name }) => ({ name, ...distribution.status(id) })).filter(({ discordVersion }) => discordVersion);
    return createReport({
        versions: {
            N3kCord: product.version, Vencord: `${vencordVersion} at ${revision?.slice(0, 9)}${currentEdition() === "arabic" ? ", with Vencord Arabic" : ""}`,
            ...Object.fromEntries(classics.map(({ name, discordVersion, injection }) => [name, `${discordVersion}, ${mods[injection.kind]}`])),
            "Discord Phoenix": version ?? "not on this computer"
        },
        phoenixPlugins: plugins.filter(({ enabled }) => enabled).map(({ name }) => name),
        knownPlugins: plugins.filter(({ file }) => !file).map(({ name }) => name),
        ownNames: [...custom.flatMap(({ name, folder }) => [name, folder]), ...own.flatMap(({ name, file }) => [name, file!.replace(/\.\w+$/, "")])],
        ownCount: new Set([...custom, ...own].map(({ name }) => name)).size,
        log: readLog()
    });
}

const readLog = () => existsSync(LOG) ? readFileSync(LOG, "utf8").slice(-50_000) : "";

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

const appRelease = () => latestRelease(product.releaseRepo, /^N3kCordManager-Setup-.+\.exe$/);

const officialPlugins = () => join(currentSource(included).dir, "src/plugins");

async function checkUpdates() {
    // Separate tracks: Vencord from its official repository, Vencord Arabic from its own, this app from its own releases.
    const [vencord, arabic, release] = await Promise.all([
        checkOfficial(currentSource(included).revision),
        // Their repository must not be able to stop the other updates
        currentEdition() === "arabic" ? checkArabic(officialPlugins()).then(({ changed, added, text }) => ({ changed, added, hasText: !!text }), e => ({ error: e.message as string })) : null,
        hasRelease(product.releaseRepo).then(exists => exists ? appRelease() : null)
    ]);
    return { vencord, arabic, app: { current: product.version, release: release && { tag: release.tag, notes: release.notes, isNew: isNewer(release.tag, product.version) } } };
}

const updateVencord = () => exclusively(async () => {
    const { latest } = await checkOfficial(currentSource(included).revision);
    if (!latest) throw new Error("You already have the latest Vencord");
    await downloadOfficial(latest, () => rebuild());
    return { version: distribution.status(CLASSICS[0].id).active };
});

const updateArabic = () => exclusively(async () => {
    if (currentEdition() !== "arabic") throw new Error("Vencord Arabic is not selected");
    const { text } = await checkArabic(officialPlugins());
    if (!text) throw new Error("You already have the latest Arabic text");
    await downloadText(text, () => rebuild());
    return { version: distribution.status(CLASSICS[0].id).active };
});

/** Downloads the new setup, checks it and opens it. The person's settings and own plugins are kept. */
async function updateApp() {
    const release = await appRelease(), data = await download(release), dir = join(HOME, "downloads"), file = join(dir, fileName(release.name));
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, data);
    spawn(file, [], { detached: true, stdio: "ignore" }).unref();
    return { tag: release.tag };
}

const actions: Record<string, (input: any) => unknown> = {
    "GET /api/state": state,
    "GET /api/migration": () => migrationReport(catalog),
    "GET /api/updates": checkUpdates,
    "GET /api/logs": () => ({ text: readLog() }),
    "GET /api/report": () => ({ text: problemReport() }),
    "POST /api/classic/install": ({ id }) => { distribution.install(String(id)); return {}; },
    "POST /api/classic/uninstall": ({ id }) => { distribution.uninstall(String(id)); return {}; },
    "POST /api/classic/open": ({ id }) => {
        const { root, exe } = CLASSICS.find(classic => classic.id === id) ?? CLASSICS[0];
        // Older installs only have Discord's updater in this place
        const starter = [`${exe}.exe`, "Update.exe"].map(file => join(root, file)).find(existsSync);
        if (!starter) throw new Error("This Discord is not installed");
        spawn(starter, ["--processStart", `${exe}.exe`], { detached: true, stdio: "ignore" }).unref();
        return {};
    },
    "POST /api/browser/prepare": () => exclusively(async () => { await prepareExtension(currentEdition()); return {}; }),
    "POST /api/browser/open": async () => {
        const { version, path } = extensionState();
        if (!version || !openFolder) throw new Error("Prepare the extension first");
        await openFolder(path);
        return {};
    },
    "POST /api/browser/remove": () => exclusively(async () => { removeExtension(); extensionProblem = null; return {}; }),
    "POST /api/phoenix/open": async () => { await openPhoenix(notify, log); return {}; },
    "POST /api/phoenix/set": ({ name, key, value }) => { setPhoenix(String(name), String(key), value); return {}; },
    "POST /api/phoenix/copy": () => copyFromVencord(enabledPlugins()),
    "POST /api/phoenix/remove": async ({ file }) => { await removePhoenixPlugin(String(file), log); return {}; },
    "POST /api/custom/add": async ({ path }) => {
        const source = await choose("Choose a plugin folder, or a folder of plugins", path);
        if (!source) return { added: [], phoenix: [] };
        const files = findPhoenixPlugins(source), hasClassic = hasCustomPlugins(source);
        // Before anything changes, as both belong together
        const addPhoenix = files.length ? await preparePhoenixPlugins(files) : null;
        const added = hasClassic || !addPhoenix ? await changeCustom(() => addCustomPlugins(source)) : [];
        return { added, phoenix: await addPhoenix?.(log) ?? [] };
    },
    "POST /api/custom/remove": async ({ folder }) => { await changeCustom(() => removeCustomPlugin(String(folder))); return {}; },
    "POST /api/plugins": ({ id, enabled }) => {
        const plugin = catalog.find(p => p.id === id) ?? listCustomPlugins().filter(p => p.name === id).map(p => ({ id: p.name, required: false }))[0];
        if (!plugin || typeof enabled !== "boolean") throw new Error("Unknown plugin");
        if (plugin.required) throw new Error("Vencord needs this plugin, so it cannot be turned off");
        requireClosed();
        setPlugins({ [plugin.id]: enabled });
        return {};
    },
    "POST /api/edition": async ({ edition }) => { await changeEdition(edition); return {}; },
    "POST /api/activate": ({ version }) => {
        if (editionOf(String(version)) === "arabic") turnOnArabic();
        distribution.activate(String(version));
        return {};
    },
    "POST /api/update/vencord": updateVencord,
    "POST /api/update/arabic": updateArabic,
    "POST /api/update/app": updateApp,
    "POST /api/test": ({ plugins }) => { startCampaign(plugins); return {}; },
    "POST /api/backup": () => ({ name: createBackup() }),
    "POST /api/restore": ({ name }) => { requireClosed(); return { safety: restoreBackup(String(name)) }; }
};

async function readBody(req: IncomingMessage) {
    let text = "";
    for await (const chunk of req) if ((text += chunk).length > 100_000) throw new Error("Request too large");
    return text ? JSON.parse(text) : {};
}

/** What only the desktop window can do. */
export interface Desktop { pickFolder: PickFolder; openFolder(path: string): Promise<void>; notify(title: string, body: string): void; }

/** Starts the manager on a free local port and returns the address to open. */
export async function startManager(port = 0, desktop: Desktop | null = null) {
    pickFolder = desktop?.pickFolder ?? null;
    openFolder = desktop?.openFolder ?? null;
    notify = desktop?.notify ?? (() => { });
    mkdirSync(HOME, { recursive: true });
    if (SEED_REPORTS && !existsSync(REPORTS)) copyTree(SEED_REPORTS, REPORTS);
    await discardLeftovers();
    await recoverExtension().catch(e => log(`browser/update failed: ${e.message}`));
    if (addBundledBuilds()) exclusively(() => rebuild()).then(() => log("build ok"), e => log(`build failed: ${e.message}`));
    await loadCustomPhoenix(log);
    // A test run that was cut off can leave a Discord shortcut pointing at the test copy.
    restoreShortcuts();

    const token = randomBytes(24).toString("hex");
    const assets: Record<string, string> = { "/": "text/html", "/app.js": "text/javascript", "/style.css": "text/css", "/logo.svg": "image/svg+xml" };
    let host = "";

    const server = createServer(async (req, res) => {
        const send = (code: number, type: string, data: string | Buffer) => {
            res.writeHead(code, {
                "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
                "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'"
            });
            res.end(data);
        };

        // Other websites must not reach this server through DNS rebinding or cross-site requests.
        if (req.headers.host !== host) return send(403, "text/plain", "Forbidden");
        const pathname = URL.parse(req.url ?? "/", "http://localhost")?.pathname;
        if (!pathname) return send(404, "text/plain", "Not found");
        if (assets[pathname]) return send(200, `${assets[pathname]}; charset=utf-8`, readFileSync(pathname === "/logo.svg" ? LOGO : join(MANAGER_ASSETS, pathname === "/" ? "index.html" : pathname)));
        if (pathname.startsWith("/assets/")) {
            const file = join(MANAGER_ASSETS, "assets", fileName(pathname.slice(8))), type = ({ svg: "image/svg+xml", png: "image/png", ttf: "font/ttf" } as Record<string, string>)[pathname.split(".").at(-1)!];
            return type && existsSync(file) ? send(200, type, readFileSync(file)) : send(404, "text/plain", "Not found");
        }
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
    return { url: `http://${host}/#${token}`, isPhoenixRunning: () => phoenixState().running, close: () => {
        closeEngine();
        if (run?.proc.pid && run.exitCode === null) {
            spawnSync("taskkill", ["/pid", String(run.proc.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
            restoreShortcuts();
        }
        server.close();
    } };
}
