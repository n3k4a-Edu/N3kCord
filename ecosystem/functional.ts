/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { DiscordClassicAdapter } from "./lib/classic-adapter.ts";

export interface FunctionalResult { result: "pass" | "partial" | "fail"; expected: string; actual: string; }

/**
 * Tests that exercise a plugin's actual feature in the running client.
 * `needsLogin: false` means the feature is reachable from the signed-out client.
 * A plugin without an entry here can never be reported as PASS.
 */
export const functionalTests: Record<string, { needsLogin: boolean; run(client: DiscordClassicAdapter): Promise<FunctionalResult>; }> = {
    ForkInfo: {
        needsLogin: false,
        async run(client) {
            const expected = "The build information names this fork and Vencord, and the settings page is registered and renders";
            const seen = await client.evaluate<{ row: string; page: string; }>(`(async () => {
                const { Settings } = Vencord.Plugins.plugins, { React, createRoot } = Vencord.Webpack.Common;
                const entry = Settings.customEntries.find(e => e.key === "vencord_fork_about"), host = document.createElement("div");
                if (!entry) return { row: Settings.getInfoRows()[0], page: "" };
                document.body.append(host);
                const root = createRoot(host);
                root.render(React.createElement(entry.Component));
                await new Promise(r => setTimeout(r, 1500));
                const page = host.innerText;
                root.unmount();
                host.remove();
                return { row: Settings.getInfoRows()[0], page };
            })()`);
            const ok = /^N3kCord .*fork of Vencord/.test(seen.row) && /a fork of Vencord/.test(seen.page);
            // Opening it through Discord's settings needs a signed-in user.
            return { result: ok ? "partial" : "fail", expected, actual: `Info row "${seen.row}". Page text: ${seen.page.slice(0, 160) || "nothing rendered"}` };
        }
    },
    oneko: {
        needsLogin: false,
        async run(client) {
            const expected = "A cat element is drawn and walks towards the real mouse pointer";
            const position = () => client.evaluate<{ x: number; y: number; } | null>(
                "(() => { const r = document.querySelector('#oneko')?.getBoundingClientRect(); return r ? { x: r.x, y: r.y } : null })()");
            // The plugin downloads its script, so the cat appears a moment after start.
            await client.waitFor("document.querySelector('#oneko')", 10_000);
            const before = await position();
            if (!before) return { result: "fail", expected, actual: "No #oneko element in the page" };
            await client.page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 600, y: 400 });
            await new Promise(r => setTimeout(r, 2500));
            const after = await position();
            const distance = (p: { x: number; y: number; }) => Math.hypot(p.x - 600, p.y - 400);
            const ok = !!after && distance(after) < distance(before) - 50;
            return { result: ok ? "pass" : "fail", expected, actual: `Moved from ${JSON.stringify(before)} to ${JSON.stringify(after)} for pointer (600, 400)` };
        }
    }
};

/** Renders `element`, waits, runs `then` with the host element, and cleans up. Runs inside the client. */
const render = (element: string, then: string) => `(async () => {
    const { React, createRoot } = Vencord.Webpack.Common, host = document.createElement("div"), h = React.createElement;
    const plugin = name => Vencord.Plugins.plugins[name], wait = ms => new Promise(r => setTimeout(r, ms));
    document.body.append(host);
    const root = createRoot(host);
    try {
        root.render(${element});
        await wait(1000);
        ${then}
    } finally {
        root.unmount();
        host.remove();
    }
})()`;

/** The plugins from Vencord Arabic. What needs an account is replaced by invented people, so most can only be PARTIAL. */
const arabicTests: typeof functionalTests = {
    ArabicUI: {
        needsLogin: false,
        async run(client) {
            const expected = "The signed-out page is in Arabic, and names stay as they are";
            await client.waitFor("/[\\u0600-\\u06ff]{3}/.test(document.body.innerText)", 10_000);
            const text = await client.evaluate<string>("document.body.innerText");
            const names = await client.evaluate<string>(render("h('div', {}, h('p', {}, 'room-1'), h('p', {}, 'Password'), h('p', { className: 'channelName_x' }, 'Password'))", "return host.innerText;"));
            const kept = /room-1/.test(names) && names.match(/Password/g)?.length === 1;
            const arabic = text.match(/[\u0600-\u06ff]{2,}/g)?.length ?? 0;
            return { result: arabic > 10 && kept ? "partial" : "fail", expected, actual: `${arabic} Arabic words. Names: ${names.replace(/\s+/g, " ")}. Page text: ${text.slice(0, 200)}` };
        }
    },
    PasscodeLock: {
        needsLogin: false,
        async run(client) {
            const expected = "A passcode can be set, the lock covers Discord, a wrong passcode does not open it, the right one does";
            const seen = await client.evaluate<Record<string, boolean>>(render("h(plugin('PasscodeLock').settings.def.setup.component)", `
                const type = (input, value) => {
                    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value);
                    input.dispatchEvent(new Event("input", { bubbles: true }));
                };
                const secret = () => Vencord.Api.DataStore.get("PasscodeLock"), lock = () => document.querySelector("#vc-passcode-lock");
                const [first, second] = host.querySelectorAll("input"), [save, lockNow] = host.querySelectorAll("button");
                type(first, "1234"); type(second, "1234"); await wait(200);
                save.click(); await wait(1500);
                const saved = !!(await secret())?.hash && !JSON.stringify(await secret()).includes("1234") && !Vencord.Settings.plugins.PasscodeLock.hash;
                lockNow.click(); await wait(500);
                const locked = !!lock();
                type(lock().querySelector("input"), "9999"); await wait(1500);
                const wrongRefused = !!lock() && /Incorrect/.test(lock().innerText);
                type(lock().querySelector("input"), "1234"); await wait(1500);
                const opened = !lock();
                document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "\u0645", code: "KeyL", ctrlKey: true, bubbles: true })); await wait(500);
                const arabicKeyboard = !!lock();
                type(lock().querySelector("input"), "1234"); await wait(1500);
                await Vencord.Api.DataStore.del("PasscodeLock");
                return { saved, locked, wrongRefused, opened, arabicKeyboard };
            `), 30_000);
            return { result: Object.values(seen).every(Boolean) ? "pass" : "fail", expected, actual: JSON.stringify(seen) };
        }
    },
    SmoothType: {
        needsLogin: false,
        async run(client) {
            const expected = "The cursor is drawn next to the text and moves while typing";
            const seen = await client.evaluate<{ before: number; after: number; hidden: boolean; }>(render("h('div', { 'data-slate-editor': true, contentEditable: true, suppressContentEditableWarning: true, style: { position: 'fixed', top: 9, left: 9, zIndex: 9999 } }, 'a')", `
                const box = host.firstChild, caret = () => document.querySelector("#vc-smoothtype-caret");
                box.focus(); getSelection().selectAllChildren(box); getSelection().collapseToEnd(); await wait(400);
                const before = parseFloat(caret().style.left);
                document.execCommand("insertText", false, "bcdef"); await wait(400);
                const after = parseFloat(caret().style.left);
                box.blur(); await wait(200);
                return { before, after, hidden: caret().style.display === "none" };
            `));
            return { result: seen.after > seen.before && seen.hidden ? "partial" : "fail", expected, actual: `In a stand-in for the message box: ${JSON.stringify(seen)}` };
        }
    },
    IRememberYou: {
        needsLogin: false,
        async run(client) {
            const expected = "People who are mentioned or answered are listed on the settings page, and the list can be cleared";
            await client.waitFor("Vencord.Plugins.plugins.Settings.customEntries.some(e => e.key === 'n3kcord_i_remember_you')", 10_000);
            const seen = await client.evaluate<{ page: string; cleared: number; }>(`(async () => {
                const { UserStore } = Vencord.Webpack.Common, data = Vencord.Plugins.plugins.IRememberYou.dataManager, getUser = UserStore.getUser;
                UserStore.getUser = id => ({ id, username: "invented" + id.slice(-1), discriminator: "0", getAvatarURL: () => "" });
                try { data.onMessageSend("1", { content: "hi <@100000000000000001> <@!100000000000000002>" }, {}); } finally { UserStore.getUser = getUser; }
                return ${render("h(plugin('Settings').customEntries.find(e => e.key === 'n3kcord_i_remember_you').Component)", `
                    const page = host.innerText;
                    [...host.querySelectorAll("button")].find(b => /Clear/.test(b.innerText)).click(); await wait(500);
                    return { page, cleared: Object.keys(data.usersCollection).length };
                `)};
            })()`);
            const ok = /invented1/.test(seen.page) && /invented2/.test(seen.page) && seen.cleared === 0;
            return { result: ok ? "partial" : "fail", expected, actual: `With invented people: ${JSON.stringify(seen).slice(0, 300)}` };
        }
    },
    CustomUserColors: {
        needsLogin: false,
        async run(client) {
            const expected = "The menu entry opens a color window, and a saved color is used";
            const seen = await client.evaluate<{ label: string; color: string; props: any; }>(`(async () => {
                const plugin = Vencord.Plugins.plugins.CustomUserColors, children = [], user = { id: "100000000000000001" };
                plugin.contextMenus["user-context"](children, { user });
                await Vencord.Api.DataStore.set("customcolors", { [user.id]: "ff8800" });
                await plugin.start();
                const props = plugin.wrapMessageColorProps({ colorString: "#ffffff" }, { message: { author: user }, author: {} });
                await Vencord.Api.DataStore.del("customcolors");
                return { label: children.at(-1).props.label, color: plugin.colorDMList({ user }), props };
            })()`);
            const ok = seen.label === "Set Color" && seen.color === "#ff8800" && seen.props.colorString === "#ff8800";
            return { result: ok ? "partial" : "fail", expected, actual: `With an invented person: ${JSON.stringify(seen)}` };
        }
    },
    CopyUserMention: {
        needsLogin: false,
        async run(client) {
            const expected = "The menu of a user has an entry that copies the mention";
            const label = await client.evaluate<string>(`(() => {
                const children = [];
                Vencord.Plugins.plugins.CopyUserMention.contextMenus["user-context"](children, { user: { id: "1" } });
                return children[0]?.props.label;
            })()`);
            return { result: label === "Copy User Mention" ? "partial" : "fail", expected, actual: `Entry "${label}". It was not clicked, because that would replace the clipboard` };
        }
    },
    HomeTyping: {
        needsLogin: false,
        async run(client) {
            const expected = "Someone who types in a DM is shown, and disappears when they stop";
            const seen = await client.evaluate<{ shown: string; after: number; }>(`(async () => {
                const { UserStore, TypingStore } = Vencord.Webpack.Common, sort = Vencord.Webpack.findStore("PrivateChannelSortStore"), wait = ms => new Promise(r => setTimeout(r, ms));
                const person = { username: "invented", getAvatarURL: () => "" }, box = () => document.querySelector(".vc-typing-notifications-container");
                let typing = { 5: 1 };
                const stubs = [[UserStore, "getCurrentUser", () => ({ id: "1" })], [UserStore, "getUser", () => person], [sort, "getPrivateChannelIds", () => ["9"]], [TypingStore, "getTypingUsers", () => typing]];
                const originals = stubs.map(([store, key]) => store[key]);
                stubs.forEach(([store, key, stub]) => store[key] = stub);
                try {
                    TypingStore.emitChange(); await wait(500);
                    const shown = box().innerText;
                    typing = {}; TypingStore.emitChange(); await wait(500);
                    return { shown, after: box().children.length };
                } finally { stubs.forEach(([store, key], i) => store[key] = originals[i]); }
            })()`);
            return { result: /invented/.test(seen.shown) && seen.after === 0 ? "partial" : "fail", expected, actual: `With an invented person: ${JSON.stringify(seen)}` };
        }
    },
    ShowBadgesInChat: {
        needsLogin: false,
        async run(client) {
            const expected = "The badges of the author are drawn next to the name";
            const images = await client.evaluate<string[]>(render("plugin('ShowBadgesInChat').renderMessageDecoration({ message: { author: { id: '1', flags: 1 << 6, premiumType: 2 } } })",
                "return [...host.querySelectorAll('img')].map(i => i.alt || i.src);"));
            return { result: images.length === 2 ? "partial" : "fail", expected, actual: `For an invented author: ${JSON.stringify(images)}` };
        }
    },
    WhosWatching: {
        needsLogin: false,
        async run(client) {
            const expected = "The people who watch the stream are listed under the screen share panel";
            const text = await client.evaluate<string>(`(async () => {
                const { UserStore } = Vencord.Webpack.Common, streams = Vencord.Webpack.findStore("ApplicationStreamingStore");
                const stubs = [[streams, "getCurrentUserActiveStream", () => ({ guildId: null })], [streams, "getViewerIds", () => ["5"]], [UserStore, "getUser", id => ({ id, username: "invented", getAvatarURL: () => "data:," })]];
                const originals = stubs.map(([store, key]) => store[key]);
                stubs.forEach(([store, key, stub]) => store[key] = stub);
                try {
                    return await ${render("h(plugin('WhosWatching').WrapperComponent, {}, 'panel')", "return host.innerText + ' ' + [...host.querySelectorAll('img')].map(i => i.alt).join();")};
                } finally { stubs.forEach(([store, key], i) => store[key] = originals[i]); }
            })()`);
            return { result: /panel/.test(text) && /invented/.test(text) ? "partial" : "fail", expected, actual: `With an invented viewer: ${text}` };
        }
    }
};
Object.assign(functionalTests, arabicTests);
