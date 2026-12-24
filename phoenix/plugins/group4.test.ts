/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";
import { afterEach, mock, test } from "node:test";
import { deflateSync } from "node:zlib";

import { NOW, runPlugin, runPlugins } from "../engine/testing.ts";
import type { Setting } from "../engine/types.ts";
import { escapeText } from "./_shared.ts";
import callTimer from "./callTimer.ts";
import imageZoom from "./imageZoom.ts";
import loadingQuotes from "./loadingQuotes.ts";
import memberCount from "./memberCount.ts";
import noF1 from "./noF1.ts";
import oneko from "./oneko.ts";
import petpet, { createGif, readPng } from "./petpet.ts";
import pictureInPicture from "./pictureInPicture.ts";
import serverListIndicators from "./serverListIndicators.ts";
import { type Helper, windows } from "./shared/keys.ts";
import { withBigintIds } from "./shared/messages.ts";
import { avatarUrl, formatDuration } from "./shared/overlay.ts";
import { browser } from "./shared/pages.ts";
import spotifyControls from "./spotifyControls.ts";
import spotifyShareCommands from "./spotifyShareCommands.ts";
import typingTweaks from "./typingTweaks.ts";
import voiceMessages, { getWaveform, webmToOgg } from "./voiceMessages.ts";

type Tester = ReturnType<typeof runPlugins>;

const ME = "100000000000000001", ALI = "100000000000000002", ZOE = "100000000000000003", BOB = "100000000000000004", EVE = "100000000000000005";
const GUILD = "200000000000000001", OTHER_GUILD = "200000000000000002";
const CHANNEL = "300000000000000001", VOICE = "300000000000000002", HIDDEN = "300000000000000003", DM = "300000000000000004";
const RED = "400000000000000001", MESSAGE = "500000000000000001";
const SESSION = `session of ${ME}`;

const user = (id: string, username: string, more = {}) => ({ id, username, global_name: null, avatar: null, ...more });
const READY = {
    guilds: [{
        id: GUILD, name: "Tom & <Co>", owner_id: "1", member_count: 5678, joined_at: "2020-01-01T00:00:00.000Z",
        roles: [{ id: GUILD, name: "@everyone", color: 0, position: 0, permissions: "1024" }, { id: RED, name: "Red", color: 0xff0000, position: 1, permissions: "0" }],
        channels: [
            { id: CHANNEL, name: "general", type: 0 }, { id: VOICE, name: "voice", type: 2 },
            { id: HIDDEN, name: "hidden", type: 2, permission_overwrites: [{ id: GUILD, type: 0, allow: "0", deny: "1024" }] }
        ]
    }],
    merged_members: [[{ user_id: ME, roles: [] }]],
    private_channels: [{ id: DM, type: 1, recipients: [user(ALI, "ali")] }],
    relationships: [{ id: ALI, type: 1, nickname: "Aloosh", user: user(ALI, "ali") }, { id: ZOE, type: 1, user: user(ZOE, "zoe") }, { id: EVE, type: 2, user: user(EVE, "eve") }]
};

/** Runs a test with ids as JSON has them and as ETF does. */
function bothForms(name: string, run: (form: <T>(d: T) => T) => unknown) {
    test(`${name} (JSON)`, async () => { await run(d => d); });
    test(`${name} (ETF)`, async () => { await run(d => withBigintIds(structuredClone(d)) as typeof d); });
}

/** Signs in with ids in either form. */
const signIn = (t: Pick<Tester, "dispatch">, form: <T>(d: T) => T) => t.dispatch("READY", form({ v: 9, user: user(ME, "me"), session_id: SESSION, ...READY }));

/** The text in a picture that the overlay shows. */
function drawn(t: Tester, key: string) {
    const image = t.overlay[key]?.image;
    if (!image) return null;
    const svg = Buffer.from(image.slice("data:image/svg+xml;base64,".length), "base64").toString();
    return { svg, text: svg.replace(/<style>[^]*<\/style>/, "").replace(/<[^>]+>/g, "").replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code))) };
}

interface Call { url: string; method: string; headers: Record<string, string>; body: any; }
/** Answers requests to the internet. Returns what was asked for. */
function useInternet(answer: (call: Call) => Response) {
    const calls: Call[] = [];
    mock.method(globalThis, "fetch", async (url: string, { method = "GET", headers = {}, body }: any = {}) => {
        const call = { url: String(url), method, headers, body };
        calls.push(call);
        return answer(call);
    });
    return calls;
}
const imageAnswer = (bytes: Uint8Array = Buffer.from("png")) => new Response(bytes as BodyInit, { headers: { "Content-Type": "image/png" } });

afterEach(() => mock.restoreAll());

test("every plugin has what the settings page needs", () => {
    for (const plugin of [callTimer, imageZoom, loadingQuotes, memberCount, noF1, oneko, petpet, pictureInPicture, serverListIndicators, spotifyControls, spotifyShareCommands, typingTweaks, voiceMessages]) {
        assert.equal(plugin.vencord, plugin.name);
        assert.equal(plugin.authors[0], "n3k4a-Edu");
        assert.ok(plugin.authors.length > 1 && plugin.description);
        for (const [key, setting] of Object.entries<Setting>(plugin.settings ?? {})) {
            assert.ok(setting.description, key);
            if (setting.type === "select") assert.ok(setting.options.some(({ value }) => value === setting.default), key);
        }
        for (const { name, description } of plugin.commands ?? []) assert.ok(/^[a-z][a-z\d]*$/.test(name) && description);
    }
});

// CallTimer

test("CallTimer has Vencord's two formats", () => {
    const time = ((23 * 60 + 0) * 60 + 42) * 1000;
    assert.equal(formatDuration(30 * 86_400_000 + time), "30d 23:00:42");
    assert.equal(formatDuration(30 * 86_400_000 + time, true), "30d 23h 0m 42s");
    assert.equal(formatDuration(5000), "00:05");
    assert.equal(formatDuration(5000, true), "5s");
    assert.equal(formatDuration(3_600_000), "01:00:00");
});

bothForms("CallTimer runs while the user is in a call on this client", async form => {
    const t = runPlugin(callTimer), text = () => t.overlay["CallTimer/timer"]?.text;
    const state = (channel_id: string | null, more = {}) => t.dispatch("VOICE_STATE_UPDATE", form({ user_id: ME, guild_id: GUILD, channel_id, session_id: SESSION, ...more }));
    signIn(t, form);
    t.dispatch("VOICE_STATE_UPDATE", form({ user_id: ALI, guild_id: GUILD, channel_id: VOICE, session_id: "x" }));
    assert.equal(text(), undefined);

    state(VOICE);
    assert.equal(text(), "In voice for 00:00");
    await t.pass(61_000);
    assert.equal(text(), "In voice for 01:01");
    // A mute is no new call, and another channel is
    state(VOICE, { self_mute: true });
    assert.equal(text(), "In voice for 01:01");
    state(HIDDEN);
    assert.equal(text(), "In voice for 00:00");
    state(null);
    assert.equal(text(), undefined);
    await t.pass(5000);
    assert.equal(text(), undefined);
});

test("CallTimer takes the time from Discord, and follows its settings at once", async () => {
    const t = runPlugin(callTimer, { format: "human", corner: "top-left" });
    signIn(t, d => d);
    t.dispatch("VOICE_STATE_UPDATE", { user_id: ME, guild_id: null, channel_id: DM, session_id: SESSION, connected_at: NOW / 1000 - 3723 });
    assert.deepEqual(t.overlay["CallTimer/timer"], { id: "timer", place: "top-left", text: "In voice for 1h 2m 3s" });
    t.set("format", "stopwatch");
    t.set("corner", "bottom-left");
    assert.deepEqual(t.overlay["CallTimer/timer"], { id: "timer", place: "bottom-left", text: "In voice for 01:02:03" });
});

test("CallTimer leaves the user's other devices alone, and hides when one takes the call", () => {
    const t = runPlugin(callTimer), state = (channel_id: string | null, session_id: string) => t.dispatch("VOICE_STATE_UPDATE", { user_id: ME, guild_id: GUILD, channel_id, session_id });
    signIn(t, d => d);
    state(VOICE, "phone");
    assert.deepEqual(t.overlay, {});
    state(VOICE, SESSION);
    assert.ok(t.overlay["CallTimer/timer"]);
    state(null, "phone");
    assert.ok(t.overlay["CallTimer/timer"]);
    state(VOICE, "phone");
    assert.deepEqual(t.overlay, {});
});

test("CallTimer can be switched on during a call", () => {
    const t = runPlugin(callTimer);
    t.set("enabled", false);
    signIn(t, d => d);
    t.dispatch("VOICE_STATE_UPDATE", { user_id: ME, guild_id: GUILD, channel_id: VOICE, session_id: SESSION, connected_at: NOW / 1000 - 90 });
    assert.deepEqual(t.overlay, {});
    t.set("enabled", true);
    assert.equal(t.overlay["CallTimer/timer"].text, "In voice for 01:30");
    t.set("enabled", false);
    assert.deepEqual(t.overlay, {});
});

// LoadingQuotes

test("LoadingQuotes shows a quote until READY, and then it fades out", async () => {
    const t = runPlugin(loadingQuotes);
    const first = drawn(t, "LoadingQuotes/quote");
    assert.ok(first!.text.trim());
    signIn(t, d => d);
    const last = drawn(t, "LoadingQuotes/quote");
    assert.equal(last!.text, first!.text);
    assert.match(last!.svg, /animation: fade/);
    await t.pass(600);
    assert.deepEqual(t.overlay, {});
});

test("LoadingQuotes takes the user's own quotes, or none", () => {
    const own = runPlugin(loadingQuotes, { enablePluginPresetQuotes: false, additionalQuotes: "Fish & <chips>; ", additionalQuotesDelimiter: ";" });
    assert.equal(drawn(own, "LoadingQuotes/quote")!.text, "Fish & <chips>");
    const none = runPlugin(loadingQuotes, { enablePluginPresetQuotes: false });
    assert.match(drawn(none, "LoadingQuotes/quote")!.text, /What a buffoon you are/);
});

test("LoadingQuotes goes away on the sign-in screen, and does not come back with another connection or later", async () => {
    const t = runPlugin(loadingQuotes);
    await t.pass(20_000);
    assert.deepEqual(t.overlay, {});
    signIn(t, d => d);
    assert.deepEqual(t.overlay, {});
    t.connect();
    assert.deepEqual(t.overlay, {});
    t.set("enabled", false);
    t.set("enabled", true);
    assert.deepEqual(t.overlay, {});
});

// MemberCount

bothForms("MemberCount shows the server that is open", form => {
    const t = runPlugin(memberCount), text = () => t.overlay["MemberCount/count"]?.text;
    const voice = (user_id: string, channel_id: string | null) => t.dispatch("VOICE_STATE_UPDATE", form({ user_id, guild_id: GUILD, channel_id, session_id: "x" }));
    signIn(t, form);
    assert.equal(text(), undefined);
    t.send(37, { subscriptions: { [GUILD]: { channels: { [CHANNEL]: [[0, 99]] } } } });
    assert.equal(text(), "? online · 5,678 members");
    t.dispatch("GUILD_MEMBER_LIST_UPDATE", form({ guild_id: GUILD, id: "everyone", member_count: 5679, online_count: 1234, groups: [{ id: "online", count: 1200 }], ops: [] }));
    assert.equal(text(), "1,234 online · 5,679 members");
    voice(ALI, VOICE);
    // The user cannot see this channel
    voice(ZOE, HIDDEN);
    assert.equal(text(), "1,234 online · 5,679 members · 1 in voice");
    voice(ALI, null);
    assert.equal(text(), "1,234 online · 5,679 members");
    assert.equal(t.overlay["MemberCount/count"].place, "top-right");

    // None in a direct message, and there again after it
    t.send(13, form({ channel_id: DM }));
    assert.equal(text(), undefined);
    t.request("GET", `/channels/${CHANNEL}/messages`);
    assert.equal(text(), "1,234 online · 5,679 members");
    assert.deepEqual(t.calls, []);
});

test("MemberCount counts the groups if there is no number, and leaves other servers and voice out", () => {
    const t = runPlugin(memberCount, { voiceActivity: false });
    signIn(t, d => d);
    t.request("GET", `/channels/${CHANNEL}/messages`);
    t.dispatch("VOICE_STATE_UPDATE", { user_id: ALI, guild_id: GUILD, channel_id: VOICE, session_id: "x" });
    t.dispatch("GUILD_MEMBER_LIST_UPDATE", { guild_id: OTHER_GUILD, member_count: 2, online_count: 1, groups: [], ops: [] });
    t.dispatch("GUILD_MEMBER_LIST_UPDATE", { guild_id: GUILD, member_count: 10, groups: [{ id: RED, count: 3 }, { id: "online", count: 4 }, { id: "offline", count: 3 }], ops: [] });
    assert.equal(t.overlay["MemberCount/count"].text, "7 online · 10 members");
    t.set("voiceActivity", true);
    assert.equal(t.overlay["MemberCount/count"].text, "7 online · 10 members · 1 in voice");
});

// ServerListIndicators

bothForms("ServerListIndicators counts friends and servers", form => {
    const t = runPlugin(serverListIndicators, { mode: "both" }), text = () => t.overlay["ServerListIndicators/counts"]?.text;
    signIn(t, form);
    assert.equal(text(), "1 servers");
    t.dispatch("READY_SUPPLEMENTAL", form({ guilds: [], merged_presences: { guilds: [], friends: [{ user_id: ALI, status: "idle" }, { user_id: BOB, status: "online" }] } }));
    // Bob is none
    assert.equal(text(), "1 online\n1 servers");
    t.dispatch("PRESENCE_UPDATE", form({ user: { id: ZOE }, status: "dnd", activities: [] }));
    assert.equal(text(), "2 online\n1 servers");
    // What members of a server do is told apart
    t.dispatch("PRESENCE_UPDATE", form({ user: { id: ZOE }, guild_id: GUILD, status: "offline" }));
    assert.equal(text(), "2 online\n1 servers");
    t.dispatch("PRESENCE_UPDATE", form({ user: { id: ZOE }, status: "offline" }));
    t.dispatch("RELATIONSHIP_ADD", form({ id: BOB, type: 1, user: user(BOB, "bob") }));
    t.dispatch("RELATIONSHIP_REMOVE", form({ id: ALI, type: 1 }));
    assert.equal(text(), "1 online\n1 servers");
    t.dispatch("GUILD_CREATE", form({ id: OTHER_GUILD, name: "Other", roles: [], channels: [] }));
    assert.equal(text(), "1 online\n2 servers");
    t.dispatch("GUILD_DELETE", form({ id: GUILD }));
    assert.equal(text(), "1 online\n1 servers");
});

test("ServerListIndicators has Vencord's modes, and shows no friends that it does not know", () => {
    const t = runPlugin(serverListIndicators);
    signIn(t, d => d);
    assert.deepEqual(t.overlay, {});
    t.dispatch("READY_SUPPLEMENTAL", { guilds: [], merged_presences: { friends: [] } });
    assert.equal(t.overlay["ServerListIndicators/counts"].text, "0 online");
    t.set("mode", "servers");
    assert.deepEqual(t.overlay["ServerListIndicators/counts"], { id: "counts", place: "top-left", text: "1 servers" });
});

// oneko

test("oneko shows the cat while it is on", () => {
    const t = runPlugin(oneko);
    signIn(t, d => d);
    assert.deepEqual(t.overlay, { "oneko/cat": { id: "cat", place: "window", animate: "oneko" } });
    t.set("enabled", false);
    assert.deepEqual(t.overlay, {});
});

// NoF1 and ImageZoom

/** Keeps helpers from taking keys. Returns those that ran. */
function useHelpers() {
    const ran: { code: string; said: string[]; isStopped: boolean; options: Parameters<typeof windows.run>[1]; }[] = [];
    mock.method(windows, "run", (code: string, options: any): Helper => {
        const helper = { code, options, said: [] as string[], isStopped: false };
        ran.push(helper);
        return { say: line => void helper.said.push(line), stop: () => { helper.isStopped = true; } };
    });
    return ran;
}

test("NoF1 takes only F1, with one helper for all accounts, until the last one is gone", () => {
    const ran = useHelpers(), t = runPlugin(noF1);
    signIn(t, d => d);
    const second = t.connect();
    second.signIn(ALI);
    assert.equal(ran.length, 1);
    assert.match(ran[0].code, /IsFront\) Take\(1, 0, 0x70\); else Release\(1\)/);
    t.set("enabled", false);
    assert.equal(ran[0].isStopped, true);
    t.set("enabled", true);
    assert.equal(ran.length, 2);
    t.hub.close();
    assert.equal(ran[1].isStopped, true);
});

test("a helper that ends by itself is logged and does not break the plugin", () => {
    const ran = useHelpers(), t = runPlugin(noF1);
    ran[0].options!.onEnd!();
    assert.deepEqual(t.logs, ["NoF1: Windows did not run what this needs"]);
    t.set("enabled", false);
    assert.equal(ran[0].isStopped, false);
});

test("ImageZoom tells its lens the settings, and the user when the key is taken", () => {
    const ran = useHelpers(), t = runPlugin(imageZoom, { zoom: 2.5, size: 200 });
    t.set("square", true);
    t.set("nearestNeighbour", true);
    t.set("hotkey", "F2");
    // F2 is 113 in Windows and F8 119
    assert.deepEqual(ran[0].said, ["119 2.5 200 false false", "119 2.5 200 true false", "119 2.5 200 true true", "113 2.5 200 true true"]);
    ran[0].options!.onLine!("done");
    assert.equal(t.notifications.length, 0);
    ran[0].options!.onLine!("taken 1");
    assert.match(t.notifications[0].body, /Another program uses this key/);
    t.hub.close();
    assert.equal(ran[0].isStopped, true);
});

// Spotify

const SPOTIFY = {
    type: 2, name: "Spotify", party: { id: `spotify:${ME}` }, sync_id: "track1", details: "Song", state: "One; Two",
    assets: { large_image: "spotify:ab67616d0000b273cafe", large_text: "Album" }, metadata: { album_id: "album1", artist_ids: ["artist1", "artist2"] },
    timestamps: { start: NOW - 80_000, end: NOW + 140_000 }
};
const play = (t: Pick<Tester, "dispatch">, activity: object | null) => t.dispatch("SESSIONS_REPLACE", [{ session_id: "x", activities: activity ? [activity] : [] }]);

test("SpotifyShareCommands sends the link in the user's own message", async () => {
    const t = runPlugin(spotifyShareCommands), route = `/channels/${CHANNEL}/messages`;
    signIn(t, d => d);
    play(t, SPOTIFY);
    const reply = { nonce: "1", message_reference: { channel_id: CHANNEL, message_id: MESSAGE } };
    assert.deepEqual(t.request("POST", route, { content: ".track", ...reply }), { outcome: "changed", body: { content: "https://open.spotify.com/track/track1", ...reply } });
    assert.equal(t.request("POST", route, { content: ".album  this is great " }).body.content, "this is great https://open.spotify.com/album/album1");
    assert.equal(t.request("POST", route, { content: "/artist" }).body.content, "https://open.spotify.com/artist/artist1");
    assert.match((await t.command(".album --help"))!.content, /^Use it as `\.album \[message\]`/);
    for (const content of ["track", "my .track", ".tracks", ".constructor"]) assert.equal(t.request("POST", route, { content }).outcome, "pass", content);
});

test("SpotifyShareCommands answers privately when there is nothing to share", async () => {
    const t = runPlugin(spotifyShareCommands);
    signIn(t, d => d);
    assert.equal((await t.command(".track"))!.content, "You're not listening to any music.");
    play(t, { ...SPOTIFY, sync_id: undefined, metadata: undefined });
    assert.equal((await t.command(".track"))!.content, "Failed to find the track on Spotify.");
    assert.equal((await t.command(".artist"))!.content, "Failed to find the artist on Spotify.");
    // The client's own presence says it too
    t.send(3, { status: "online", since: 0, afk: false, activities: [SPOTIFY] });
    assert.equal(t.request("POST", `/channels/${CHANNEL}/messages`, { content: ".track" }).body.content, "https://open.spotify.com/track/track1");
});

test("SpotifyControls shows cover, title, artists and progress until the music stops", async () => {
    const t = runPlugin(spotifyControls), calls = useInternet(() => imageAnswer());
    signIn(t, d => d);
    play(t, SPOTIFY);
    await t.pass();
    assert.deepEqual(calls.map(({ url }) => url), ["https://i.scdn.co/image/ab67616d00004851cafe"]);
    assert.deepEqual(t.overlay["SpotifyControls/track"], { id: "track", place: "bottom-left", text: "Song\nOne, Two", image: `data:image/png;base64,${Buffer.from("png").toString("base64")}` });
    assert.equal(t.overlay["SpotifyControls/progress"].text, "01:20 ──────●────────── 03:40");
    await t.pass(60_000);
    assert.match(t.overlay["SpotifyControls/progress"].text!, /^02:20 /);
    t.set("corner", "top-right");
    await t.pass();
    assert.equal(t.overlay["SpotifyControls/progress"].place, "top-right");
    play(t, null);
    await t.pass(2000);
    assert.deepEqual(t.overlay, {});
    assert.deepEqual(t.calls, []);
});

/** A signed-in account with Spotify. */
function withSpotify(answer: (call: Call) => Response, settings = {}) {
    const calls = useInternet(call => call.url.startsWith("https://i.scdn.co/") ? new Response(null, { status: 404 }) : answer(call));
    const t = runPlugin(spotifyControls, settings);
    signIn(t, d => d);
    t.answers["GET /users/@me/connections"] = [{ type: "github", id: "x" }, { type: "spotify", id: "old", revoked: true }, { type: "spotify", id: "me" }];
    t.answers["GET /users/@me/connections/spotify/me/access-token"] = { access_token: "secret" };
    return { t, asked: () => calls.filter(({ url }) => url.includes("api.spotify.com")).splice(0).map(({ method, url }) => `${method} ${url.replace("https://api.spotify.com/v1/me/player", "")}`), calls };
}

test("SpotifyControls does what its commands say", async () => {
    const { t, asked, calls } = withSpotify(({ method }) => method === "GET" ? Response.json({ shuffle_state: true, repeat_state: "context" }) : new Response(null, { status: 204 }));
    const says = async (command: string) => (await t.command(command))!.content;
    assert.equal(await says(".play"), "Spotify plays.");
    assert.equal(await says(".pause"), "Spotify is paused.");
    assert.equal(await says(".next"), "Skipped to the next track.");
    assert.equal(await says(".prev"), "Went back to the previous track.");
    assert.equal(await says(".volume 50"), "Spotify's volume is 50%.");
    assert.equal(await says(".seek 1:20"), "Jumped to 01:20.");
    assert.equal(await says(".shuffle"), "Shuffle is off.");
    assert.equal(await says(".shuffle on"), "Shuffle is on.");
    assert.equal(await says(".repeat"), "Repeat is on for this track.");
    assert.equal(await says(".repeat all"), "Repeat is on.");
    assert.deepEqual(asked(), [
        "PUT /play", "PUT /pause", "POST /next", "POST /previous", "PUT /volume?volume_percent=50", "PUT /seek?position_ms=80000",
        "GET ", "PUT /shuffle?state=false", "PUT /shuffle?state=true", "GET ", "PUT /repeat?state=track", "PUT /repeat?state=context"
    ]);
    // Asked for once, and never kept or logged
    assert.equal(t.calls.length, 2);
    assert.equal(calls[0].headers.Authorization, "Bearer secret");
    assert.ok(!JSON.stringify([t.saved, t.logs, t.overlay]).includes("secret"));
});

test("SpotifyControls does nothing with a wrong value", async () => {
    const { t, asked } = withSpotify(() => new Response(null, { status: 204 }));
    for (const command of [".volume", ".volume 101", ".volume loud", ".seek", ".seek 1:99", ".seek -5", ".shuffle maybe", ".repeat context", ".play music"]) assert.match((await t.command(command))!.content, /`\./, command);
    assert.deepEqual(asked(), []);
});

test("SpotifyControls starts the track again like Vencord's button", async () => {
    const { t, asked } = withSpotify(() => new Response(null, { status: 204 }));
    play(t, SPOTIFY);
    assert.equal((await t.command(".prev"))!.content, "Started the track again.");
    t.set("previousButtonRestartsTrack", false);
    await t.command(".prev");
    play(t, { ...SPOTIFY, timestamps: { start: NOW - 1000, end: NOW + 1000 } });
    t.set("previousButtonRestartsTrack", true);
    await t.command(".prev");
    assert.deepEqual(asked(), ["PUT /seek?position_ms=0", "POST /previous", "POST /previous"]);
});

test("SpotifyControls renews its access once, and passes on what Spotify refuses", async () => {
    let status = 401;
    const { t, asked } = withSpotify(() => status === 204 ? new Response(null, { status }) : Response.json({ error: { status, message: "Player command failed: Premium required" } }, { status }));
    assert.match((await t.command(".play"))!.content, /^Spotify refused this: /);
    assert.equal(asked().length, 2);
    assert.equal(t.calls.length, 4);
    status = 403;
    assert.equal((await t.command(".play"))!.content, "Spotify refused this: Player command failed: Premium required");
    status = 404;
    assert.match((await t.command(".play"))!.content, /not open on any of your devices/);

    t.answers["GET /users/@me/connections"] = [];
    status = 401;
    assert.match((await t.command(".play"))!.content, /Connect Spotify to your Discord account first/);
});

// TypingTweaks

const member = (id: string, username: string, more = {}) => ({ user: user(id, username), nick: null, avatar: null, roles: [], ...more });

bothForms("TypingTweaks shows avatars, colours and nicknames of who types here", async form => {
    const t = runPlugin(typingTweaks), calls = useInternet(() => imageAnswer());
    const type = (id: string, channel_id: string, more = {}) => t.dispatch("TYPING_START", form({ channel_id, guild_id: GUILD, user_id: id, timestamp: NOW / 1000, member: member(id, "someone", more) }));
    signIn(t, form);
    t.request("GET", `/channels/${CHANNEL}/messages`);
    type(BOB, VOICE);
    type(ME, CHANNEL);
    // Blocked
    type(EVE, CHANNEL);
    await t.pass();
    assert.deepEqual(t.overlay, {});

    // Another one each time, as pictures are remembered
    const hash = randomUUID();
    type(BOB, CHANNEL, { nick: "Bob <b>", roles: [RED], avatar: hash });
    await t.pass();
    const { svg, text } = drawn(t, "TypingTweaks/typing")!;
    assert.equal(text, "Bob <b> is typing...");
    assert.match(svg, /<img src="data:image\/png;base64,[^"]+" \/><b style="color: #ff0000">/);
    assert.deepEqual(calls.map(({ url }) => url), [`https://cdn.discordapp.com/guilds/${GUILD}/users/${BOB}/avatars/${hash}.png?size=32`]);

    type(ZOE, CHANNEL);
    await t.pass();
    assert.equal(drawn(t, "TypingTweaks/typing")!.text, "Bob <b> and someone are typing...");
    // A sent message ends it, and so does time
    t.dispatch("MESSAGE_CREATE", form({ id: MESSAGE, channel_id: CHANNEL, content: "hi", author: user(BOB, "bob") }));
    await t.pass();
    assert.equal(drawn(t, "TypingTweaks/typing")!.text, "someone is typing...");
    await t.pass(10_000);
    assert.deepEqual(t.overlay, {});
});

test("TypingTweaks has Vencord's settings, and says who else types when there are many", async () => {
    const t = runPlugin(typingTweaks, { showAvatars: false, showRoleColors: false });
    const calls = useInternet(() => imageAnswer()), text = () => drawn(t, "TypingTweaks/typing")?.text;
    signIn(t, d => d);
    t.request("GET", `/channels/${CHANNEL}/messages`);
    const type = (id: string, name: string) => t.dispatch("TYPING_START", { channel_id: CHANNEL, guild_id: GUILD, user_id: id, member: member(id, name, { roles: [RED] }) });
    type(ALI, "ali");
    type(ZOE, "zoe");
    type(BOB, "bob");
    await t.pass();
    assert.equal(text(), "ali, zoe and bob are typing...");
    assert.doesNotMatch(drawn(t, "TypingTweaks/typing")!.svg, /style="color|<img/);
    type("100000000000000009", "joe");
    await t.pass();
    assert.equal(text(), "ali, zoe and 2 others are typing...");
    t.set("alternativeFormatting", false);
    await t.pass();
    assert.equal(text(), "Several people are typing...");
    assert.deepEqual(calls, []);

    // Another channel starts from nothing
    t.send(13, { channel_id: DM });
    await t.pass();
    assert.deepEqual(t.overlay, {});
    t.dispatch("TYPING_START", { channel_id: DM, user_id: ALI });
    await t.pass();
    assert.equal(text(), "Aloosh is typing...");
});

test("TypingTweaks shows names without pictures that do not load", async () => {
    const t = runPlugin(typingTweaks);
    useInternet(() => { throw new TypeError("no network"); });
    signIn(t, d => d);
    t.request("GET", `/channels/${CHANNEL}/messages`);
    t.dispatch("TYPING_START", { channel_id: CHANNEL, guild_id: GUILD, user_id: BOB, member: member(BOB, "bob", { avatar: "unreachable" }) });
    await t.pass();
    assert.equal(drawn(t, "TypingTweaks/typing")!.text, "bob is typing...");
});

test("names cannot break the picture they are in", () => {
    assert.equal(escapeText("<b a=\"1\">&\0\ud800"), "&#60;b a=&#34;1&#34;&#62;&#38; \ufffd");
    assert.equal(avatarUrl(user(ALI, "ali"), 32), `https://cdn.discordapp.com/embed/avatars/${(BigInt(ALI) >> 22n) % 6n}.png`);
    assert.equal(avatarUrl(user(ALI, "ali", { avatar: "a_1" }), 32, GUILD, { avatar: null }), `https://cdn.discordapp.com/avatars/${ALI}/a_1.png?size=32`);
});

// petpet

/** A PNG of rows that already have their filter in front. */
function toPng(width: number, height: number, depth: number, type: number, rows: number[], more: [string, number[]][] = []) {
    const chunk = (name: string, data: Uint8Array) => {
        const length = Buffer.alloc(4);
        length.writeUInt32BE(data.length);
        return Buffer.concat([length, Buffer.from(name), data, Buffer.alloc(4)]);
    };
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width);
    header.writeUInt32BE(height, 4);
    header.set([depth, type], 8);
    return Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), chunk("IHDR", header), ...more.map(([name, data]) => chunk(name, Buffer.from(data))), chunk("IDAT", deflateSync(Buffer.from(rows))), chunk("IEND", Buffer.alloc(0))]);
}
const BLUE_PNG = toPng(2, 2, 8, 2, [0, 0, 0, 255, 0, 0, 255, 0, 0, 0, 255, 0, 0, 255]);

/** The size, delay and colours of each frame of a GIF. */
function readGif(gif: Buffer) {
    assert.equal(gif.toString("latin1", 0, 6), "GIF89a");
    const width = gif.readUInt16LE(6), palette = gif.subarray(13, 13 + 768), frames: { delay: number; indexes: number[]; }[] = [];
    let pos = 13 + 768, delay = 0;
    const blocks = () => {
        const parts: Buffer[] = [];
        for (; gif[pos]; pos += gif[pos] + 1) parts.push(gif.subarray(pos + 1, pos + 1 + gif[pos]));
        pos++;
        return Buffer.concat(parts);
    };
    while (gif[pos] !== 0x3B) {
        if (gif[pos] === 0x21) {
            const isControl = gif[pos + 1] === 0xF9;
            pos += 2;
            const data = blocks();
            if (isControl) delay = data.readUInt16LE(1) * 10;
            continue;
        }
        assert.equal(gif[pos], 0x2C);
        pos += 11;
        const data = blocks(), indexes: number[] = [];
        let table: number[][] = [], bits = 9, at = 0, previous: number[] | null = null;
        for (;;) {
            let code = 0;
            for (let i = 0; i < bits; i++, at++) code |= (data[at >> 3] >> (at & 7) & 1) << i;
            if (code === 257) break;
            if (code === 256) {
                table = Array.from({ length: 258 }, (_, i) => [i]);
                bits = 9;
                previous = null;
                continue;
            }
            const entry: number[] = table[code] ?? [...previous!, previous![0]];
            for (const index of entry) indexes.push(index);
            if (previous && table.length < 4096) table.push([...previous, entry[0]]);
            if (table.length === 1 << bits && bits < 12) bits++;
            previous = entry;
        }
        frames.push({ delay, indexes });
    }
    return { width, frames, colorAt: (frame: number, x: number, y: number) => {
        const index = frames[frame].indexes[y * width + x];
        return index === 255 ? null : [...palette.subarray(index * 3, index * 3 + 3)];
    } };
}

test("petpet reads every kind of PNG that Discord makes", () => {
    const pixels = (file: Buffer) => [...readPng(file).data];
    // Colours, with a filter that adds what is on the left and one that adds what is above
    assert.deepEqual(pixels(toPng(2, 2, 8, 2, [1, 10, 20, 30, 1, 1, 1, 2, 5, 5, 5, 0, 0, 0])), [10, 20, 30, 255, 11, 21, 31, 255, 15, 25, 35, 255, 11, 21, 31, 255]);
    assert.deepEqual(pixels(toPng(1, 1, 8, 6, [4, 1, 2, 3, 4])), [1, 2, 3, 4]);
    // A palette with two colours in one byte, of which one is transparent
    assert.deepEqual(pixels(toPng(2, 1, 4, 3, [0, 0x10], [["PLTE", [1, 2, 3, 4, 5, 6]], ["tRNS", [0]]])), [4, 5, 6, 255, 1, 2, 3, 0]);
    assert.deepEqual(pixels(toPng(3, 1, 1, 0, [0, 0b10100000])), [255, 255, 255, 255, 0, 0, 0, 255, 255, 255, 255, 255]);
    assert.deepEqual(pixels(toPng(1, 1, 16, 4, [0, 7, 0, 9, 0])), [7, 7, 7, 9]);
    assert.throws(() => readPng(Buffer.from("GIF89a and more")), /could not be read/);
    assert.throws(() => readPng(toPng(100_000, 100_000, 8, 2, [])), /could not be read/);
});

test("petpet makes ten frames in which the picture is squeezed under the hand", async () => {
    const { width, frames, colorAt } = readGif(await createGif(readPng(BLUE_PNG), 64, 40));
    assert.equal(width, 64);
    assert.deepEqual(frames.map(({ delay, indexes }) => [delay, indexes.length]), Array(10).fill([40, 64 * 64]));
    const top = (frame: number) => Array.from({ length: 64 }, (_, y) => colorAt(frame, 60, y)).findIndex(color => color?.[2] === 255 && color[0] === 0);
    // The heights of Vencord: the picture begins at 12% and in the middle at 37%
    assert.deepEqual([top(0), top(5)], [Math.round(0.12 * 64), Math.round(0.37 * 64)]);
    assert.equal(top(1), top(9));
    assert.equal(colorAt(0, 2, 60), null);
    assert.deepEqual(colorAt(0, 32, 2), [255, 255, 255]);
});

test("petpet writes a big GIF that can be read again", async () => {
    // Many colours fill the table of the compression more than once
    const noise = { width: 200, height: 200, data: Uint8Array.from({ length: 160_000 }, (_, i) => i % 4 === 3 ? 255 : (i * 7919 + (i >> 5) * 31) & 255) };
    assert.deepEqual(readGif(await createGif(noise, 200, 20)).frames.map(({ indexes }) => indexes.length), Array(10).fill(40_000));
});

/** An account in which files can be uploaded. */
function withUploads(settings = {}, plugin = petpet as Parameters<typeof runPlugin>[0], ready: Parameters<typeof signIn>[1] = d => d) {
    const calls = useInternet(({ method }) => method === "PUT" ? new Response(null, { status: 200 }) : imageAnswer(BLUE_PNG));
    const t = runPlugin(plugin, settings);
    signIn(t, ready);
    t.answers[`POST /channels/${CHANNEL}/attachments`] = { attachments: [{ id: 0, upload_url: "https://upload.example/1", upload_filename: "abc/file" }] };
    return { t, calls };
}

bothForms("petpet sends the avatar's GIF as the user's own message", async form => {
    const { t, calls } = withUploads({}, petpet, form);
    t.dispatch("GUILD_MEMBERS_CHUNK", form({ guild_id: GUILD, members: [member(BOB, "bob", { avatar: "server", user: user(BOB, "bob", { avatar: "own" }) })] }));
    const { outcome, body } = await t.requestLater("POST", `/channels/${CHANNEL}/messages`, { content: `.petpet <@${BOB}> delay=50 resolution=32`, nonce: "7", tts: false });
    assert.equal(outcome, "changed");
    assert.deepEqual(body, { content: "", nonce: "7", tts: false, attachments: [{ id: "0", filename: "petpet.gif", uploaded_filename: "abc/file" }] });
    assert.deepEqual(calls.map(({ method, url }) => `${method} ${url}`), [`GET https://cdn.discordapp.com/guilds/${GUILD}/users/${BOB}/avatars/server.png?size=128`, "PUT https://upload.example/1"]);
    const { width, frames } = readGif(calls[1].body);
    assert.deepEqual([width, frames[0].delay], [32, 50]);
    assert.deepEqual(t.calls, [{ call: `POST /channels/${CHANNEL}/attachments`, body: { files: [{ filename: "petpet.gif", file_size: calls[1].body.length, id: "0", is_clip: false }] } }]);

    await t.requestLater("POST", `/channels/${CHANNEL}/messages`, { content: `.petpet ${BOB} no-server-pfp` });
    assert.equal(calls[2].url, `https://cdn.discordapp.com/avatars/${BOB}/own.png?size=128`);
});

test("petpet takes the picture of a message, or a link to one on Discord", async () => {
    const { t, calls } = withUploads(), file = "https://cdn.discordapp.com/attachments/1/2/a.jpg?ex=1&is=2&hm=3";
    t.answers[`GET /channels/${CHANNEL}/messages?limit=1&around=${MESSAGE}`] = [{ id: MESSAGE, attachments: [{ content_type: "text/plain", url: file }, { content_type: "image/jpeg", width: 1024, height: 256, url: file }] }];
    const reply = { message_reference: { message_id: MESSAGE } };
    const { body } = await t.requestLater("POST", `/channels/${CHANNEL}/messages`, { content: ".petpet", ...reply });
    assert.deepEqual([body.attachments.length, body.message_reference], [1, reply.message_reference]);
    assert.equal(calls[0].url, "https://media.discordapp.net/attachments/1/2/a.jpg?ex=1&is=2&hm=3&format=png&width=512&height=128");
    await t.requestLater("POST", `/channels/${CHANNEL}/messages`, { content: `.petpet <${file}>` });
    assert.equal(calls[2].url, "https://media.discordapp.net/attachments/1/2/a.jpg?ex=1&is=2&hm=3&format=png");
});

test("petpet sends nothing when it cannot make a GIF", async () => {
    const { t, calls } = withUploads(), at = { channel: CHANNEL };
    for (const [command, answer] of [
        [".petpet", /reply to a message with a picture/], [".petpet https://example.com/a.png", /Only pictures on Discord work/], [".petpet http://127.0.0.1/a.png", /Only pictures on Discord work/],
        [`.petpet <@${ALI}> delay=10`, /at least 20/], [`.petpet <@${ALI}> resolution=5000`, /16 to 512/], ["/petpet 100000000000000077", /does not know this user/]
    ] as const) assert.match((await t.command(command, at))!.content, answer, command);
    assert.match((await t.command(".petpet", { ...at, attachments: [{ id: "0" }] }))!.content, /reply to it/);
    assert.deepEqual(calls, []);
    t.answers[`POST /channels/${CHANNEL}/attachments`] = 403;
    assert.match((await t.command(`.petpet <@${ALI}>`, at))!.content, /Discord refused this/);
    mock.method(globalThis, "fetch", async () => { throw new TypeError("no network"); });
    assert.match((await t.command(`.petpet <@${ALI}>`, at))!.content, /did not work/);
});

test("petpet gives up before the engine would send the command as it is", async () => {
    const { t } = withUploads();
    mock.method(globalThis, "fetch", () => new Promise(() => { }));
    const answer = t.command(`.petpet <@${ALI}>`, { channel: CHANNEL });
    await t.pass(8500);
    assert.match((await answer)!.content, /took too long/);
    // Other messages do not wait at all
    assert.equal(t.request("POST", `/channels/${CHANNEL}/messages`, { content: "petpet" }).outcome, "pass");
});

// PictureInPicture and VoiceMessages

/** Asks for a page as a browser on this computer would. */
function ask(address: string, { method = "GET", headers = {}, body }: { method?: string; headers?: Record<string, string>; body?: Uint8Array; } = {}) {
    const { promise, resolve, reject } = Promise.withResolvers<{ status: number; text: string; policy: string; }>();
    const sent = httpRequest(address, { method, headers }, async response => {
        let text = "";
        for await (const part of response) text += part;
        resolve({ status: response.statusCode!, text, policy: String(response.headers["content-security-policy"]) });
    });
    sent.on("error", reject);
    sent.end(body);
    return promise;
}

function useBrowser() {
    const opened: string[] = [];
    mock.method(browser, "open", (url: string) => void opened.push(url));
    return opened;
}

const withVideo = (t: Tester, message: object) => { t.answers[`GET /channels/${CHANNEL}/messages?limit=1&around=${MESSAGE}`] = [{ id: MESSAGE, ...message }]; };
const VIDEO = "https://cdn.discordapp.com/attachments/1/2/a.mp4?ex=1&hm=\"2";

test("PictureInPicture opens a message's video in a page that only that window can load", async () => {
    const opened = useBrowser(), t = runPlugin(pictureInPicture), at = { channel: CHANNEL, replyTo: MESSAGE };
    signIn(t, d => d);
    withVideo(t, { attachments: [{ filename: "a.png", content_type: "image/png", url: VIDEO }, { filename: "a.mp4", content_type: "video/mp4", url: VIDEO }] });
    assert.equal((await t.command(".pip", at))!.content, "The video opens in a window of its own.");
    const [address] = opened, { status, text, policy } = await ask(address);
    assert.match(address, /^http:\/\/127\.0\.0\.1:\d+\/[\w-]{32}$/);
    assert.equal(status, 200);
    assert.match(text, /<video src="https:\/\/cdn\.discordapp\.com\/attachments\/1\/2\/a\.mp4\?ex=1&#38;hm=&#34;2" controls autoplay loop /);
    assert.match(policy, /^default-src 'none';.*media-src https:\/\/cdn\.discordapp\.com https:\/\/media\.discordapp\.net;/);
    // Another path, another name for this computer, and nothing to post
    assert.equal((await ask(new URL("/", address).href)).status, 404);
    assert.equal((await ask(address, { headers: { Host: "evil.example" } })).status, 404);
    assert.equal((await ask(address, { method: "POST", headers: { Origin: new URL(address).origin } })).status, 405);

    t.set("loop", false);
    await t.command(".pip", at);
    assert.doesNotMatch((await ask(opened[1])).text, / loop /);
    t.set("enabled", false);
    await assert.rejects(ask(address));
});

test("PictureInPicture only plays what is on Discord's servers", async () => {
    const opened = useBrowser(), t = runPlugin(pictureInPicture), says = async (message: object) => {
        withVideo(t, message);
        return (await t.command(".pip", { channel: CHANNEL, replyTo: MESSAGE }))!.content;
    };
    signIn(t, d => d);
    assert.match((await t.command(".pip", { channel: CHANNEL }))!.content, /Reply to a message with/);
    assert.match((await t.command(".pip", { channel: CHANNEL, replyTo: MESSAGE }))!.content, /message could not be loaded/);
    assert.match(await says({ content: "no video", embeds: [{ type: "video", video: { url: "https://www.youtube.com/embed/x" } }] }), /has no video/);
    assert.match(await says({ content: "", referenced_message: { attachments: [{ filename: "a.mp4", url: VIDEO }] } }), /has no video/);
    assert.deepEqual(opened, []);
    assert.match(await says({ embeds: [{ type: "video", video: { url: "https://media.discordapp.net/attachments/1/2/b.mp4" } }] }), /opens/);
    assert.match(await says({ message_snapshots: [{ message: { attachments: [{ filename: "c.MP4", url: VIDEO }] } }] }), /opens/);
    t.hub.close();
});

/** Audio as Chromium records it: a header and one block with each packet. */
function toWebm(packets: number[][]) {
    const element = (id: number[], data: number[]) => [...id, 0x40 | data.length >> 8, data.length & 255, ...data];
    const unknown = [0x01, 255, 255, 255, 255, 255, 255, 255];
    return Buffer.from([
        ...element([0x1A, 0x45, 0xDF, 0xA3], [0x42, 0x86, 0x81, 1]), 0x18, 0x53, 0x80, 0x67, ...unknown,
        ...element([0x16, 0x54, 0xAE, 0x6B], element([0xAE], element([0x63, 0xA2], [...Buffer.from("OpusHead"), 1, 1]))),
        0x1F, 0x43, 0xB6, 0x75, ...unknown, ...packets.flatMap(packet => element([0xA3], [0x81, 0, 0, 0x80, ...packet]))
    ]);
}
/** One packet of 20 milliseconds. */
const PACKET = [0xFC, 1, 2, 3];

test("VoiceMessages turns a recording into Ogg pages", () => {
    const long = [0xFC, ...Array(299).fill(5)], ogg = webmToOgg(toWebm([...Array(200).fill(long), PACKET]));
    const pages: { type: number; granule: bigint; sequence: number; segments: number; data: Buffer; }[] = [];
    for (let pos = 0; pos < ogg.length;) {
        assert.equal(ogg.toString("latin1", pos, pos + 4), "OggS");
        const segments = ogg[pos + 26], size = ogg.subarray(pos + 27, pos + 27 + segments).reduce((sum, length) => sum + length, 0), start = pos + 27 + segments;
        pages.push({ type: ogg[pos + 5], granule: ogg.readBigUInt64LE(pos + 6), sequence: ogg.readUInt32LE(pos + 18), segments, data: ogg.subarray(start, start + size) });
        pos = start + size;
    }
    assert.deepEqual(pages.map(({ type, sequence }) => [type, sequence]), [[2, 0], [0, 1], [0, 2], [4, 3]]);
    assert.equal(pages[0].data.toString("latin1", 0, 8), "OpusHead");
    assert.equal(pages[1].data.toString("latin1", 0, 8), "OpusTags");
    // 960 samples for each packet, which has two segments here
    assert.deepEqual([pages[2].segments, pages[2].granule], [254, 127n * 960n]);
    assert.equal(pages[3].granule, 201n * 960n);
    assert.equal(Buffer.concat([pages[2].data, pages[3].data]).length, 200 * 300 + 4);
    assert.throws(() => webmToOgg(Buffer.from([0x1A, 0x45, 0xDF, 0xA3, 0x80])), /no OpusHead/);
});

test("VoiceMessages works out the waveform as Vencord does", () => {
    assert.deepEqual(getWaveform(new Float32Array(48_000), 1), Array(32).fill(0));
    const loud = getWaveform(Float32Array.from({ length: 48_000 }, (_, i) => i < 24_000 ? 0 : i % 2 ? 0.5 : -0.5), 1);
    assert.deepEqual([loud.length, loud[0], loud[31]], [32, 0, 255]);
    assert.equal(getWaveform(new Float32Array(480_000), 10).length, 100);
    assert.equal(getWaveform(new Float32Array(48_000), 600).length, 256);
});

test("VoiceMessages sends only when its window says so, and once", async () => {
    const opened = useBrowser(), { t, calls } = withUploads({ echoCancellation: false }, voiceMessages);
    const reply = { message_reference: { channel_id: CHANNEL, message_id: MESSAGE }, allowed_mentions: { replied_user: false } };
    assert.match((await t.command(".voice", { channel: CHANNEL, ...reply }))!.content, /A window opens/);
    const [address] = opened, { origin } = new URL(address), { text, policy } = await ask(address);
    assert.match(text, /Voice message to #general in Tom &#38; &#60;Co&#62;/);
    assert.match(text, /\{"noiseSuppression":true,"echoCancellation":false\}/);
    assert.match(policy, /media-src blob:;/);
    assert.deepEqual([t.calls, calls], [[], []]);

    const post = (query: string, headers: Record<string, string> = { Origin: origin }) => ask(`${address}?${query}`, { method: "POST", headers, body: toWebm([PACKET]) });
    const good = "type=audio%2Fwebm&duration=1.5&waveform=AAEC";
    assert.equal((await post(good, { Origin: "https://evil.example" })).status, 405);
    assert.equal((await post("type=audio%2Fwebm&duration=0&waveform=AAEC")).status, 400);
    // Discord checks the permission
    t.answers[`POST /channels/${CHANNEL}/messages`] = 403;
    assert.match((await post(good)).text, /Discord refused this/);
    t.answers[`POST /channels/${CHANNEL}/messages`] = { id: "9" };
    t.calls.length = calls.length = 0;

    assert.deepEqual([(await post(good)).text, calls.length], ["Sent.", 1]);
    assert.equal(calls[0].url, "https://upload.example/1");
    assert.equal(calls[0].body.toString("latin1", 0, 4), "OggS");
    assert.deepEqual(t.calls.map(({ call }) => call), [`POST /channels/${CHANNEL}/attachments`, `POST /channels/${CHANNEL}/messages`]);
    const { nonce, enforce_nonce, ...sent } = t.calls[1].body as any;
    assert.ok(/^[\w-]{25}$/.test(nonce) && enforce_nonce);
    assert.deepEqual(sent, {
        flags: 8192, channel_id: CHANNEL, content: "", sticker_ids: [], type: 0, ...reply,
        attachments: [{ id: "0", filename: "voice-message.ogg", uploaded_filename: "abc/file", waveform: "AAEC", duration_secs: 1.5 }]
    });
    await assert.rejects(post(good));
});

test("VoiceMessages names a direct message by its people, and forgets a page after an hour", async () => {
    const opened = useBrowser(), t = runPlugin(voiceMessages);
    signIn(t, d => d);
    await t.command(".voice", { channel: DM });
    assert.match((await ask(opened[0])).text, /Voice message to ali</);
    await t.pass(60 * 60_000);
    await assert.rejects(ask(opened[0]));
});

test("the plugins that react to sent messages work side by side", async () => {
    const t = runPlugins([spotifyShareCommands, petpet, voiceMessages, pictureInPicture]);
    signIn(t, d => d);
    assert.equal(t.request("POST", `/channels/${CHANNEL}/messages`, { content: "hello" }).outcome, "pass");
    assert.equal((await t.command(".track"))!.content, "You're not listening to any music.");
});
