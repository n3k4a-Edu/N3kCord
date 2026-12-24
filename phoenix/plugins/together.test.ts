/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { afterEach, describe, mock, test } from "node:test";

import { runPlugin, runPlugins } from "../engine/testing.ts";
import type { PhoenixPlugin } from "../engine/types.ts";
import callTimer from "./callTimer.ts";
import dontRoundMyTimestamps from "./dontRoundMyTimestamps.ts";
import hideMedia from "./hideMedia.ts";
import imageFilename from "./imageFilename.ts";
import memberCount from "./memberCount.ts";
import messageLogger from "./messageLogger.ts";
import noMosaic from "./noMosaic.ts";
import serverListIndicators from "./serverListIndicators.ts";
import showConnections from "./showConnections.ts";
import showTimeoutDuration from "./showTimeoutDuration.ts";
import spotifyControls from "./spotifyControls.ts";
import typingTweaks from "./typingTweaks.ts";

const id = (n: number) => String(300_000_000_000_000_000n + BigInt(n));
const ME = id(1), ANN = id(2), OTHER_ME = id(3), GUILD = id(10), CHANNEL = id(20), VOICE = id(21), MESSAGE = id(200);
const HISTORY = `/channels/${CHANNEL}/messages`;
const DAY = 24 * 60 * 60_000;

const ann = { id: ANN, username: "ann", global_name: null };
const message = (more: object = {}) => ({ id: MESSAGE, type: 0, channel_id: CHANNEL, author: ann, content: "hi", attachments: [] as object[], embeds: [] as object[], mentions: [], flags: 0, edited_timestamp: null, ...more });
const ready = () => ({
    guilds: [{
        id: GUILD, properties: { name: "Guild", owner_id: ME }, member_count: 5, roles: [{ id: GUILD, name: "@everyone", position: 0, color: 0, permissions: "1024" }],
        channels: [{ id: CHANNEL, type: 0, name: "general" }, { id: VOICE, type: 2, name: "Voice" }]
    }],
    merged_members: [[{ user_id: ME, roles: [] }]], users: [ann]
});
afterEach(() => mock.restoreAll());

function start(...plugins: PhoenixPlugin<any>[]) {
    const t = runPlugins(plugins);
    t.signIn(ME, ready());
    return Object.assign(t, { load: (...messages: object[]) => t.response("GET", HISTORY, messages).body });
}

describe("MessageLogger does not take what other plugins changed for an edit", () => {
    test("a timeout that began and ended", () => {
        const t = start(showTimeoutDuration, messageLogger);
        t.load(message());
        t.dispatch("GUILD_MEMBER_UPDATE", { guild_id: GUILD, user: ann, roles: [], communication_disabled_until: "2025-12-24T11:00:00Z" });
        assert.equal(t.load(message())[0].content, "hi\n-# timeout ends <t:1766574000:R>");
        t.dispatch("GUILD_MEMBER_UPDATE", { guild_id: GUILD, user: ann, roles: [], communication_disabled_until: null });
        assert.equal(t.load(message())[0].content, "hi");
        assert.equal(t.load(message({ content: "bye" }))[0].content, "-# hi (edited)\nbye", "a real one is still logged");
    });

    test("the link of a GIF, which comes with its embed", () => {
        const t = start(imageFilename, messageLogger), content = "https://tenor.com/view/x";
        t.dispatch("MESSAGE_CREATE", message({ content }));
        assert.equal(t.dispatch("MESSAGE_UPDATE", message({ content, embeds: [{ type: "gifv", url: content }] })).d.content, `${content}\n-# <${content}>`);
        assert.equal(t.dispatch("MESSAGE_DELETE", { id: MESSAGE, channel_id: CHANNEL }).d.content, `${content}\n-# <${content}>\n-# (deleted)`);
    });

    test("a time that is longer ago now", () => {
        const t = start(dontRoundMyTimestamps, messageLogger), old = message({ content: "<t:1766000000:R>" });
        t.load(old);
        mock.timers.tick(3 * DAY);
        assert.equal(t.load(old)[0].content, "9 days ago (<t:1766000000:D>)");
    });

    test("media that is hidden stays hidden", async () => {
        const t = start(hideMedia, noMosaic, messageLogger);
        const whole = () => message({ attachments: [1, 2].map(n => ({ id: id(n), filename: `${n}.png`, url: "u", content_type: "image/png" })) });
        t.load(whole());
        t.answers[`GET ${HISTORY}?limit=1&around=${MESSAGE}`] = [whole()];
        await t.command(".hidemedia", { channel: CHANNEL, replyTo: MESSAGE });
        const [{ content, attachments, embeds }] = t.load(whole());
        assert.deepEqual([content, attachments, embeds], ["hi\n-# Media hidden", [], []]);
        await t.command(".hidemedia", { channel: CHANNEL, replyTo: MESSAGE });
        const [shown] = t.load(whole());
        assert.deepEqual([shown.content, shown.attachments.length, shown.embeds.length], ["hi", 0, 2]);
    });
});

test("nothing is added to a message or profile before it is known whose account it is", () => {
    // The client can load a channel while it still connects. Editing sends back what it shows
    const own = message({ author: { id: ME, username: "me" }, attachments: [{ id: id(5), filename: "a.png", url: "https://cdn.discordapp.com/a.png" }] });
    assert.equal(runPlugin(imageFilename).response("GET", HISTORY, [own]).outcome, "pass");
    const profile = { user: { id: ME, username: "me" }, user_profile: { bio: "Mine" }, connected_accounts: [{ type: "github", id: "1", name: "me" }] };
    assert.equal(runPlugin(showConnections).response("GET", `/users/${ME}/profile`, profile).outcome, "pass");
});

describe("what an account showed in the overlay goes with it", () => {
    const drawing: [PhoenixPlugin<any>, string][] = [[callTimer, "timer"], [memberCount, "count"], [serverListIndicators, "counts"], [spotifyControls, "track"], [spotifyControls, "progress"], [typingTweaks, "typing"]];
    /** Makes every one of them show something. */
    function use(t: Pick<ReturnType<typeof start>, "dispatch" | "send">, user = ME) {
        t.dispatch("VOICE_STATE_UPDATE", { user_id: user, session_id: `session of ${user}`, channel_id: VOICE, guild_id: GUILD });
        t.dispatch("SESSIONS_REPLACE", [{ session_id: "x", activities: [{ type: 2, name: "Spotify", details: "Song", timestamps: { start: Date.now(), end: Date.now() + DAY } }] }]);
        t.dispatch("READY_SUPPLEMENTAL", { merged_presences: { friends: [] } });
        t.send(14, { guild_id: GUILD, channels: { [CHANNEL]: [[0, 99]] } });
        t.dispatch("TYPING_START", { channel_id: CHANNEL, guild_id: GUILD, user_id: ANN, member: { user: ann, roles: [] } });
    }

    for (const [plugin, item] of drawing) {
        test(`${plugin.name}: ${item}`, async () => {
            mock.method(globalThis, "fetch", async () => new Response(null, { status: 404 }));
            const t = start(plugin), key = `${plugin.name}/${item}`;
            use(t);
            await t.pass();
            assert.ok(t.overlay[key]);
            // The computer slept for too long to go on with the session, so the client starts a new one
            t.close();
            const next = t.connect();
            next.signIn(ME, ready());
            await t.pass();
            assert.equal(t.overlay[key], undefined);
            next.dispatch("SESSIONS_REPLACE", []);

            // Another account has shown something since, which stays when the first one is forgotten
            use(next);
            next.close();
            const other = t.connect();
            other.signIn(OTHER_ME, ready());
            use(other, OTHER_ME);
            await t.pass();
            await t.pass(5 * 60_000);
            if (item !== "typing") assert.ok(t.overlay[key], "the item of the other account is gone");
        });
    }
});
