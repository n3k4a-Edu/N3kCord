/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { test } from "node:test";

import puppeteer from "puppeteer-core";

import { REPO } from "./lib/paths.ts";

const EDGE = join(process.env["ProgramFiles(x86)"] ?? "", String.raw`Microsoft\Edge\Application\msedge.exe`);
const FILES: Record<string, string> = { "/": "index.html", "/app.js": "app.js", "/style.css": "style.css" };
const TYPES: Record<string, string> = { html: "text/html", js: "text/javascript", css: "text/css" };

const setting = (key: string) => ({ key, type: "string", description: `The ${key}`, default: "", value: "" });
const plugin = { name: "<b>Music</b>", description: "<img src=x>", automatic: "Does <i>it</i>", vencord: null, enabled: true, group: "Your status", commands: [], file: null, settings: [setting("name"), setting("key")] };
const classic = { id: "WhoReacted", description: "Shows who reacted", target: "all", authors: [], dependencies: [], origin: "vencord", classicResult: { status: "NOT TESTED" }, phoenix: { classification: "" } };
const state = {
    plugins: [classic], custom: [], versions: [], backups: [], run: null, building: false, product: { version: "1" }, vencord: { version: "1", revision: "123456789" },
    classics: [{ id: "classic", name: "Discord Classic", injection: { kind: "none" }, discordVersion: null, active: null, path: "", running: false }, { id: "ptb", name: "Discord PTB", injection: { kind: "ours" }, discordVersion: "1.0.1", active: "1", path: "", running: false }], browser: { version: null, problem: null, edition: "vencord", path: "C:\\made\\here" }, phoenix: { version: "1", running: false, groups: ["Your status"], plugins: [plugin] }
};

test("the page marks plugins, asks before adding one, and keeps what is typed while another setting is saved", { skip: !existsSync(EDGE) && "needs Microsoft Edge" }, async t => {
    const saved: unknown[] = [];
    const server = createServer(async (request, response) => {
        const { pathname } = new URL(request.url!, "http://localhost"), file = FILES[pathname];
        if (file) return void response.writeHead(200, { "content-type": TYPES[file.split(".")[1]] }).end(readFileSync(join(REPO, "ecosystem/manager", file)));
        if (!pathname.startsWith("/api/")) return void response.writeHead(404).end();
        if (request.method === "POST") {
            const body = JSON.parse(Buffer.concat(await request.toArray()).toString());
            saved.push(body);
            const changed = plugin.settings.find(({ key }) => key === body.key);
            if (changed) changed.value = body.value;
        }
        setTimeout(() => response.end(JSON.stringify(pathname === "/api/report" ? { text: "N3kCord: 1\n<b>log</b>" } : state)), 50);
    });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const browser = await puppeteer.launch({ executablePath: EDGE, headless: true });
    t.after(async () => {
        await browser.close();
        server.closeAllConnections();
        server.close();
    });

    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}/#phoenix`);
    await page.waitForSelector("#phoenix-plugins summary");
    assert.equal(await page.$("#phoenix-plugins b, #phoenix-plugins i, #phoenix-plugins img"), null, "a text was read as HTML");
    assert.match(await page.$eval("#phoenix-plugins li", row => row.textContent!), /Acts on its own: Does <i>it<\/i>/);
    assert.match(await page.$eval("[data-page=plugins] tbody", list => list.textContent!), /Asks Discord by itself/);
    const asked = new Promise<string>(resolve => page.once("dialog", dialog => { resolve(dialog.message()); void dialog.dismiss(); }));
    await page.$eval("#add-custom", button => (button as HTMLButtonElement).click());
    assert.match(await asked, /people you trust/);
    // The page is drawn again after that
    await page.waitForNetworkIdle({ idleTime: 200 });
    assert.deepEqual(saved, []);
    for (const summary of await page.$$("#phoenix-plugins summary")) await summary.click();
    const [name] = await page.$$("#phoenix-plugins .setting input");
    await name.click();
    await page.keyboard.type("ann");
    await page.keyboard.press("Tab");
    await page.keyboard.type("secret", { delay: 100 });
    // Coming back from another program asks for everything again
    await page.evaluate("dispatchEvent(new Event('focus'))");
    await new Promise(resolve => setTimeout(resolve, 300));
    await page.keyboard.type("!");
    await page.keyboard.press("Tab");
    await page.waitForNetworkIdle({ idleTime: 200 });
    assert.deepEqual(saved, [{ name: plugin.name, key: "name", value: "ann" }, { name: plugin.name, key: "key", value: "secret!" }]);
    assert.deepEqual(await page.$$eval("#phoenix-plugins .setting input", inputs => inputs.map(input => input.value)), ["ann", "secret!"]);

    // The buttons are for the Discord that is chosen
    await page.evaluate("location.hash = ''");
    const buttons = () => page.$$eval("[data-client=classic] button", all => all.map(button => [button.id, !button.hidden && !button.disabled]));
    await page.$eval("#installs input[value=classic]", input => (input as HTMLInputElement).click());
    assert.deepEqual(await buttons(), [["install", false], ["open-classic", false], ["uninstall", false]]);
    await page.$eval("#installs input[value=ptb]", input => (input as HTMLInputElement).click());
    assert.deepEqual(await buttons(), [["install", false], ["open-classic", true], ["uninstall", true]]);
    saved.length = 0;
    await page.$eval("#uninstall", button => (button as HTMLButtonElement).click());
    await page.waitForNetworkIdle({ idleTime: 200 });
    assert.deepEqual(saved, [{ id: "ptb" }]);

    // Nothing is sent, and what is copied is what the person sees
    saved.length = 0;
    await page.evaluate("location.hash = 'logs'; window.copied = []; document.execCommand = () => { copied.push(getSelection().toString() || document.activeElement.value); return true; }");
    await page.$eval("#report", button => (button as HTMLButtonElement).click());
    await page.waitForSelector("#report-text", { visible: true });
    await page.waitForNetworkIdle({ idleTime: 200 });
    await page.keyboard.type("Mine. ");
    await page.$eval("#copy-report", button => (button as HTMLButtonElement).click());
    await page.waitForFunction("document.querySelector('#message').textContent.startsWith('Copied')");
    assert.match(String(await page.evaluate("copied.join()")), /Mine\. /);
    assert.match(String(await page.evaluate("copied.join()")), /<b>log<\/b>/);
    assert.deepEqual(saved, []);
});
