/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { request } from "node:http";
import { afterEach, mock, test } from "node:test";

import { runPlugins } from "../engine/testing.ts";
import type { PhoenixPlugin } from "../engine/types.ts";
import moreQuickReactions from "./moreQuickReactions.ts";
import noMaskedUrlPaste from "./noMaskedUrlPaste.ts";
import { windows } from "./shared/keys.ts";
import { browser } from "./shared/pages.ts";
import { WINDOW_CODE } from "./shared/window.ts";
import shikiCodeblocks from "./shikiCodeblocks.ts";
import voiceChatDoubleClick from "./voiceChatDoubleClick.ts";

const id = (n: number) => String(300_000_000_000_000_000n + BigInt(n));
const ME = id(1), ANN = id(2), GUILD = id(10), CHANNEL = id(20), VOICE = id(21), MESSAGE = id(30);
const AT = { channel: CHANNEL, replyTo: MESSAGE };

function start(plugin: PhoenixPlugin<any>, settings = {}) {
    const t = runPlugins([plugin], { [plugin.name]: settings });
    t.dispatch("READY", {
        v: 9, user: { id: ME, username: "me" }, session_id: "s",
        guilds: [{ id: GUILD, properties: { name: "Quiet", owner_id: ANN }, roles: [], channels: [{ id: CHANNEL, type: 0, name: "general" }, { id: VOICE, type: 2, name: "Voice" }] }]
    });
    return t;
}
function useWindow() {
    const told: string[] = [];
    mock.method(windows, "run", () => ({ say: (line: string) => void told.push(line), stop() { } }));
    return told;
}
const says = async (t: ReturnType<typeof start>, text: string, at: Parameters<typeof t.command>[1] = AT) => (await t.command(text, at))!.content;

afterEach(() => mock.restoreAll());

test("the program for Phoenix's window builds, and has no backslash that C# reads as something else", { skip: process.platform !== "win32" }, () => {
    // "\\b" is a backspace there, and only @"\\b" is the end of a word
    const strings = WINDOW_CODE.match(/@"[^"]*"|"(?:\\.|[^"\\])*"/g)!.filter(text => !text.startsWith("@"));
    assert.deepEqual(strings.filter(text => /\\[^\\tnr"]/.test(text.replaceAll("\\\\", ""))), []);
    const { stdout, stderr } = spawnSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", "$ErrorActionPreference = 'Stop'; Add-Type -ReferencedAssemblies System.Drawing, System.Windows.Forms, System.Core, UIAutomationClient, UIAutomationTypes, WindowsBase -TypeDefinition $env:N3KCORD_CODE; 'built'"], { env: { ...process.env, N3KCORD_CODE: WINDOW_CODE }, encoding: "utf8" });
    assert.equal(stdout.trim(), "built", stderr);
});

test("NoMaskedUrlPaste only runs its part of the program while it is on", () => {
    const told = useWindow(), t = start(noMaskedUrlPaste);
    assert.equal(told.at(-1), "on\tpaste");
    t.set("enabled", false);
    assert.equal(told.at(-1), "on");
});

test("VoiceChatDoubleClick tells the program the channel that one click still opens", () => {
    const told = useWindow(), t = start(voiceChatDoubleClick), joined = () => told.findLast(line => line.startsWith("joined"));
    const state = (more: object) => t.dispatch("VOICE_STATE_UPDATE", { user_id: ME, session_id: "s", guild_id: GUILD, channel_id: VOICE, ...more });
    assert.ok(told.includes("on\tjoins"));
    state({ user_id: ANN });
    assert.equal(joined(), undefined);
    state({});
    assert.equal(joined(), "joined\tVoice");
    // Another device took the call
    state({ session_id: "phone" });
    assert.equal(joined(), "joined\t");
    state({});
    state({ channel_id: null });
    assert.equal(joined(), "joined\t");
    state({});
    t.set("enabled", false);
    assert.equal(joined(), "joined\t");
    // One click on the other one would join it
    t.set("enabled", true);
    t.dispatch("CHANNEL_CREATE", { id: id(22), guild_id: GUILD, type: 2, name: "voice" });
    state({});
    assert.equal(joined(), "joined\t");
    t.set("enabled", false);
});

test("MoreQuickReactions adds emojis and those of the list, each once", async () => {
    const t = start(moreQuickReactions, { reactions: "👍 <:cat:300000000000000040>" });
    const at = (emoji: string) => `PUT /channels/${CHANNEL}/messages/${MESSAGE}/reactions/${encodeURIComponent(emoji)}/@me?type=0`;
    for (const emoji of ["👍", "🔥", "❤️", "1️⃣", "cat:300000000000000040"]) t.answers[at(emoji)] = null;
    assert.equal(await says(t, ".react"), "**1** 👍  **2** <:cat:300000000000000040>");
    assert.equal(await says(t, ".react 🔥❤️ 2 1 👍 1️⃣"), "Added 🔥 ❤️ <:cat:300000000000000040> 👍 1️⃣");
    assert.deepEqual(t.calls.map(({ call }) => call), ["🔥", "❤️", "cat:300000000000000040", "👍", "1️⃣"].map(at));
});

test("MoreQuickReactions knows letters, flags and skin tones", async () => {
    const t = start(moreQuickReactions, { reactions: "🇴 👍" });
    assert.equal(await says(t, ".react"), "**1** 🇴  **2** 👍");
    for (const emoji of ["🇴", "🇰", "🇬🇧", "👍🏽"]) t.answers[`PUT /channels/${CHANNEL}/messages/${MESSAGE}/reactions/${encodeURIComponent(emoji)}/@me?type=0`] = null;
    assert.equal(await says(t, ".react 🇴 🇰 🇬🇧👍🏽"), "Added 🇴 🇰 🇬🇧 👍🏽");
});

test("MoreQuickReactions sends nothing for what it does not understand, and stops when Discord refuses", async () => {
    const t = start(moreQuickReactions, { reactions: "👍" });
    assert.match(await says(t, ".react hello"), /\.react/);
    assert.match(await says(t, ".react 2"), /has 1 emojis/);
    assert.match(await says(t, ".react 👍🔥🎉👀😂😢"), /more than 5/);
    assert.match(await says(t, ".react 👍", { channel: CHANNEL }), /Reply to a message/);
    assert.equal(t.calls.length, 0);
    assert.match(await says(t, ".react 👍 🔥"), /^👍 was not added\. Discord refused this/);
    assert.equal(t.calls.length, 1);
});

/** A small theme and language in place of those on jsDelivr. */
function useFiles(theme: object = {}) {
    const asked: string[] = [];
    mock.method(globalThis, "fetch", async (url: string) => {
        asked.push(url);
        const file = url.endsWith("grammars.json") ? [{ name: "small", displayName: "Small", scopeName: "source.small", aliases: ["sm"] }]
            : url.endsWith("grammars/small.json") ? { scopeName: "source.small", patterns: [{ match: "let", name: "keyword.small" }] }
            : url.endsWith("missing.json") ? null
            : { name: url, type: "dark", colors: { "editor.background": "#101010", "editor.foreground": "#eeeeee" }, tokenColors: [{ scope: "keyword", settings: { foreground: "#ff0000", fontStyle: "bold" } }], ...theme };
        return Response.json(file, { status: file ? 200 : 404 });
    });
    return asked;
}
function useBrowser() {
    const opened: string[] = [];
    mock.method(browser, "open", (url: string) => void opened.push(url));
    return opened;
}
const load = (url: string) => new Promise<string>((resolve, reject) => void request(url, async response => {
    let text = "";
    for await (const part of response) text += part;
    resolve(text);
}).on("error", reject).end());
const withText = (t: ReturnType<typeof start>, content: string) => { t.answers[`GET /channels/${CHANNEL}/messages?limit=1&around=${MESSAGE}`] = [{ id: MESSAGE, content }]; };

test("ShikiCodeblocks shows every code block of a message with its colors", async () => {
    const asked = useFiles(), opened = useBrowser(), t = start(shikiCodeblocks);
    withText(t, "look ```sm\nlet <b>\n\tlet``` and ```other\n<script>``` and `let`");
    assert.match(await says(t, ".code"), /opens/);
    const page = await load(opened[0]);
    assert.match(page, /<h1>Small<\/h1>.*background:#101010.*<span style="color:#FF0000;font-weight:700">let<\/span><span style="color:#EEEEEE"> &#60;b&#62;<\/span><\/span>\n<span class="line"><span style="color:#EEEEEE">\t<\/span>/i);
    assert.match(page, /<h1>other<\/h1>.*&#60;script&#62;/);
    assert.equal(page.match(/<section>/g)!.length, 2);
    // jsDelivr is not told what the code or an unknown language is
    assert.ok(asked.every(url => /^https:\/\/cdn\.jsdelivr\.net\/gh\/[^?]+\.json$/.test(url) && !url.includes("other")), asked.join());
    t.set("enabled", false);
    await assert.rejects(load(opened[0]));
});

test("ShikiCodeblocks takes the marks of a quote out of its code, and no others", async () => {
    useFiles();
    const opened = useBrowser(), t = start(shikiCodeblocks), code = async (text: string) => {
        withText(t, text);
        assert.match(await says(t, ".code"), /opens/);
        return (await load(opened.at(-1)!)).match(/<pre.*<\/pre>/s)![0].replace(/<[^>]+>/g, "").replaceAll("&#62;", ">");
    };
    assert.equal(await code("hi\n> ```sm\n> let a\n> \n> b\n> ```"), "let a\n\nb");
    assert.equal(await code("hi\n```sm\n> let a\n```"), "> let a");
    assert.equal(await code("> quoted\n```sm\n> let a\n```"), "> let a");
    t.set("enabled", false);
});

test("ShikiCodeblocks says what is missing, and puts nothing of a theme but its colors into the page", async () => {
    useFiles({ colors: { "editor.background": "red;}</style><script>", "editor.foreground": "\"><img>" } });
    const opened = useBrowser(), t = start(shikiCodeblocks, { customTheme: "https://example.com/bad.json" });
    withText(t, "no code");
    assert.match(await says(t, ".code"), /no code block/);
    withText(t, "```let```");
    assert.match(await says(t, ".code"), /opens/);
    const page = await load(opened[0]);
    assert.doesNotMatch(page, /<img>|red;/);
    assert.match(page, /background:#1e1e1e/);
    t.set("customTheme", "https://example.com/missing.json");
    assert.match(await says(t, ".code"), /could not be loaded/);
    t.set("customTheme", "http://example.com/a.json");
    assert.match(await says(t, ".code"), /has to begin with https/);
    assert.equal(opened.length, 1);
    t.set("enabled", false);
});
