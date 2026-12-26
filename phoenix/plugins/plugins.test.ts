/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { describe, mock, test } from "node:test";

import { NOW, runPlugin, runPlugins } from "../engine/testing.ts";
import autoDndWhilePlaying from "./autoDndWhilePlaying.ts";
import blurNsfw from "./blurNsfw.ts";
import customIdle from "./customIdle.ts";
import customRpc from "./customRpc.ts";
import ignoreActivities from "./ignoreActivities.ts";
import { plugins } from "./index.ts";
import serverInfo from "./serverInfo.ts";
import vcNarrator from "./vcNarrator.ts";

type Tester = ReturnType<typeof runPlugin>;

const MINUTE = 60_000;
const SINCE = NOW - 10 * MINUTE;
const ME = "1";

const GAME = { type: 0, name: "Game", application_id: "111" };
const CUSTOM_STATUS = { type: 4, name: "Custom Status", state: "hi" };

const presence = (status: string, since: unknown = 0, activities: unknown = [], afk = false) => ({ status, since, activities, afk });

/** Sends a presence and expects Discord to get `seen`. */
function sees(t: Pick<Tester, "send">, sent: unknown, seen: unknown) {
    const { outcome, d } = t.send(3, sent);
    assert.deepEqual(d, seen);
    let isSame = true;
    try { assert.deepEqual(sent, seen); } catch { isSame = false; }
    assert.equal(outcome, isSame ? "pass" : "changed");
}

/** Takes the one message that plugins sent by themselves. */
function takeSent(t: Pick<Tester, "sent">, op = 3): any {
    assert.deepEqual(t.sent.map(frame => frame.op), [op]);
    return t.sent.splice(0)[0].d;
}

/** The user sends a command. Returns what only they see. */
function command(t: Tester, content: string, channel = "5") {
    const route = `/channels/${channel}/messages`;
    assert.ok(t.hub.wantsRequest("POST", route));
    const { outcome } = t.request("POST", route, { content, nonce: "77" });
    if (typeof outcome === "string") return outcome;
    assert.equal(outcome.status, 200);
    assert.deepEqual([outcome.body.nonce, outcome.body.channel_id, outcome.body.flags], ["77", channel, 64]);
    return outcome.body.content;
}

test("every plugin is listed once and has what the settings page needs", () => {
    assert.equal(new Set(plugins.map(({ name }) => name)).size, plugins.length);
    for (const plugin of [autoDndWhilePlaying, blurNsfw, customIdle, customRpc, ignoreActivities, serverInfo, vcNarrator]) {
        assert.ok(plugins.includes(plugin), plugin.name);
        assert.ok(plugin.description && plugin.authors.length);
        for (const [key, setting] of Object.entries(plugin.settings ?? {})) {
            assert.ok(setting.description, key);
            assert.equal(typeof setting.default, setting.type === "select" ? "string" : setting.type, key);
        }
    }
});

test("plugins that contact Discord without a command say so", () => {
    assert.deepEqual(plugins.filter(({ automatic }) => automatic).map(({ name }) => name).toSorted(), [
        "BetterSessions", "BlurNSFW", "CustomIdle", "CustomRPC", "MessageLinkEmbeds", "MusicRichPresence", "NewGuildSettings", "ValidReply", "ValidUser"
    ]);
});

test("plugins that learn everything at sign-in say so, as they do nothing when switched on later", () => {
    for (const name of ["BlurNSFW", "MessageLinkEmbeds", "NoBlockedMessages", "RelationshipNotifier", "VcNarrator", "OverrideForumDefaults"])
        assert.match(plugins.find(plugin => plugin.name === name)!.description, /Restart Discord after/, name);
});

test("CustomRPC shows at once when it is switched on during a session", async () => {
    const t = runPlugins([ignoreActivities, customRpc], { CustomRPC: { appName: "Mine" } });
    t.set("enabled", false, "CustomRPC");
    t.signIn(ME);
    // The engine gives the hub every presence, also when no plugin asks for it
    t.send(3, presence("online"));
    t.set("enabled", true, "CustomRPC");
    await t.pass();
    assert.deepEqual(takeSent(t).activities.map(({ name }: any) => name), ["Mine"]);
});

describe("AutoDNDWhilePlaying", () => {
    const GAMES = [CUSTOM_STATUS, GAME];
    const run = (statusToSet?: unknown) => runPlugin(autoDndWhilePlaying, { statusToSet });
    /** The status Discord gets when the client sends `status`. */
    const shown = (t: Pick<Tester, "send">, status: string, activities: unknown = GAMES, since = 0) =>
        t.send(3, presence(status, since, activities)).d.status;

    test("shows Do Not Disturb by default and changes nothing else", () => {
        sees(run(), presence("online", 0, GAMES), presence("dnd", 0, GAMES));
    });

    test("your own status comes back after the game", () => {
        const t = run();
        assert.equal(shown(t, "idle"), "dnd");
        sees(t, presence("idle"), presence("idle"));
        assert.equal(shown(t, "online"), "dnd");
    });

    test("other activities are not games", () => {
        const activities = [1, 2, 3, 4, 5].map(type => ({ type, name: "x" }));
        sees(run(), presence("online", 0, activities), presence("online", 0, activities));
    });

    test("uses the chosen status, even when it changes during a game", () => {
        const t = run();
        for (const status of ["idle", "invisible", "online", "dnd"]) {
            t.set("statusToSet", status);
            assert.equal(shown(t, "online"), status);
        }
        sees(t, presence("dnd"), presence("dnd"));
        t.set("statusToSet", "online");
        assert.equal(shown(t, "dnd"), "online");
    });

    test("invisible stays invisible", () => {
        const t = run();
        sees(t, presence("invisible", 0, GAMES), presence("invisible", 0, GAMES));
        assert.equal(shown(t, "online", []), "online");
        assert.equal(shown(t, "online"), "dnd");
    });

    test("your own status comes back when the plugin is switched off during a game", () => {
        const t = run();
        t.signIn(ME);
        shown(t, "online");
        t.set("statusToSet", "idle");
        assert.equal(takeSent(t).status, "idle");
        t.set("enabled", false);
        assert.deepEqual(takeSent(t), presence("online", 0, GAMES));
    });

    test("a status the client does not know yet is not a choice", () => {
        const t = run();
        shown(t, "unknown");
        assert.equal(shown(t, "online"), "dnd");
    });

    test("a status picked during the game stays until the next one", () => {
        const t = run();
        assert.equal(shown(t, "online"), "dnd");
        assert.equal(shown(t, "idle"), "idle");
        assert.equal(shown(t, "online"), "online");
        shown(t, "online", []);
        assert.equal(shown(t, "online"), "dnd");
    });

    test("coming back from invisible during the game is a choice too", () => {
        const t = run();
        assert.equal(shown(t, "online"), "dnd");
        assert.equal(shown(t, "invisible", []), "invisible");
        assert.equal(shown(t, "online"), "online");
    });

    test("going away during the game is not a choice", () => {
        const t = run();
        assert.equal(shown(t, "online"), "dnd");
        assert.equal(shown(t, "idle", GAMES, SINCE), "dnd");
        assert.equal(shown(t, "online"), "dnd");
        t.set("statusToSet", "online");
        assert.equal(shown(t, "idle", GAMES, SINCE), "idle");
    });

    test("accounts do not share a choice", () => {
        const t = run(), other = t.connect();
        t.signIn("1");
        other.signIn("2");
        shown(t, "online");
        assert.equal(shown(t, "idle"), "idle");
        assert.equal(shown(other, "online"), "dnd");
        assert.equal(shown(t, "idle"), "idle");
    });

    test("a presence another plugin sends again is not a choice", async () => {
        for (const statusToSet of ["dnd", "invisible", "idle"]) {
            const t = runPlugins([autoDndWhilePlaying, customRpc], { AutoDNDWhilePlaying: { statusToSet }, CustomRPC: { appName: "x" } });
            t.signIn(ME);
            await t.pass();
            for (const details of ["a", "b"]) {
                assert.equal(shown(t, "online"), statusToSet);
                t.set("details", details, "CustomRPC");
                await t.pass(1000);
                assert.equal(takeSent(t).status, statusToSet);
            }
            assert.equal(shown(t, "online", []), "online");
        }
    });

    test("only a known status is changed or sent", () => {
        for (const status of ["offline", "unknown", ""]) sees(run(), presence(status, 0, GAMES), presence(status, 0, GAMES));
        for (const statusToSet of ["DND", "", 3, null]) assert.equal(shown(run(statusToSet), "online"), "dnd");
    });

    test("odd frames pass untouched", () => {
        const t = run();
        for (const d of [null, [], {}, { status: null, activities: GAMES }, { status: "online", activities: null }, { status: "online", activities: [null, {}, { type: null }] }]) sees(t, d, d);
    });

    test("works with what ETF frames hold", () => {
        const t = run(), activities = [{ type: 0, name: "Game", application_id: 1_100_000_000_000_000_000n }];
        for (const [status, since] of [["online", null], ["online", 0], ["idle", SINCE]] as const) {
            sees(t, presence(status, since, activities), presence("dnd", since, activities));
        }
    });
});

describe("BlurNSFW", () => {
    const GUILD = "1000000000000000001", CATEGORY = "1000000000000000002";
    const SAFE = "1000000000000000003", NSFW = "1000000000000000004";
    const SAFE_THREAD = "1000000000000000005", NSFW_THREAD = "1000000000000000006";

    const channel = (id: string, nsfw: boolean) => ({ id, type: 0, name: "x", parent_id: CATEGORY, nsfw });
    const thread = (id: string, parent_id: string) => ({ id, type: 11, name: "x", parent_id, guild_id: GUILD });
    const guild = {
        id: GUILD, nsfw: true, nsfw_level: 0,
        channels: [{ id: CATEGORY, type: 4, name: "x", parent_id: null, nsfw: false }, channel(SAFE, false), channel(NSFW, true)],
        threads: [thread(SAFE_THREAD, SAFE), thread(NSFW_THREAD, NSFW)]
    };
    const message = (channel_id: string): any => ({
        id: "9", type: 0, channel_id, content: "hi", embeds: [], flags: 0, attachments: [
            { id: "1", filename: "a.png", content_type: "image/png", width: 10, height: 10, flags: 1 },
            { id: "2", filename: "b.mp4", content_type: "video/mp4", width: 10, height: 10 },
            { id: "3", filename: "c.txt", content_type: "text/plain" }
        ]
    });
    function covered(channel: string) {
        const result = message(channel);
        result.attachments[0].flags = 9;
        result.attachments[1].flags = 8;
        return result;
    }

    function ready() {
        const t = runPlugin(blurNsfw);
        assert.equal(t.signIn(ME, { guilds: [guild], private_channels: [] }).outcome, "pass");
        return t;
    }
    /** Whether the media of a new message in this channel gets covered. */
    function covers(t: Tester, channel: string) {
        const { outcome, d } = t.dispatch("MESSAGE_CREATE", message(channel));
        assert.deepEqual(d, outcome === "changed" ? covered(channel) : message(channel));
        return outcome === "changed";
    }

    test("covers media in NSFW channels only", () => {
        const t = ready();
        assert.ok(covers(t, NSFW));
        assert.ok(!covers(t, SAFE));
        assert.ok(!covers(t, GUILD), "a server's own nsfw mark is not a channel's");
        assert.ok(!covers(t, "42"), "a DM");
    });

    test("leaves messages it cannot or need not change", () => {
        const t = ready();
        for (const d of [
            { id: "9", channel_id: NSFW, content: "text", attachments: [] },
            { id: "9", channel_id: NSFW, embeds: [] },
            covered(NSFW)
        ]) assert.deepEqual(t.dispatch("MESSAGE_UPDATE", d), { outcome: "pass", d });
    });

    test("threads follow their channel", () => {
        const t = ready();
        assert.ok(covers(t, NSFW_THREAD));
        assert.ok(!covers(t, SAFE_THREAD));

        t.dispatch("THREAD_CREATE", thread("71", NSFW));
        t.dispatch("THREAD_LIST_SYNC", { guild_id: GUILD, threads: [thread("72", NSFW)], members: [] });
        t.response("GET", `/channels/${NSFW}/threads/search`, { threads: [thread("73", NSFW)], has_more: false });
        t.response("GET", "/channels/1000000000000000074", thread("1000000000000000074", NSFW));
        t.response("GET", "/channels/100000000000000075", thread("100000000000000075", NSFW));
        for (const id of ["71", "72", "73", "1000000000000000074", "100000000000000075"]) assert.ok(covers(t, id), id);
    });

    test("follows channel changes", () => {
        const t = ready();
        t.dispatch("CHANNEL_UPDATE", channel(NSFW, false));
        t.dispatch("CHANNEL_UPDATE", channel(SAFE, true));
        assert.ok(!covers(t, NSFW) && !covers(t, NSFW_THREAD));
        assert.ok(covers(t, SAFE) && covers(t, SAFE_THREAD));

        t.dispatch("CHANNEL_CREATE", channel("81", true));
        assert.ok(covers(t, "81"));
        t.dispatch("GUILD_CREATE", { id: "90", channels: [channel("91", true)], threads: [] });
        assert.ok(covers(t, "91"));
    });

    test("another account signing in forgets nothing", () => {
        const t = ready(), other = t.connect();
        other.signIn("2");
        assert.ok(covers(t, NSFW));
        const list = [message(NSFW)];
        assert.deepEqual(t.response("GET", `/channels/${NSFW}/messages`, list).body, [covered(NSFW)]);
    });

    test("ignored channels stay uncovered", () => {
        const t = ready();
        t.set("ignoredChannels", `5, ${NSFW}`);
        assert.ok(!covers(t, NSFW));
        assert.ok(!covers(t, NSFW_THREAD), "in an ignored channel");
        t.set("ignoredChannels", `${CATEGORY} 5`);
        assert.ok(!covers(t, NSFW), "in an ignored category");
        t.set("ignoredChannels", NSFW_THREAD);
        assert.ok(covers(t, NSFW));
        assert.ok(!covers(t, NSFW_THREAD));
        t.set("ignoredChannels", NSFW.slice(0, 10));
        assert.ok(covers(t, NSFW), "part of an id is not the id");
    });

    test("covers history, pins, and sent and edited messages", () => {
        const t = ready(), messages = `/channels/${NSFW}/messages`;
        assert.deepEqual(t.response("GET", messages, [message(NSFW), message(NSFW)]).body, [covered(NSFW), covered(NSFW)]);
        assert.deepEqual(t.response("POST", messages, message(NSFW)).body, covered(NSFW));
        assert.deepEqual(t.response("PATCH", `${messages}/9`, message(NSFW)).body, covered(NSFW));
        assert.deepEqual(t.response("GET", `/channels/${NSFW}/pins`, [message(NSFW)]).body, [covered(NSFW)]);
        const pins = (message: unknown) => ({ items: [{ pinned_at: "x", message }], has_more: false });
        assert.deepEqual(t.response("GET", `${messages}/pins`, pins(message(NSFW))).body, pins(covered(NSFW)));

        const safe = [message(SAFE)];
        assert.deepEqual(t.response("GET", `/channels/${SAFE}/messages`, safe), { outcome: "pass", body: safe });
    });

    test("covers search results by their own channel", () => {
        const t = ready();
        const results = (nsfw: unknown, archived: unknown) => ({ messages: [[message(SAFE)], [nsfw], [archived]], threads: [thread("76", NSFW)] });
        const before = results(message(NSFW), message("76")), after = results(covered(NSFW), covered("76"));
        assert.deepEqual(t.response("GET", `/guilds/${GUILD}/messages/search`, before).body, after);
        const tabs = (media: unknown) => ({ tabs: { media } });
        assert.deepEqual(t.response("POST", `/guilds/${GUILD}/messages/search/tabs`, tabs(before)).body, tabs(after));
    });

    test("covers forwards and media galleries", () => {
        const t = ready();
        const of = (flags: number, spoiler: boolean) => ({
            id: "9", channel_id: NSFW, attachments: [],
            message_snapshots: [{ message: { attachments: [{ id: "1", width: 1, height: 1, flags }] } }],
            components: [{ type: 17, components: [{ type: 12, items: [{ media: { url: "x" }, spoiler }] }] }]
        });
        assert.deepEqual(t.dispatch("MESSAGE_CREATE", of(0, false)).d, of(8, true));
    });

    test("covers the inbox mentions", () => {
        const t = ready();
        assert.deepEqual(t.response("GET", "/users/@me/mentions", [message(SAFE), message(NSFW)]).body, [message(SAFE), covered(NSFW)]);
    });

    test("covers the thumbnail of a section", () => {
        const t = ready();
        const of = (accessory: unknown) => ({
            id: "9", channel_id: NSFW, attachments: [],
            components: [{ type: 9, components: [{ type: 10, content: "x" }], accessory }]
        });
        const thumbnail = (spoiler: boolean) => of({ type: 11, media: { url: "x" }, spoiler });
        assert.deepEqual(t.dispatch("MESSAGE_CREATE", thumbnail(false)).d, thumbnail(true));
        const button = of({ type: 2, style: 1, custom_id: "x" });
        assert.deepEqual(t.dispatch("MESSAGE_CREATE", button).d, button);
    });

    // Discord documents a channel's `nsfw` as optional
    test("a channel without the mark is not NSFW", () => {
        const t = ready();
        // A mention names a channel without saying everything about it
        t.dispatch("MESSAGE_CREATE", { ...message(SAFE), mention_channels: [{ id: NSFW, guild_id: GUILD, type: 0, name: "x" }] });
        assert.ok(covers(t, NSFW));
        t.dispatch("CHANNEL_UPDATE", { id: NSFW, type: 0, name: "x", position: 1, parent_id: CATEGORY });
        assert.ok(!covers(t, NSFW));
    });

    test("odd frames pass", () => {
        const t = ready();
        for (const name of ["READY", "GUILD_CREATE", "CHANNEL_UPDATE", "THREAD_LIST_SYNC", "MESSAGE_CREATE"]) {
            for (const d of [
                null,
                [[]],
                { guilds: null, channels: null, id: null, type: null, parent_id: null, nsfw: null },
                { channel_id: NSFW, attachments: null, components: null },
                { channel_id: NSFW, attachments: [null, 1, {}, { width: null, flags: null }] },
                { channel_id: null, attachments: [{ width: 1 }] }
            ]) assert.deepEqual(t.dispatch(name, d), { outcome: "pass", d }, name);
        }
        assert.ok(covers(t, NSFW));
    });

    test("a full page of history is quick enough", () => {
        const t = ready();
        const long: any = {
            ...message(NSFW), content: "x".repeat(2000),
            author: { id: "1", username: "x", global_name: "x", avatar: "x", clan: null, public_flags: 0 },
            embeds: Array(3).fill({ type: "rich", title: "x", description: "x".repeat(500), fields: Array(10).fill({ name: "x", value: "x", inline: true }) })
        };
        long.referenced_message = structuredClone(long);
        const page = Array(100).fill(long);
        const start = performance.now();
        for (let i = 0; i < 4; i++) assert.equal(t.response("GET", `/channels/${NSFW}/messages`, page).outcome, "changed");
        assert.ok(performance.now() - start < 2000);
    });

    test("works with what ETF frames hold", () => {
        const t = runPlugin(blurNsfw);
        t.signIn(ME, {
            guilds: [{
                id: 2000000000000000001n,
                channels: [{ id: 2000000000000000004n, type: 0, parent_id: null, nsfw: true }],
                threads: [{ id: 2000000000000000006n, type: 11, parent_id: 2000000000000000004n }]
            }]
        });
        const message = (flags: object) => ({ channel_id: 2000000000000000006n, attachments: [{ filename: "a.png", width: 10, ...flags }] });
        assert.deepEqual(t.dispatch("MESSAGE_CREATE", message({})), { outcome: "changed", d: message({ flags: 8 }) });
    });

    test("reads a big READY", () => {
        const overwrites = [{ id: GUILD, type: 0, allow: "2048", deny: "0" }, { id: SAFE, type: 0, allow: "0", deny: "1024" }];
        const role = { id: SAFE, name: "Member", permissions: "104324673", position: 4, color: 3447003, hoist: true, managed: false };
        const guilds = Array.from({ length: 100 }, (_, g) => ({
            id: String(3_000_000_000_000_000_000n + BigInt(g)), name: "server", threads: [], roles: Array(30).fill(role), features: ["DISCOVERABLE"],
            channels: Array.from({ length: 60 }, (_, c) => ({
                id: String(2_000_000_000_000_000_000n + BigInt(g * 1000 + c)), type: 0, name: "general", position: c, parent_id: CATEGORY,
                topic: "A channel topic", permission_overwrites: overwrites, nsfw: c === 7, rate_limit_per_user: 0, last_message_id: SAFE
            }))
        }));
        assert.ok(JSON.stringify(guilds).length > 2_500_000);
        const t = runPlugin(blurNsfw);
        t.signIn(ME, { guilds });
        assert.ok(covers(t, "2000000000000099007"));
        assert.ok(!covers(t, "2000000000000099008"));
    });
});

describe("CustomIdle", () => {
    const ONLINE = presence("online", 0, [GAME]);
    const AUTO_IDLE = presence("idle", SINCE, [GAME], true);
    const HELD = presence("online", 0, [GAME], true);
    const REMAINING = presence("idle", SINCE, [GAME]);
    const run = (idleTimeout?: number, remainInIdle?: boolean) => runSignedIn({ idleTimeout, remainInIdle });
    function runSignedIn(settings: Record<string, unknown>) {
        const t = runPlugin(customIdle, settings);
        t.signIn(ME);
        return t;
    }

    test("by default goes idle with the client and stays idle until confirmed", async () => {
        const t = run();
        sees(t, ONLINE, ONLINE);
        sees(t, AUTO_IDLE, AUTO_IDLE);
        await t.pass(60 * MINUTE);
        assert.deepEqual([t.sent, t.notifications], [[], []]);

        // Back, but only afk ends by itself
        sees(t, ONLINE, REMAINING);
        sees(t, ONLINE, REMAINING);
        assert.equal(t.notifications.length, 1);
        assert.ok(t.notifications[0].body.includes(".exitidle"));
    });

    test("reminds again after leaving and coming back", () => {
        const t = run();
        for (let i = 0; i < 2; i++) {
            sees(t, AUTO_IDLE, AUTO_IDLE);
            sees(t, ONLINE, REMAINING);
        }
        assert.equal(t.notifications.length, 2);
    });

    test("the command goes online once the user is back", () => {
        const t = run();
        sees(t, AUTO_IDLE, AUTO_IDLE);
        assert.equal(command(t, ".exitidle"), "You are not idle.");
        assert.deepEqual(t.sent, [], "still away");

        sees(t, ONLINE, REMAINING);
        assert.equal(command(t, ".exitidle"), "You are online again.");
        assert.deepEqual(takeSent(t), ONLINE);
        sees(t, ONLINE, ONLINE);
        assert.equal(command(t, ".exitidle"), "You are not idle.");
        assert.deepEqual(t.sent, [], "already online");
    });

    test("the command is private in every form", () => {
        const t = run();
        sees(t, AUTO_IDLE, AUTO_IDLE);
        sees(t, ONLINE, REMAINING);
        assert.match(command(t, ".exitidle --help"), /^`\.exitidle`\nGoes online again/);
        assert.match(command(t, ".exitidle now"), /nothing was done/);
        assert.deepEqual(t.sent, []);
        assert.equal(command(t, "/exitidle"), "You are online again.");
        assert.deepEqual(takeSent(t), ONLINE);
        assert.equal(command(t, ".Exitidle"), "You are not idle.");
    });

    test("other messages are sent as they are", () => {
        const t = run();
        for (const body of [{ content: "exitidle" }, { content: ". exitidle" }, { content: 1 }, {}, null]) {
            assert.deepEqual(t.request("POST", "/channels/5/messages", body), { outcome: "pass", body });
        }
    });

    test("switching off the setting or the plugin goes online too", () => {
        for (const key of ["remainInIdle", "enabled"]) {
            const t = run();
            sees(t, AUTO_IDLE, AUTO_IDLE);
            sees(t, ONLINE, REMAINING);
            t.set(key, false);
            assert.deepEqual(takeSent(t), ONLINE, key);
        }
    });

    test("picking another status ends the remaining idle", () => {
        const t = run();
        sees(t, AUTO_IDLE, AUTO_IDLE);
        sees(t, presence("dnd"), presence("dnd"));
        sees(t, ONLINE, ONLINE);
    });

    test("goes online at once without remainInIdle", () => {
        const t = run(10, false);
        sees(t, AUTO_IDLE, AUTO_IDLE);
        sees(t, ONLINE, ONLINE);
        assert.deepEqual(t.notifications, []);
    });

    test("a longer timeout sends the idle later", async () => {
        const t = run(25);
        sees(t, ONLINE, ONLINE);
        // afk still reaches Discord, so phone notifications start at their usual time
        sees(t, AUTO_IDLE, HELD);
        await t.pass(10 * MINUTE);

        // A game that ends meanwhile neither restarts the wait nor gets lost
        sees(t, { ...AUTO_IDLE, activities: [] }, { ...HELD, activities: [] });
        await t.pass(5 * MINUTE - 1);
        assert.deepEqual(t.sent, []);
        await t.pass(1);
        assert.deepEqual(takeSent(t), { ...AUTO_IDLE, activities: [] });
        sees(t, AUTO_IDLE, AUTO_IDLE);
        sees(t, ONLINE, REMAINING);
    });

    test("a changed timeout counts from when the wait began", async () => {
        const t = run(25);
        sees(t, AUTO_IDLE, HELD);
        await t.pass(5 * MINUTE);
        t.set("idleTimeout", 0);
        await t.pass(60 * MINUTE);
        assert.deepEqual(t.sent, []);
        t.set("idleTimeout", 90);
        await t.pass(15 * MINUTE - 1);
        assert.deepEqual(t.sent, []);
        await t.pass(1);
        assert.deepEqual(takeSent(t), AUTO_IDLE);
    });

    test("coming back in time cancels the idle", async () => {
        const t = run(25);
        sees(t, AUTO_IDLE, HELD);
        await t.pass(10 * MINUTE);
        sees(t, ONLINE, ONLINE);
        await t.pass(60 * MINUTE);
        assert.deepEqual([t.sent, t.notifications], [[], []]);

        sees(t, AUTO_IDLE, HELD);
        await t.pass(15 * MINUTE);
        assert.equal(t.sent.length, 1);
    });

    test("zero disables auto-idle", async () => {
        const t = run(0);
        sees(t, AUTO_IDLE, HELD);
        sees(t, AUTO_IDLE, HELD);
        await t.pass(24 * 60 * MINUTE);
        assert.deepEqual(t.sent, []);
        sees(t, ONLINE, ONLINE);
    });

    test("less than ten minutes leaves the client's own timeout", async () => {
        const t = run(5, false);
        sees(t, ONLINE, ONLINE);
        sees(t, AUTO_IDLE, AUTO_IDLE);
        await t.pass(60 * MINUTE);
        assert.deepEqual(t.sent, []);
    });

    test("a status the user picked is kept", () => {
        const t = run(0);
        for (const status of ["idle", "dnd", "invisible"]) {
            for (const own of [presence(status), presence(status, SINCE, [], true), presence(status)]) sees(t, own, own);
        }
        sees(t, ONLINE, ONLINE);
        sees(t, AUTO_IDLE, HELD);
    });

    test("switching it off while the idle waits lets Discord know", () => {
        const t = run(0);
        sees(t, AUTO_IDLE, HELD);
        t.set("enabled", false);
        assert.deepEqual(takeSent(t), AUTO_IDLE);
    });

    test("goes on after the client had to sign in again", async () => {
        /** A lost connection whose session is gone. Returns the presence Discord has after READY. */
        function signInAgain(t: Tester, own: unknown) {
            t.close();
            const next = t.connect();
            const session = t.hub.open({ send: frame => next.sent.push(structuredClone(frame)), dispatch() { } });
            const identify = { op: 2, d: { presence: structuredClone(own) as any } };
            session.onSend(identify);
            session.onDispatch({ op: 0, t: "READY", s: 1, d: { user: { id: ME }, session_id: "new" } });
            return { session, sent: next.sent, get shown() { return next.sent.at(-1)?.d ?? identify.d.presence; } };
        }
        let t = run();
        sees(t, AUTO_IDLE, AUTO_IDLE);
        // The computer slept, and its user is the one who woke it up
        assert.deepEqual(signInAgain(t, ONLINE).shown, REMAINING);
        assert.equal(t.notifications.length, 1);
        await t.pass();

        t = run(25);
        sees(t, AUTO_IDLE, HELD);
        await t.pass(10 * MINUTE);
        const next = signInAgain(t, AUTO_IDLE);
        assert.deepEqual(next.shown, HELD);
        await t.pass(5 * MINUTE);
        assert.deepEqual(next.shown, AUTO_IDLE, "the wait goes on");

        t = run(25);
        sees(t, presence("idle"), presence("idle"));
        assert.deepEqual(signInAgain(t, AUTO_IDLE).shown, AUTO_IDLE, "the user picked idle");
    });

    test("one account coming back does not cancel the wait of another", async () => {
        const t = run(25), other = t.connect();
        other.signIn("2");
        sees(t, AUTO_IDLE, HELD);
        sees(other, AUTO_IDLE, HELD);
        sees(t, ONLINE, ONLINE);
        await t.pass(15 * MINUTE);
        assert.deepEqual(t.sent, []);
        assert.deepEqual(takeSent(other), AUTO_IDLE);
    });

    test("the wait goes on over a reconnect", async () => {
        const t = run(25);
        sees(t, AUTO_IDLE, HELD);
        await t.pass(12 * MINUTE);
        t.close();
        await t.pass(3 * MINUTE);
        assert.deepEqual(t.sent, []);
        const next = t.connect();
        next.send(6, { session_id: `session of ${ME}` });
        assert.deepEqual(next.sent, []);
        next.dispatch("RESUMED", {});
        assert.deepEqual(takeSent(next), AUTO_IDLE);
        sees(next, ONLINE, REMAINING);
    });

    test("does not undo what the plugins after it show", async () => {
        const t = runPlugins([customIdle, autoDndWhilePlaying, ignoreActivities, customRpc], {
            CustomIdle: { idleTimeout: 25 }, IgnoreActivities: { ignoreListening: true }, CustomRPC: { appName: "Mine" }
        });
        t.signIn(ME);
        await t.pass();
        const names = (d: any) => d.activities.map(({ name }: any) => name);
        const music = { type: 2, name: "Music" };

        // During a game, AutoDND's status stays
        t.send(3, presence("idle", SINCE, [GAME, music], true));
        await t.pass(15 * MINUTE);
        let d = takeSent(t);
        assert.deepEqual([d.status, d.since, names(d)], ["dnd", SINCE, ["Game", "Mine"]]);

        t.send(3, presence("online"));
        command(t, ".exitidle");
        t.sent.length = 0;
        t.send(3, presence("idle", SINCE, [music], true));

        // CustomRPC sends again while the idle waits, which must not end the wait
        t.set("details", "x", "CustomRPC");
        await t.pass(MINUTE);
        d = takeSent(t);
        assert.deepEqual([d.status, d.since, names(d)], ["online", 0, ["Mine"]]);
        await t.pass(14 * MINUTE);
        d = takeSent(t);
        assert.deepEqual([d.status, d.since, names(d)], ["idle", SINCE, ["Mine"]]);

        // And once it is over, CustomRPC knows
        t.set("details", "y", "CustomRPC");
        await t.pass(MINUTE);
        d = takeSent(t);
        assert.deepEqual([d.status, d.since, names(d)], ["idle", SINCE, ["Mine"]]);

        assert.equal(t.send(3, presence("online")).d.status, "idle");
        t.set("details", "z", "CustomRPC");
        await t.pass(MINUTE);
        assert.equal(takeSent(t).status, "idle");
        assert.equal(command(t, ".exitidle"), "You are online again.");
        d = takeSent(t);
        assert.deepEqual([d.status, names(d)], ["online", ["Mine"]]);
    });

    test("odd frames pass", () => {
        const t = run(0);
        for (const d of [undefined, null, [], {}, { status: null }, { status: 1, since: null, afk: null, activities: null }]) sees(t, d, d);
        sees(t, { status: "idle", since: SINCE }, { status: "online", since: 0 });
    });

    test("works with what ETF frames hold", async () => {
        const t = run(11);
        const activities = [{ application_id: 1_100_000_000_000_000_000n }];
        sees(t, presence("online", null, activities), presence("online", null, activities));
        sees(t, presence("idle", SINCE, activities, true), presence("online", 0, activities, true));
        await t.pass(MINUTE);
        assert.deepEqual(takeSent(t), presence("idle", SINCE, activities, true));
    });
});

describe("CustomRPC", () => {
    const APP = "383226320970055681";
    const OWN = presence("dnd", 0, [CUSTOM_STATUS]);
    const BIG = "https://i.imgur.com/a.png";
    const ASSETS = `GET /oauth2/applications/${APP}/assets`;
    const EXTERNAL = `POST /applications/${APP}/external-assets`;

    async function run(settings: Record<string, unknown> = {}, answers: Record<string, unknown> = {}) {
        const t = runPlugin(customRpc, { appName: "My game", ...settings });
        Object.assign(t.answers, answers);
        t.signIn(ME);
        await t.pass();
        return t;
    }
    /** The activity in the client's first presence. */
    function firstActivity(t: Tester) {
        const { d } = t.send(3, OWN);
        assert.deepEqual([d.status, d.activities.length, d.activities[0]], ["dnd", 2, CUSTOM_STATUS]);
        return d.activities[1];
    }

    test("nothing is sent with default settings", async () => {
        const t = runPlugin(customRpc);
        t.signIn(ME);
        sees(t, OWN, OWN);
        await t.pass(MINUTE);
        assert.deepEqual([t.sent, t.calls, t.logs], [[], [], []]);
    });

    test("shows the activity from the first presence on", async () => {
        const t = await run();
        const activity = { application_id: "0", name: "My game", type: 0, flags: 1 };
        assert.deepEqual(firstActivity(t), activity);
        sees(t, presence("idle", 5, [], true), presence("idle", 5, [activity], true));
        await t.pass(MINUTE);
        assert.deepEqual([t.sent, t.calls], [[], []], "nothing changed, nothing to send");
    });

    test("every field gets to Discord", async () => {
        const t = await run({
            appID: APP, details: "Line 1", detailsURL: "https://example.com/1", state: "Line 2", stateURL: "https://example.com/2",
            streamLink: "https://twitch.tv/example", partySize: 2, partyMaxSize: 5,
            buttonOneText: "Site", buttonOneURL: "https://example.com", buttonTwoText: "Code", buttonTwoURL: "https://example.org",
            timestampMode: "custom", startTime: NOW, endTime: NOW + MINUTE
        });
        assert.deepEqual(firstActivity(t), {
            application_id: APP, name: "My game", type: 0, flags: 1,
            details: "Line 1", details_url: "https://example.com/1", state: "Line 2", state_url: "https://example.com/2",
            party: { size: [2, 5] },
            buttons: ["Site", "Code"], metadata: { button_urls: ["https://example.com", "https://example.org"] },
            timestamps: { start: NOW, end: NOW + MINUTE }
        });
        assert.deepEqual([t.calls, t.logs], [[], []]);
    });

    test("all types and the stream link", async () => {
        for (const [type, number] of Object.entries({ playing: 0, streaming: 1, listening: 2, watching: 3, competing: 5 })) {
            const activity = firstActivity(await run({ type, streamLink: "https://www.youtube.com/watch?v=x" }));
            assert.equal(activity.type, number);
            assert.equal("url" in activity, type === "streaming");
        }
    });

    test("values Vencord refuses are left out", async () => {
        const long = "x".repeat(129);
        const t = await run({
            appID: "12", details: long, state: "fine", stateURL: "example.com", type: "streaming", streamLink: "https://example.com/live",
            imageBig: "https://cdn.discordapp.com/attachments/1/2/a.png", imageSmall: "https://imgur.com/abc",
            buttonOneText: "No link", buttonTwoText: "Site", buttonTwoURL: "https://example.com", partySize: 3
        });
        assert.deepEqual(firstActivity(t), {
            application_id: "0", name: "My game", type: 1, flags: 1, state: "fine",
            buttons: ["Site"], metadata: { button_urls: ["https://example.com"] }
        });
        assert.deepEqual(t.calls, []);
        assert.equal(t.logs.length, 6);
        assert.ok(t.logs.every(line => !line.includes(long) && !line.includes("example.com")), "values are not logged");
    });

    test("image links and asset names are looked up", async () => {
        const t = await run({ appID: APP, imageBig: BIG, imageBigTooltip: "Big", imageBigURL: "https://example.com", imageSmall: "rust" }, {
            [EXTERNAL]: [{ url: BIG, external_asset_path: "external/hash/https/i.imgur.com/a.png" }],
            [ASSETS]: [{ id: "1359298108856729682", type: 1, name: "angular" }, { id: "1359298109074706533", type: 1, name: "rust" }]
        });
        assert.deepEqual(firstActivity(t).assets, {
            large_image: "mp:external/hash/https/i.imgur.com/a.png", large_text: "Big", large_url: "https://example.com",
            small_image: "1359298109074706533"
        });
        assert.deepEqual(t.calls, [{ call: EXTERNAL, body: { urls: [BIG] } }, { call: ASSETS, body: undefined }]);
        t.send(3, OWN);
        await t.pass(60 * MINUTE);
        assert.equal(t.calls.length, 2, "looked up once");
    });

    test("an unknown image is left out without asking again", async () => {
        const t = await run({ imageBig: "nothing" });
        const activity = firstActivity(t);
        assert.deepEqual([activity.name, activity.assets], ["My game", undefined]);
        await t.pass(60 * MINUTE);
        assert.equal(t.calls.length, 1);
        assert.deepEqual(t.logs, ["CustomRPC: Discord does not know the large image"]);
    });

    test("a lookup that failed for now is tried again, less and less often", async () => {
        const t = await run({ appID: APP, imageSmall: "rust" }, { [ASSETS]: 503 });
        assert.equal(firstActivity(t).assets, undefined);
        await t.pass(10_000 - 1);
        assert.equal(t.calls.length, 1);
        await t.pass(1);
        assert.deepEqual([t.calls.length, t.sent.length], [2, 0]);
        t.answers[ASSETS] = [{ id: "5", name: "rust" }];
        await t.pass(20_000 - 1);
        assert.equal(t.calls.length, 2);
        await t.pass(1);
        assert.deepEqual(takeSent(t).activities[1].assets, { small_image: "5" });
        await t.pass(60 * MINUTE);
        assert.equal(t.calls.length, 3);
    });

    test("a lookup that never works ends after five more tries, and one with a dead session at once", async () => {
        for (const [status, count] of [[503, 6], [401, 1]]) {
            const t = await run({ appID: APP, imageSmall: "rust" }, { [ASSETS]: status });
            for (let i = 0; i < 60; i++) await t.pass(MINUTE);
            assert.equal(t.calls.length, count, String(status));
        }
    });

    test("the time starts when the settings are applied", async () => {
        const t = await run({ timestampMode: "now" });
        await t.pass(5000);
        assert.deepEqual(firstActivity(t).timestamps, { start: NOW });
        assert.deepEqual(t.calls, []);
    });

    test("the time of day counts from local midnight", async () => {
        const zone = process.env.TZ;
        try {
            // 2025-12-24T10:00Z in each
            for (const [name, hours] of [["UTC", 10], ["Africa/Cairo", 12], ["America/New_York", 5], ["Asia/Kolkata", 15.5], ["Pacific/Auckland", 23]] as const) {
                process.env.TZ = name;
                assert.deepEqual(firstActivity(await run({ timestampMode: "time" })).timestamps, { start: NOW - hours * 60 * MINUTE }, name);
            }
        } finally {
            if (zone === undefined) delete process.env.TZ;
            else process.env.TZ = zone;
        }
    });

    test("changed settings show once they stay the same", async () => {
        const t = await run();
        firstActivity(t);
        for (const typed of ["H", "He", "Hey"]) {
            t.set("details", typed);
            await t.pass(999);
            assert.deepEqual(t.sent, []);
        }
        await t.pass(1);
        assert.equal(takeSent(t).activities[1].details, "Hey");

        t.set("enablePresence", false);
        await t.pass();
        assert.deepEqual(takeSent(t), OWN);
        t.set("enablePresence", true);
        await t.pass();
        assert.equal(takeSent(t).activities[1].details, "Hey");
    });

    test("the first name is not shown while it is typed", async () => {
        const t = await run({ appName: "" });
        sees(t, OWN, OWN);
        for (const typed of ["M", "My", "My game"]) {
            t.set("appName", typed);
            await t.pass(500);
            assert.deepEqual(t.sent, [], typed);
        }
        await t.pass(500);
        assert.equal(takeSent(t).activities[1].name, "My game");
    });

    test("a slow lookup does not replace a newer activity", async () => {
        const t = runPlugin(customRpc, { appName: "Old", imageBig: BIG });
        const answers: ((reply: { status: number; body: unknown; }) => void)[] = [];
        const session = t.hub.open({ send: frame => t.sent.push(structuredClone(frame)), dispatch() { } });
        session.call(() => new Promise(resolve => answers.push(resolve)));
        session.onDispatch({ op: 0, t: "READY", s: 1, d: { user: { id: "2" }, session_id: "slow" } });
        session.onSend({ op: 3, d: structuredClone(OWN) });
        await t.pass();
        assert.equal(answers.length, 1);
        t.set("imageBig", "");
        t.set("appName", "New");
        await t.pass(1000);
        assert.equal(takeSent(t).activities[1].name, "New");
        answers[0]({ status: 200, body: [{ external_asset_path: "x" }] });
        await t.pass();
        assert.deepEqual(t.sent, []);
    });

    test("switching the plugin off takes the activity away", async () => {
        const t = await run();
        firstActivity(t);
        t.set("enabled", false);
        assert.deepEqual(takeSent(t), OWN);
        t.set("enabled", true);
        await t.pass(MINUTE);
        assert.equal(firstActivity(t).name, "My game");
    });

    test("odd frames pass untouched", async () => {
        const t = await run();
        firstActivity(t);
        for (const d of [null, [], {}, { status: "online" }, { status: "online", activities: null }]) sees(t, d, d);
    });

    test("an old presence is never sent again", async () => {
        const t = await run();
        firstActivity(t);
        t.signIn(ME, { session_id: "new" });
        t.set("enablePresence", false);
        await t.pass(1000);
        assert.deepEqual(t.sent, [], "a new session");

        t.send(3, OWN);
        const other = t.connect();
        other.signIn("2");
        t.set("enablePresence", true);
        await t.pass(1000);
        assert.deepEqual(other.sent, [], "another account");
        assert.equal(t.sent.length, 1);
    });

    test("works with what ETF frames hold", async () => {
        const t = await run({ partySize: 1, partyMaxSize: 4, appID: APP });
        const game = { type: 0, name: "Game", application_id: 1170000000000000000n };
        sees(t, presence("online", 0, [game]), presence("online", 0, [
            game, { application_id: APP, name: "My game", type: 0, flags: 1, party: { size: [1, 4] } }
        ]));
    });
});

describe("IgnoreActivities", () => {
    const OWN = presence("online", 0, [GAME, { type: 2, name: "Spotify" }, CUSTOM_STATUS]);
    const shown = (t: Tester) => t.send(3, OWN).d.activities.map(({ name }: any) => name);

    test("nothing changes with default settings", () => {
        sees(runPlugin(ignoreActivities), OWN, OWN);
    });

    test("hides a type and keeps the rest of the presence", () => {
        sees(runPlugin(ignoreActivities, { ignoreListening: true }), OWN, presence("online", 0, [GAME, CUSTOM_STATUS]));
    });

    test("a changed setting counts at once", () => {
        const t = runPlugin(ignoreActivities);
        t.signIn(ME);
        t.send(3, OWN);
        t.set("ignorePlaying", true);
        assert.deepEqual(takeSent(t).activities, (OWN.activities as unknown[]).slice(1));
        t.set("ignorePlaying", false);
        assert.deepEqual(takeSent(t), OWN);
    });

    test("every type has its switch", () => {
        const activities = [0, 1, 2, 3, 4, 5].map(type => ({ type }));
        for (const [key, type] of Object.entries({ ignorePlaying: 0, ignoreStreaming: 1, ignoreListening: 2, ignoreWatching: 3, ignoreCompeting: 5 })) {
            const { d } = runPlugin(ignoreActivities, { [key]: true }).send(3, { activities });
            assert.deepEqual(d.activities, activities.filter(activity => activity.type !== type), key);
        }
    });

    test("the list wins over the types", () => {
        const t = runPlugin(ignoreActivities, { ignorePlaying: true, idsList: "5, 111" });
        assert.deepEqual(shown(t), ["Game", "Spotify", "Custom Status"]);
        t.set("ignorePlaying", false);
        t.set("listMode", "blacklist");
        assert.deepEqual(shown(t), ["Spotify", "Custom Status"]);
    });

    test("odd frames pass untouched", () => {
        const t = runPlugin(ignoreActivities, { ignorePlaying: true });
        for (const d of [null, {}, { activities: null }, { activities: [null, 1, {}] }]) sees(t, d, d);
    });

    test("works with what ETF frames hold", () => {
        const t = runPlugin(ignoreActivities, { ignorePlaying: true, idsList: "1170000000000000000" });
        const listed = { type: 0, application_id: 1170000000000000000n }, music = { type: 2, name: "x" };
        sees(t, { activities: [{ type: 0 }, listed, music] }, { activities: [listed, music] });
    });
});

describe("ServerInfo", () => {
    const GUILD = "1015060230222131221", CHANNEL = "5", OWNER = "343383572805058560";
    const guild = (changes: object = {}) => ({
        id: GUILD, name: "Vencord", description: "A client mod", owner_id: OWNER,
        vanity_url_code: "vencord", preferred_locale: "en-US", verification_level: 3,
        premium_subscription_count: 14, premium_tier: 3, approximate_member_count: 61234,
        roles: [{ id: GUILD, name: "@everyone" }, { id: "1", name: "Mod" }, { id: "2", name: "Bot" }], ...changes
    });
    const relationship = (id: number | string, type: number, username: string, user_ignored = false) =>
        ({ id: String(id), type, user_ignored, user: { id: String(id), username, global_name: null } });

    const user = (id: string, username: string) => ({ id, username, global_name: null });

    /** Sends a command in a channel of the server, with these answers to GET. `answer` comes once Discord told everything. */
    async function commanded(content: string, answers: Record<string, unknown> = {}, ready: Record<string, unknown> = {}) {
        const t = runPlugin(serverInfo);
        for (const [route, answer] of Object.entries({ [`/channels/${CHANNEL}`]: { id: CHANNEL, guild_id: GUILD }, ...answers })) t.answers[`GET ${route}`] = answer;
        t.signIn("7", ready);
        const answer = t.command(content);
        await t.pass();
        return { ...t, answer };
    }
    const withRelationships = (list: unknown) => commanded(".serverpeople", {}, { relationships: list });
    const chunk = (t: Pick<Tester, "dispatch">, nonce: unknown, ids: unknown[]) => assert.equal(t.dispatch("GUILD_MEMBERS_CHUNK", {
        guild_id: GUILD, members: ids.map(id => ({ user: { id }, roles: [] })), chunk_index: 0, chunk_count: 1, nonce
    }).outcome, "pass");
    const linesOf = (message: any) => message.embeds[0].description.split("\n");
    const fieldsOf = (message: any) => Object.fromEntries(message.embeds[0].fields.map(({ name, value }: any) => [name, value]));

    test("info shows every field", async () => {
        const t = await commanded(".serverinfo", {
            [`/guilds/${GUILD}?with_counts=true`]: guild(),
            [`/users/${OWNER}`]: user(OWNER, "vending.machine"),
            [`/guilds/${GUILD}/members/7`]: { joined_at: "2023-02-09T18:01:02.345000+00:00" },
            [`/guilds/${GUILD}/channels`]: [{ id: "1", type: 4 }, { id: "2", type: 0 }]
        });
        const answer = await t.answer;
        assert.deepEqual([answer!.flags, answer!.mentions, answer!.embeds[0].title, answer!.embeds[0].description], [64, [user(OWNER, "vending.machine")], "Vencord", "A client mod"]);
        assert.deepEqual(fieldsOf(answer), {
            Owner: `<@${OWNER}>`, Created: "2022-09-02", Joined: "2023-02-09", Members: "61234", Channels: "2", Roles: "2",
            Boosts: "14 (Level 3)", Verification: "High", Vanity: "discord.gg/vencord", Locale: "en-US"
        });
        assert.deepEqual([t.sent, t.notifications], [[], []]);
    });

    test("info asks only for what the client does not know", async () => {
        const known = { id: GUILD, name: "Vencord", channels: [{ id: CHANNEL, type: 0 }, { id: "6", type: 2 }], threads: [{ id: "8", type: 11, parent_id: CHANNEL }], members: [{ user: { id: "7", username: "me" }, joined_at: "2023-02-09T18:01:02.345000+00:00" }] };
        const t = await commanded(".serverinfo", { [`/guilds/${GUILD}?with_counts=true`]: guild() }, { guilds: [known], users: [user(OWNER, "vending.machine")] });
        const { Joined, Channels } = fieldsOf(await t.answer);
        assert.deepEqual([Joined, Channels], ["2023-02-09", "2"], "a thread is no channel");
        assert.deepEqual(t.calls.map(({ call }) => call), [`GET /guilds/${GUILD}?with_counts=true`]);
    });

    test("info marks what is missing", async () => {
        const bare = guild({ vanity_url_code: null, description: null, premium_subscription_count: null, verification_level: 9 });
        const answer = await (await commanded(".serverinfo", { [`/guilds/${GUILD}?with_counts=true`]: bare })).answer;
        const { Joined, Channels, Boosts, Verification, Vanity } = fieldsOf(answer);
        assert.deepEqual([answer!.mentions, answer!.embeds[0].description, Joined, Channels, Boosts, Verification, Vanity], [[], "", "?", "?", "0 (Level 3)", "?", "-"]);
    });

    test("says so when Discord refuses, and outside servers", async () => {
        for (const content of [".serverinfo", ".serverpeople"]) {
            for (const [answers, expected] of [
                [{}, content === ".serverinfo" ? /^Discord did not give/ : /^$/], [{ [`/channels/${CHANNEL}`]: 403 }, /^Discord did not say which server/],
                [{ [`/channels/${CHANNEL}`]: { id: CHANNEL, type: 1 } }, /^This is not a server\.$/]
            ] as const) {
                const t = await commanded(content, answers);
                assert.match((await t.answer)!.content, expected);
                assert.deepEqual(t.sent, []);
            }
        }
    });

    test("people are the relationships that are in the server", async () => {
        const t = await withRelationships([
            relationship(11, 1, "ann"), relationship(12, 1, "ben", true), relationship(13, 2, "cat"),
            relationship(14, 1, "dan"), relationship(15, 3, "request"), relationship(16, 0, "eve", true)
        ]);
        const d = takeSent(t, 8);
        assert.deepEqual([d.guild_id, d.user_ids], [[GUILD], ["11", "12", "13", "14", "16"]]);

        // The client's own requests are answered with the same event
        chunk(t, "client", ["14"]);
        chunk(t, null, ["14"]);
        chunk(t, d.nonce, ["11", "12", "13"]);
        const answer = await t.answer;
        assert.deepEqual(linesOf(answer), ["**Friends (2)**: <@11> <@12>", "**Blocked (1)**: <@13>", "**Ignored (1)**: <@12>"]);
        assert.deepEqual(answer!.mentions.map(({ username }: any) => username), ["ann", "ben", "cat"]);
        assert.deepEqual([answer!.flags, t.notifications], [64, []]);
        assert.deepEqual(t.calls.map(({ call }) => call), [`GET /channels/${CHANNEL}`], "the client has the friend list");
    });

    test("asks in hundreds, waits for every answer and names up to 50", async () => {
        const t = await withRelationships(Array.from({ length: 150 }, (_, i) => relationship(i + 1, 1, `u${i + 1}`)));
        assert.deepEqual(t.sent.map(({ d }) => d.user_ids.length), [100, 50]);
        const { nonce } = t.sent[0].d;
        assert.ok(Buffer.byteLength(nonce) <= 32, "Discord's limit");
        chunk(t, nonce, Array.from({ length: 49 }, (_, i) => String(i + 1)));
        chunk(t, nonce, ["101", "102", "103"]);
        const [friends, ...others] = linesOf(await t.answer);
        assert.match(friends, /^\*\*Friends \(52\)\*\*: <@1> .* <@101> and 2 more$/);
        assert.deepEqual(others, ["**Blocked (0)**", "**Ignored (0)**"]);
    });

    test("no relationships need no question", async () => {
        const t = await withRelationships([]);
        assert.deepEqual(t.sent, []);
        assert.deepEqual(linesOf(await t.answer), ["**Friends (0)**", "**Blocked (0)**", "**Ignored (0)**"]);
    });

    test("says so when no answer comes, and ignores a late one", async () => {
        const t = await withRelationships([relationship(11, 1, "ann")]);
        const { nonce } = takeSent(t, 8);
        await t.pass(5000);
        const placeholder = await t.answer;
        assert.match(placeholder!.content, /still working/);
        await t.pass(5000);
        chunk(t, nonce, ["11"]);
        assert.deepEqual(t.dispatched.map(({ t: event, d }) => [event, d.id, d.content]), [["MESSAGE_UPDATE", placeholder!.id, "Discord did not say who is in this server. Try again later."]]);
    });

    test("every question gets its own answer", async () => {
        const t = await withRelationships([relationship(11, 1, "ann")]);
        const later = t.command(".serverpeople");
        await t.pass();
        const [first, second] = t.sent.map(({ d }) => d.nonce);
        chunk(t, second, []);
        chunk(t, first, ["11"]);
        assert.deepEqual([linesOf(await t.answer)[0], linesOf(await later)[0]], ["**Friends (1)**: <@11>", "**Friends (0)**"]);
    });

    test("odd answers do no harm", async () => {
        for (const content of [".serverinfo", ".serverpeople"]) {
            for (const body of [null, [null, {}, 1, { id: null, type: 1 }, { id: "x", user: null }], { roles: null, owner_id: null }]) {
                const t = await commanded(content, { [`/guilds/${GUILD}?with_counts=true`]: body }, { relationships: Array.isArray(body) ? body : [] });
                const answer = await t.answer;
                assert.ok(answer!.content || answer!.embeds.length);
                assert.deepEqual(t.sent, []);
            }
        }
        const t = await withRelationships([{ ...relationship(11, 1, "ann"), user: null }]);
        const { nonce } = takeSent(t, 8);
        for (const d of [undefined, null, { nonce: 1, members: null }]) t.dispatch("GUILD_MEMBERS_CHUNK", d);
        t.dispatch("GUILD_MEMBERS_CHUNK", { nonce, members: [null, { user: null }, { user: { id: "11" } }] });
        assert.equal(linesOf(await t.answer)[0], "**Friends (1)**: <@11>");
    });

    test("works with what ETF frames hold", async () => {
        const t = await withRelationships([relationship(OWNER, 1, "ven"), relationship(12, 2, "ben")]);
        chunk(t, takeSent(t, 8).nonce, [BigInt(OWNER)]);
        assert.equal(linesOf(await t.answer)[0], `**Friends (1)**: <@${OWNER}>`);
    });

    test("members the client asked for pass quickly", async () => {
        const t = await withRelationships([]);
        const start = performance.now();
        chunk(t, undefined, Array(6000).fill("11"));
        assert.ok(performance.now() - start < 1000);
    });
});

describe("VcNarrator", () => {
    const GUILD = "100";
    const user = (id: string, username: string, global_name: string | null) => ({ id, username, global_name });

    /** A signed-in client: Ann is already in General, and there is a group and a direct message. */
    function signedIn(settings: Record<string, unknown> = {}) {
        const t = runPlugin(vcNarrator, settings);
        t.signIn(ME, {
            session_id: "here", user: user(ME, "me", "Myself"), users: [user("2", "ann", "Ann A"), user("3", "bob", null)],
            private_channels: [{ id: "30", type: 3, name: "The gang", recipient_ids: ["2", "3"] }, { id: "31", type: 1, recipient_ids: ["2"] }],
            guilds: [{
                id: GUILD, channels: [
                    { id: "10", type: 2, name: "General" }, { id: "11", type: 2, name: "🎮 Gaming" },
                    { id: "12", type: 13, name: "Town hall" }, { id: "13", type: 0, name: "text" }
                ]
            }]
        });
        t.dispatch("READY_SUPPLEMENTAL", { guilds: [{ id: GUILD, voice_states: [{ user_id: "2", channel_id: "10", session_id: "a" }] }] });
        return t;
    }

    function state(id: string, channel_id: string | null, changes: object = {}): any {
        const [username, global_name, nick] = id === ME ? ["me", "Myself", "Boss"] : id === "2" ? ["ann", "Ann A", "Annie"] : ["bob", null, null];
        return {
            guild_id: GUILD, user_id: id, channel_id, session_id: id === ME ? "here" : "other",
            self_mute: false, self_deaf: false, mute: false, deaf: false, member: { nick, user: user(id, username!, global_name) }, ...changes
        };
    }
    /** What one event makes the plugin say. */
    function said(t: Tester, event: string, d: unknown, from: Pick<Tester, "dispatch"> = t) {
        assert.equal(from.dispatch(event, d).outcome, "pass");
        return t.notifications.splice(0).map(({ title, body }) => {
            assert.equal(title, "VcNarrator");
            return body;
        });
    }
    const voice = (t: Tester, id: string, channel: string | null) => said(t, "VOICE_STATE_UPDATE", state(id, channel));

    test("tells joins, moves and leaves of your channel", () => {
        const t = signedIn();
        assert.deepEqual(voice(t, ME, "10"), ["joined"]);
        assert.deepEqual(voice(t, "3", "10"), ["bob joined"]);
        assert.deepEqual(voice(t, "2", "11"), ["ann moved to Gaming"]);
        assert.deepEqual(voice(t, "2", "10"), ["ann moved to General"]);
        assert.deepEqual(voice(t, "3", null), ["bob left"]);
        assert.deepEqual(voice(t, ME, "11"), ["moved to Gaming"]);
        assert.deepEqual(voice(t, ME, null), ["left"]);
    });

    test("other channels are not told", () => {
        const t = signedIn();
        assert.deepEqual(voice(t, "3", "10"), [], "you are not in voice");
        voice(t, ME, "10");
        voice(t, "3", null);
        assert.deepEqual(voice(t, "3", "11"), []);
        assert.deepEqual(voice(t, "3", null), []);
        voice(t, ME, null);
        assert.deepEqual(voice(t, "2", null), []);
    });

    test("a change without a move is told for you only", () => {
        const t = signedIn({ sayOwnName: true });
        const say = (id: string, self_mute: boolean, self_deaf: boolean) => said(t, "VOICE_STATE_UPDATE", state(id, "10", { self_mute, self_deaf }));
        assert.deepEqual(say(ME, true, false), ["me joined"]);
        assert.deepEqual(say(ME, false, false), ["unmuted"]);
        assert.deepEqual(say(ME, true, false), ["muted"]);
        assert.deepEqual(say(ME, true, true), ["deafened"]);
        assert.deepEqual(say(ME, true, false), ["undeafened"]);
        assert.deepEqual(say(ME, true, false), []);
        assert.deepEqual(say("2", true, true), [], "Ann was there before you");
    });

    test("your other devices are ignored", () => {
        const t = signedIn(), phone = state(ME, "10", { session_id: "phone" });
        assert.deepEqual(said(t, "VOICE_STATE_UPDATE", phone), []);
        assert.deepEqual(voice(t, "3", "10"), []);

        assert.deepEqual(voice(t, ME, "10"), ["joined"]);
        assert.deepEqual(voice(t, "3", null), ["bob left"]);
        assert.deepEqual(said(t, "VOICE_STATE_UPDATE", phone), []);
        assert.deepEqual(voice(t, "3", "10"), [], "the phone took the call");
    });

    test("stage channels are silent", () => {
        const t = signedIn();
        assert.deepEqual(voice(t, ME, "12"), []);
        assert.deepEqual(voice(t, "3", "12"), []);
        assert.deepEqual(voice(t, ME, "10"), ["moved to General"]);
        assert.deepEqual(voice(t, "2", "12"), ["ann moved to Town hall"]);
        voice(t, ME, "12");
        assert.deepEqual(voice(t, ME, null), [], "leaving a stage");
    });

    test("a server that comes back replaces who was there", () => {
        const t = signedIn();
        voice(t, ME, "10");
        t.dispatch("GUILD_CREATE", { id: GUILD, voice_states: [] });
        assert.deepEqual(voice(t, "2", "10"), ["ann joined"], "Ann left while the server was away");
    });

    test("odd frames are ignored", () => {
        const t = signedIn();
        voice(t, ME, "10");
        for (const event of ["READY", "READY_SUPPLEMENTAL", "GUILD_CREATE", "CALL_CREATE", "PASSIVE_UPDATE_V2", "CHANNEL_UPDATE", "CHANNEL_RECIPIENT_ADD", "VOICE_STATE_UPDATE", "VOICE_STATE_UPDATE_BATCH"]) {
            for (const d of [null, [], {}, { guilds: null, users: [null], user: null, voice_states: [null, {}], channels: [{ id: null }], member: null }]) {
                assert.deepEqual(said(t, event, d), [], event);
            }
        }
        assert.deepEqual(voice(t, "3", "10"), ["bob joined"]);
        assert.deepEqual(said(t, "VOICE_STATE_UPDATE", state("3", null, { member: null })), ["bob left"]);
    });

    test("two accounts do not mix", () => {
        const t = signedIn(), other = t.connect();
        voice(t, ME, "10");
        other.signIn("9", { session_id: "nine" });
        assert.deepEqual(said(t, "VOICE_STATE_UPDATE", state("3", "10"), other), []);
        assert.deepEqual(voice(t, "3", "10"), ["bob joined"]);
    });

    test("your messages and all placeholders", () => {
        const t = signedIn({ sayOwnName: true, leaveMessage: "", joinMessage: "{{USER}}/{{DISPLAY_NAME}}/{{NICKNAME}} in {{CHANNEL}}" });
        assert.deepEqual(voice(t, ME, "10"), ["me/Myself/Boss in General"]);
        assert.deepEqual(voice(t, "3", "10"), ["bob/bob/bob in General"]);
        assert.deepEqual(voice(t, "3", null), []);
        t.set("sayOwnName", false);
        voice(t, ME, null);
        assert.deepEqual(voice(t, ME, "10"), ["// in General"]);
    });

    test("names are cleaned", () => {
        const t = signedIn({ joinMessage: "{{USER}}" });
        voice(t, ME, "10");
        const join = (username: string) => {
            voice(t, "3", null);
            return said(t, "VOICE_STATE_UPDATE", state("3", "10", { member: { user: user("3", username, null) } })).join();
        };
        assert.equal(join("✨ Zoë__K___ (2) 🅰"), "Zoë_K_ (2)");
        assert.equal(join("𝓥𝕖𝐧 ＡＢ ⓧ ℬ 𝟗"), "Ven AB x B 9");
        assert.equal(join("محمد Ali"), "محمد Ali");
        assert.equal(join("🔥🔥"), "Someone");
        assert.equal(join("{{CHANNEL}} $&"), "{{CHANNEL}} &", "a name is not a template");
        t.set("latinOnly", true);
        assert.equal(join("محمد Zoë"), "Zoë");
        assert.equal(join("محمد"), "Someone");
    });

    test("calls outside servers use the names from READY", () => {
        const t = signedIn({ joinMessage: "{{DISPLAY_NAME}} joined {{CHANNEL}}" });
        const call = (user_id: string, channel_id: string | null) =>
            said(t, "VOICE_STATE_UPDATE", { user_id, channel_id, session_id: user_id === ME ? "here" : "x" });
        t.dispatch("CALL_CREATE", { channel_id: "30", voice_states: [{ user_id: "2", channel_id: "30" }] });
        assert.deepEqual(call(ME, "30"), ["joined The gang"]);
        assert.deepEqual(call("2", null), ["ann left"]);
        t.dispatch("CHANNEL_RECIPIENT_ADD", { channel_id: "30", user: user("4", "cat", "Cat") });
        assert.deepEqual(call("4", "30"), ["Cat joined The gang"]);
        assert.deepEqual(call("5", "30"), ["Someone joined The gang"]);
        call(ME, null);
        assert.deepEqual(call(ME, "31"), ["joined channel"]);
    });

    test("changing servers, their order, and background updates", () => {
        const t = signedIn();
        t.dispatch("GUILD_CREATE", { id: "200", channels: [{ id: "20", type: 2, name: "Old" }], voice_states: [{ user_id: "3", channel_id: "20" }] });
        t.dispatch("CHANNEL_UPDATE", { id: "20", guild_id: "200", type: 2, name: "New" });
        t.dispatch("PASSIVE_UPDATE_V2", { guild_id: GUILD, updated_voice_states: [{ user_id: "3", channel_id: "11" }], removed_voice_states: ["2"] });
        voice(t, ME, "10");
        assert.deepEqual(voice(t, "2", "10"), ["ann joined"]);
        assert.deepEqual(voice(t, "3", "10"), ["bob moved to General"]);

        const elsewhere = { guild_id: "200" };
        assert.deepEqual(said(t, "VOICE_STATE_UPDATE", state(ME, "20", elsewhere)), ["moved to New"]);
        assert.deepEqual(voice(t, ME, null), [], "the late goodbye of the old server");
        assert.deepEqual(said(t, "VOICE_STATE_UPDATE", state("3", null, elsewhere)), ["bob left"]);
    });

    test("a batch tells every change", () => {
        const t = signedIn();
        voice(t, ME, "10");
        assert.deepEqual(said(t, "VOICE_STATE_UPDATE_BATCH", { guild_id: GUILD, voice_states: [state("2", null), state("3", "10")] }), ["ann left", "bob joined"]);
    });

    test("nothing is said before the client signs in", () => {
        const t = runPlugin(vcNarrator);
        assert.deepEqual(voice(t, ME, "10"), []);
        assert.deepEqual(voice(t, "3", "10"), []);
    });

    test("every change is told, however many there are", () => {
        const t = signedIn();
        voice(t, ME, "10");
        for (let i = 0; i < 10; i++) {
            assert.deepEqual(voice(t, "3", "10"), [i ? "bob moved to General" : "bob joined"]);
            assert.deepEqual(voice(t, "3", "11"), ["bob moved to Gaming"]);
        }
    });

    test("still knows who is where after a reconnect", () => {
        const t = signedIn();
        voice(t, ME, "10");
        t.close();
        const next = t.connect();
        next.send(6, { session_id: "here" });
        assert.deepEqual(said(t, "VOICE_STATE_UPDATE", state("2", null), next), ["ann left"]);
    });

    test("works with what ETF frames hold", () => {
        const t = runPlugin(vcNarrator);
        const general = 1_000_000_000_000_000_010n;
        t.dispatch("READY", {
            session_id: "here", user: { id: 1, username: "me" },
            guilds: [{ id: 100, channels: [{ id: general, type: 2, name: "Général" }] }]
        });
        const say = (id: number, channel_id: unknown, username: string, self_mute = false) => said(t, "VOICE_STATE_UPDATE", {
            guild_id: 100, user_id: id, channel_id, session_id: "here", self_mute, self_deaf: false,
            member: { nick: null, user: { id, username, global_name: null } }
        });
        assert.deepEqual(say(1, general, "me"), ["joined"]);
        assert.deepEqual(say(1, general, "me", true), ["muted"]);
        say(3, 5, "bob");
        assert.deepEqual(say(3, general, "bob"), ["bob moved to Général"]);
        assert.deepEqual(say(3, null, "bob"), ["bob left"]);
    });

    test("reads a large READY", () => {
        const t = runPlugin(vcNarrator);
        const guilds = Array.from({ length: 100 }, (_, g) => ({
            id: String(g), channels: Array.from({ length: 60 }, (_, c) => ({ id: String(g * 1000 + c), type: 2, name: `Voice ${g * 1000 + c}`, permission_overwrites: [] }))
        }));
        t.signIn(ME, { session_id: "here", guilds });
        voice(t, ME, "10");
        assert.deepEqual(voice(t, ME, "99059"), ["moved to Voice 99059"]);
    });

    test("the settings show the placeholders", () => {
        assert.ok(vcNarrator.settings!.joinMessage.description.includes("{{USER}}, {{DISPLAY_NAME}}, {{NICKNAME}} and {{CHANNEL}}"));
    });
});

test("the fake clock is put back", () => mock.timers.reset());
