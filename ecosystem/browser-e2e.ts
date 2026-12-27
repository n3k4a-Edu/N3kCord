/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Loads the extension from release/out into an empty profile of a real browser, opens Discord signed out, and then updates it the
// way the app does. Usage: node ecosystem/browser-e2e.ts chrome|edge [picture folder]
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { unzipSync } from "fflate";
import puppeteer, { type Page } from "puppeteer-core";

import { ARABIC_PLUGINS } from "./lib/editions.ts";

const [name = "chrome", pictures] = process.argv.slice(2);
const executablePath = { chrome: join(process.env.ProgramFiles!, "Google/Chrome/Application/chrome.exe"), edge: join(process.env["ProgramFiles(x86)"]!, "Microsoft/Edge/Application/msedge.exe") }[name];
if (!executablePath) throw new Error("Choose chrome or edge");

const root = mkdtempSync(join(tmpdir(), "n3kcord-browser-"));
// Before anything reads it, so that the person's own folder is not used
process.env.VENCORD_FORK_HOME = root;
const { discard } = await import("./lib/files.ts");
const { HOME, REPO } = await import("./lib/paths.ts");
assert.equal(HOME, root);
const { extensionState, saveExtension } = await import("./lib/browser-extension.ts");

const out = join(REPO, "release/out"), { version } = JSON.parse(readFileSync(join(REPO, "release/stage/product.json"), "utf8"));
const archive = `N3kCord-Browser-${version}.zip`;
assert.ok(readdirSync(out).includes(archive), `${archive} is missing. Run node ecosystem/stage.ts`);
const files = unzipSync(readFileSync(join(out, archive)));
await saveExtension(files);
const { path } = extensionState();

const launch = (language: string) => puppeteer.launch({ executablePath, headless: true, pipe: true, enableExtensions: true, userDataDir: join(root, "profile"), args: [`--lang=${language}`, `--accept-lang=${language}`], defaultViewport: { width: 1280, height: 800 } });

async function openDiscord(page: Page) {
    const errors: string[] = [];
    page.on("console", m => { if (m.type() === "error" && /vencord|patch/i.test(m.text())) errors.push(m.text()); });
    page.on("pageerror", e => errors.push(String(e)));
    await page.goto("https://discord.com/login", { waitUntil: "domcontentloaded" });
    await page.waitForFunction("window.Vencord?.Plugins?.plugins?.ForkInfo?.started && document.querySelector('form')", { timeout: 30_000 });
    return errors;
}
const evaluate = <T>(page: Page, code: string) => page.evaluate(code) as Promise<T>;
const enabled = (page: Page, id: string) => evaluate<boolean>(page, `Vencord.Plugins.isPluginEnabled(${JSON.stringify(id)})`);

/** Discord's page may only reach other sites, such as one with a theme, while the extension's rule works. */
const OTHER_SITE = 'fetch("https://raw.githubusercontent.com/Vencord/Vencord/main/LICENSE").then(r => { if (!r.ok) throw new Error(String(r.status)); })';

let browser = await launch("en-US");
try {
    const id = await browser.installExtension(path);
    const page = await browser.newPage(), errors = await openDiscord(page);
    const plugins = await evaluate<string[]>(page, "Object.keys(Vencord.Plugins.plugins)");
    const names = ARABIC_PLUGINS.map(folder => folder.toLowerCase());
    assert.deepEqual(names.filter(n => !plugins.some(p => p.toLowerCase() === n)), []);
    assert.ok(plugins.includes("WebContextMenus") && !plugins.includes("FixSpotifyEmbeds.desktop"));
    assert.equal(await enabled(page, "ArabicUI"), false);
    assert.match(await evaluate(page, "Vencord.Plugins.plugins.Settings.getInfoRows()[0]"), /^N3kCord /);
    console.log(`ok  ${name}: ${plugins.length} plugins load on discord.com`);

    assert.ok(await evaluate(page, `fetch("chrome-extension://${id}/dist/Vencord.css").then(r => r.ok)`));
    assert.ok(await evaluate(page, `fetch("chrome-extension://${id}/vendor/monaco/index.js").then(r => r.ok)`));
    await evaluate(page, "VencordNative.quickCss.set('body { --n3k-test: 1 }')");
    await evaluate(page, OTHER_SITE);
    console.log(`ok  ${name}: styles and the QuickCSS editor's files are there`);

    // Every plugin that a person can turn on at once, to see patches that do not fit the page
    await evaluate(page, `(() => { for (const id of ${JSON.stringify(ARABIC_PLUGINS)}.map(f => Object.keys(Vencord.Plugins.plugins).find(p => p.toLowerCase() === f.toLowerCase()))) Vencord.Settings.plugins[id].enabled = true; })()`);
    await new Promise(resolve => setTimeout(resolve, 1500));
    const again = await openDiscord(page);
    assert.ok(await enabled(page, "ArabicUI") && await enabled(page, "SmoothType"));
    // Vencord starts most plugins after the sign-in, which does not happen here
    const failed = await evaluate<string[]>(page, `${JSON.stringify(ARABIC_PLUGINS)}.map(f => Object.values(Vencord.Plugins.plugins).find(p => p.name.toLowerCase() === f.toLowerCase())).filter(p => !p.started && !Vencord.Plugins.startPlugin(p)).map(p => p.name)`);
    assert.deepEqual(failed, []);
    await new Promise(resolve => setTimeout(resolve, 2500));
    const text = await evaluate<string>(page, "document.body.innerText");
    assert.match(text, /[\u0600-\u06ff]{3}/);
    if (pictures) await page.screenshot({ path: join(pictures, `browser-${name}.png`) });
    console.log(`ok  ${name}: the nine plugins from Vencord Arabic start, and Discord is in Arabic`);
    console.log(`    errors: ${JSON.stringify([...errors, ...again].slice(0, 8))}`);
    await browser.close();

    // An update replaces the folder while the browser is closed, and the settings must still be there
    const manifest = JSON.parse(Buffer.from(files["manifest.json"]).toString());
    await saveExtension({ ...files, "manifest.json": Buffer.from(JSON.stringify({ ...manifest, version: "99.0.0" })), "dist/Vencord.js": Buffer.concat([files["dist/Vencord.js"], Buffer.from("\n;window.n3kUpdated = true;")]) });
    browser = await launch("en-US");
    if (!(await browser.extensions()).size) await browser.installExtension(path);
    const later = await browser.newPage();
    await openDiscord(later);
    assert.ok(await evaluate(later, "window.n3kUpdated") && await enabled(later, "ArabicUI"));
    await evaluate(later, OTHER_SITE);
    console.log(`ok  ${name}: an updated folder is used after a restart, with the same settings`);
} finally {
    await browser.close();
    await discard(root);
}
