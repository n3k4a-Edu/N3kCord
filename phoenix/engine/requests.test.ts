/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { setImmediate } from "node:timers/promises";

import { refusalOf } from "../plugins/_shared.ts";
import addAttachments from "../plugins/addAttachments.ts";
import betterSessions from "../plugins/betterSessions.ts";
import implicitRelationships from "../plugins/implicitRelationships.ts";
import messageLinkEmbeds from "../plugins/messageLinkEmbeds.ts";
import newGuildSettings from "../plugins/newGuildSettings.ts";
import readAllNotificationsButton from "../plugins/readAllNotificationsButton.ts";
import { browser } from "../plugins/shared/pages.ts";
import voiceMessages from "../plugins/voiceMessages.ts";
import { type Answered, asUser, byItself, createRequestGuard, LIMITS } from "./requests.ts";
import { runPlugins } from "./testing.ts";
import type { Context, PhoenixPlugin, RestReply } from "./types.ts";

const ME = "100000000000000001", GUILD = "200000000000000001", CHANNEL = "300000000000000001", HIDDEN = "300000000000000002", MESSAGE = "400000000000000001";
const READY_GUILD = {
    id: GUILD, name: "Guild", roles: [{ id: GUILD, permissions: "66560" }], members: [{ user: { id: ME, username: "me" }, roles: [] }],
    channels: [{ id: CHANNEL, type: 0, name: "chat" }, { id: HIDDEN, type: 0, name: "hidden", permission_overwrites: [{ id: GUILD, type: 0, allow: "0", deny: "1024" }] }]
};

afterEach(() => {
    mock.restoreAll();
    mock.timers.reset();
});

function setup() {
    mock.timers.reset();
    mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1e12 });
    const logs: string[] = [], notifications: string[] = [], calls: string[] = [];
    const guard = createRequestGuard({ log: text => logs.push(text), notify: (_, body) => notifications.push(body) });
    /** Starts a request, which Discord answers like this. */
    const start = (route: string, answer: Partial<Answered> = {}, { plugin = "Test", method = "GET" } = {}) => guard.send(plugin, method, route, async () => {
        calls.push(route);
        return { status: 200, body: {}, ...answer };
    });
    async function pass(seconds: number) {
        for (let i = 0; i < seconds * 4; i++) {
            await setImmediate();
            mock.timers.tick(250);
        }
        await setImmediate();
    }
    /** Like `start`, with enough time for the answer. */
    async function send(...args: Parameters<typeof start>) {
        const reply = start(...args);
        await pass(2);
        return reply;
    }
    return { guard, logs, notifications, calls, start, send, pass };
}

/** A plugin that only gives its context. */
function withContext(parts: Partial<PhoenixPlugin> = {}, limits?: typeof LIMITS) {
    let context: Context;
    const t = runPlugins([{ name: "Test", description: "", authors: [], start(own) { context = own; }, ...parts }], {}, limits);
    t.signIn(ME);
    return { t, context: context! };
}

test("plugins ask by themselves ten times a minute, one after another", async () => {
    const { guard, pass } = setup(), times: number[] = [], statuses: number[] = [];
    let active = 0, most = 0;
    for (let i = 0; i < 20; i++) {
        guard.send("Test", "GET", `/users/${i}`, async () => {
            times.push(Date.now());
            most = Math.max(most, ++active);
            await setImmediate();
            active--;
            return { status: 200, body: null };
        }).then(({ status }) => statuses.push(status));
    }
    await pass(20);
    assert.deepEqual([most, times.length, statuses.filter(status => status === 429).length], [1, 10, 10]);
    assert.ok(times.every((time, i) => !i || time - times[i - 1] >= 1000));
});

test("an hour has a limit too", async () => {
    const { calls, start, pass } = setup();
    for (let i = 0; i < 59; i++) {
        for (let j = 0; j < 10; j++) void start("/users/1");
        await pass(60);
    }
    assert.equal(calls.length, 120);
});

test("what the person asked for goes first and has a budget and places of its own", async () => {
    const { calls, start, pass } = setup();
    const own = Array.from({ length: 60 }, (_, i) => start(`/own/${i}`));
    assert.equal((await own[59]).status, 429, "too many wait");
    const asked = Array.from({ length: 31 }, (_, i) => asUser(() => start(`/asked/${i}`)));
    await pass(20);
    assert.deepEqual(calls.slice(0, 31), ["/own/0", ...Array.from({ length: 30 }, (_, i) => `/asked/${i}`)]);
    const { status, body } = await asked[30];
    assert.deepEqual([status, body.n3kcord], [429, true]);
    assert.match(refusalOf({ status, body })!, /often enough for now\. Try again in \d+ seconds\.$/);
});

test("a slow mode holds one channel", async () => {
    const { send, start, pass } = setup(), messages = (n: number) => `/channels/${n}11111111111111111/messages`;
    const post = (route: string, answer?: Partial<Answered>) => asUser(() => send(route, answer, { method: "POST" }));
    assert.equal((await post(messages(1), { status: 429, body: { code: 20016, retry_after: 21600 } })).body.code, 20016);
    assert.equal((await post(messages(2))).status, 200);
    const held = await post(messages(1));
    assert.equal(held.body.n3kcord, true);
    assert.match(refusalOf(held)!, /Try again in 360 minutes\.$/);
    await pass(1);
    assert.equal((await start("/users/1")).status, 200, "plugins by themselves too");
});

test("any other 429 holds everything for a minute, and its route for as long as Discord said", async () => {
    const { send, pass } = setup();
    await send("/a", { status: 429, body: { retry_after: 3600 } });
    assert.equal((await asUser(() => send("/b"))).status, 429);
    await pass(60);
    assert.equal((await send("/b")).status, 200);
    assert.equal((await send("/a")).status, 429);
    await pass(3600);
    assert.equal((await send("/a")).status, 200);
});

test("a global 429 holds everything for as long as Discord said, and one without JSON for an hour", async () => {
    for (const [answer, seconds] of [
        [{ status: 429, body: { global: true, retry_after: 300 } }, 300],
        [{ status: 429, body: null, headers: { "retry-after": "10" } }, 3600]
    ] as [Answered, number][]) {
        const { send, pass } = setup();
        await send("/a", answer);
        await pass(seconds - 10);
        assert.equal((await asUser(() => send("/b"))).status, 429);
        await pass(10);
        assert.equal((await asUser(() => send("/b"))).status, 200);
    }
});

test("the last request that Discord allows stays for the client", async () => {
    const { calls, start, send, pass } = setup();
    await send("/a", { headers: { "x-ratelimit-remaining": "1", "x-ratelimit-reset-after": "4.5" } });
    assert.equal((await send("/a")).status, 429);
    const reply = asUser(() => start("/a"));
    await pass(0.25);
    assert.equal(calls.length, 1);
    await pass(1);
    assert.equal((await reply).status, 200, "a command waits when it is short");
});

test("all emojis of a message share one limit", async () => {
    const { calls, start, pass } = setup();
    const react = (emoji: string, left: string) => asUser(() => start(`/channels/${CHANNEL}/messages/${MESSAGE}/reactions/${emoji}/@me`, { status: 204, headers: { "x-ratelimit-remaining": left, "x-ratelimit-reset-after": "1" } }, { method: "PUT" }));
    const first = react("a%3A1", "0");
    await pass(0.25);
    const second = react("%F0%9F%91%8D", "5");
    await pass(0.5);
    assert.equal(calls.length, 1, "the second one waits");
    await pass(1.5);
    assert.deepEqual([(await first).status, (await second).status, calls.length], [204, 204, 2]);
});

test("some things are never allowed, and others only when the person asked for them", async () => {
    const { calls, logs, send } = setup();
    for (const [method, route] of [
        ["PUT", "/users/@me/relationships/1"], ["POST", "/users/@me/relationships"], ["POST", "/invites/abc"], ["PUT", "/guilds/1/members/@me"],
        ["POST", "/users/@me/channels"], ["GET", "/users/@me/billing/payment-sources"], ["POST", "/store/skus/1/purchase"]
    ]) assert.equal((await asUser(() => send(route, {}, { method }))).status, 403, route);

    const onlyAsked = [
        ["DELETE", "/channels/1/messages/2"], ["POST", "/channels/1/messages"], ["PATCH", "/guilds/1"], ["PUT", "/guilds/1/bans/2"], ["POST", "/interactions"], ["POST", "/webhooks/1/token"], ["DELETE", "/users/@me/relationships/1"]
    ];
    for (const [method, route] of onlyAsked) {
        assert.equal((await send(route, {}, { method })).status, 403, route);
        assert.equal((await asUser(() => byItself(() => send(route, {}, { method })))).status, 403, "a timer or a start is not the person");
    }
    assert.deepEqual(calls, []);
    assert.equal(logs[0], "Test may not send PUT /users to Discord");
    assert.doesNotMatch(logs.join(), /token/);
    for (const [method, route] of onlyAsked) assert.equal((await asUser(() => send(route, {}, { method }))).status, 200, route);
    assert.equal((await send("/users/@me/guilds/1/settings", {}, { method: "PATCH" })).status, 200);
});

test("three refusals in a row stop what one plugin does by itself for an hour", async () => {
    const { send, pass } = setup();
    const refused = { status: 403, body: {} };
    for (const answer of [refused, refused, {}, refused, refused, refused]) assert.ok(!(await send("/a", answer)).body.n3kcord);
    assert.equal((await send("/a")).status, 429);
    assert.equal((await asUser(() => send("/a"))).status, 200);
    assert.equal((await send("/a", {}, { plugin: "Other" })).status, 200);
    await pass(3600);
    assert.equal((await send("/a")).status, 200);
});

test("a check of the account stops everything and tells the user once", async () => {
    for (const body of [{ captcha_key: ["x"] }, { captcha_sitekey: "x" }, { code: 40002 }]) {
        const { send, notifications } = setup();
        await send("/a", { status: 400, body });
        assert.equal((await asUser(() => send("/b", {}, { plugin: "Other" }))).status, 429);
        assert.equal(notifications.length, 1);
    }
});

test("a request that fails does not hold up the next one", async () => {
    const { guard, send, pass } = setup();
    const failed = assert.rejects(guard.send("Test", "GET", "/a", async () => { throw new Error("offline"); }), /offline/);
    await pass(1);
    await failed;
    assert.equal((await send("/b")).status, 200);
});

test("messages of the user and requests of the client never wait for plugins", async () => {
    const { t, context } = withContext({ requests: /./, onRequest() { } }, LIMITS);
    void context.rest("GET", "/users/1").catch(() => { });
    t.hub.pause(3_600_000, "a test");
    for (let i = 0; i < 100; i++) {
        assert.equal(t.request("POST", `/channels/${CHANNEL}/messages`, { content: "hello" }).outcome, "pass");
        assert.equal(t.request("GET", `/channels/${CHANNEL}/messages`).outcome, "pass");
        assert.equal(t.send(3, { status: "online", since: i }).outcome, "pass");
    }
    const own = context.rest("GET", "/users/1");
    await t.pass(1000);
    assert.equal((await own).status, 429);
});

test("nothing is asked with a token that Discord no longer accepts", async () => {
    const { t, context } = withContext();
    t.answers["GET /a"] = 401;
    await context.rest("GET", "/a");
    await assert.rejects(context.rest("GET", "/b"), /no longer accepts/);
    assert.equal(t.calls.length, 1);
});

test("a second factor or a new token lets plugins go on", async () => {
    let context: Context;
    const t = runPlugins([{ name: "Test", description: "", authors: [], start(own) { context = own; } }]), calls: string[] = [];
    t.signIn(ME);
    const as = (owner: string, reply: RestReply) => t.hub.request({ method: "GET", route: "/users/@me", query: new URLSearchParams(), body: null }, async (_, route) => {
        calls.push(`${owner} ${route}`);
        return reply;
    }, owner);
    const { session } = connectAs(t.hub, "old", "new");
    session.onDispatch({ op: 0, t: "READY", s: 1, d: { user: { id: ME }, session_id: "session" } });
    as("old", { status: 401, body: { code: 60003 } });
    await context!.rest("GET", "/a");
    as("old", { status: 401, body: { code: 0 } });
    await context!.rest("GET", "/b");
    as("old", { status: 200, body: null });
    await assert.rejects(context!.rest("GET", "/c"), /no longer accepts/);
    as("new", { status: 200, body: null });
    assert.equal((await context!.rest("GET", "/d")).status, 200);
    assert.deepEqual(calls, ["old /a", "old /b", "new /d"]);
});

/** Opens a connection that these tokens belong to. */
function connectAs(hub: ReturnType<typeof runPlugins>["hub"], ...owners: string[]) {
    const session = hub.open({ send() { }, dispatch() { } });
    for (const owner of owners) session.belongsTo(owner);
    return { session };
}

test("a plugin that was stopped, or whose client is gone, asks nothing", async () => {
    const stopped = withContext(), left = withContext();
    left.t.close();
    await assert.rejects(left.context.rest("GET", "/a"), /not connected/);
    stopped.t.set("enabled", false);
    await assert.rejects(stopped.context.rest("GET", "/a"), /was stopped/);
    assert.deepEqual([...left.t.calls, ...stopped.t.calls], []);
});

test("plugins send the newest presence every five seconds, few requests for members and nothing else", async () => {
    const { t, context } = withContext({ sends: [3] }, LIMITS);
    for (let i = 0; i < 5; i++) context.send(3, { i });
    context.send(4, {});
    assert.deepEqual(t.sent, [{ op: 3, d: { i: 0 } }]);
    await t.pass(4999);
    assert.equal(t.sent.length, 1);
    await t.pass(1);
    assert.deepEqual(t.sent.splice(0), [{ op: 3, d: { i: 0 } }, { op: 3, d: { i: 4 } }]);
    for (let i = 0; i < 20; i++) context.send(8, { i });
    assert.equal(t.sent.splice(0).length, 10);
    await t.pass(60_000);
    context.send(8, {});
    assert.equal(t.sent.length, 1, "refused ones do not count");
});

test("a presence of the client replaces what plugins still wanted to send, unless one drops it", async () => {
    for (const isDropped of [false, true]) {
        const { t, context } = withContext({ sends: [3], onSend: () => isDropped ? false : undefined }, LIMITS);
        context.send(3, { status: "idle" });
        context.send(3, { status: "dnd" });
        t.send(3, { status: "online" });
        await t.pass(5000);
        assert.deepEqual(t.sent.map(({ d }) => d.status), isDropped ? ["idle", "dnd"] : ["idle"]);
    }
});

test("only the newest presence waits for the sign-in", () => {
    let context: Context;
    const t = runPlugins([{ name: "Test", description: "", authors: [], start(own) { context = own; } }], {}, LIMITS);
    for (let i = 0; i < 5; i++) context!.send(3, { i });
    t.signIn(ME);
    assert.deepEqual(t.sent, [{ op: 3, d: { i: 4 } }]);
});

test("MessageLinkEmbeds makes ten requests for 250 links, and none for a hidden channel or a message in the list", async () => {
    const t = runPlugins([messageLinkEmbeds], {}, LIMITS);
    t.signIn(ME, { guilds: [READY_GUILD] });
    const link = (channel: string, id: number | string) => `https://discord.com/channels/${GUILD}/${channel}/${id}`;
    const message = (id: string, content: string) => ({ id, channel_id: CHANNEL, author: { id: "9", username: "ann" }, content });
    const seen: any = t.response("GET", `/channels/${CHANNEL}/messages`, [message("500000000000000001", link(HIDDEN, MESSAGE)), message("500000000000000002", link(CHANNEL, "500000000000000001"))]).body;
    assert.equal(seen[1].embeds.length, 1);
    await t.pass(2000);
    assert.deepEqual(t.calls, []);

    const idAt = (from: bigint, i: number) => String(from + BigInt(i));
    t.response("GET", `/channels/${CHANNEL}/messages`, Array.from({ length: 50 }, (_, i) =>
        message(idAt(600_000_000_000_000_000n, i), Array.from({ length: 5 }, (_, j) => link(CHANNEL, idAt(700_000_000_000_000_000n, i * 5 + j))).join(" "))));
    for (let i = 0; i < 60; i++) await t.pass(500);
    assert.equal(t.calls.length, 10);
});

test("ReadAllNotificationsButton does not run twice at once", async () => {
    const t = runPlugins([readAllNotificationsButton], {}, LIMITS);
    const channels = Array.from({ length: 250 }, (_, i) => ({ id: String(300_000_000_000_000_000n + BigInt(i)), type: 0, name: "x", last_message_id: "1400000000000000000" }));
    t.signIn(ME, { guilds: [{ ...READY_GUILD, channels }], read_state: { entries: channels.map(({ id }) => ({ id, last_message_id: "1" })) } });
    t.answers["POST /read-states/ack-bulk"] = {};
    const first = t.command(".readall");
    await t.pass(10);
    assert.match((await t.command(".readall"))!.content, /still running/);
    for (let i = 0; i < 12; i++) await t.pass(500);
    assert.match((await first)!.content, /250 channels/);
    assert.equal(t.calls.length, 3);
});

test("ImplicitRelationships asks for at most 500 people once, and again when Discord did not answer", async () => {
    const t = runPlugins([implicitRelationships]);
    t.signIn(ME, { guilds: [READY_GUILD] });
    t.answers["GET /users/@me/affinities/v2"] = { user_affinities: Array.from({ length: 600 }, (_, i) => ({ other_user_id: String(800_000_000_000_000_000n + BigInt(i)), communication_rank: i })) };
    const unanswered = t.command(".implicit");
    await t.pass(10_000);
    await unanswered;
    assert.deepEqual([t.calls.length, t.sent.splice(0).length], [1, 5]);

    const answers = [t.command(".implicit"), t.command(".implicit 2")];
    await t.pass();
    assert.deepEqual([t.calls.length, t.sent.length], [2, 5]);
    for (const { d } of t.sent) t.dispatch("GUILD_MEMBERS_CHUNK", { guild_id: GUILD, nonce: d.nonce, chunk_index: 0, chunk_count: 1, members: d.user_ids.map((id: string) => ({ user: { id, username: id } })) });
    for (const answer of answers) assert.match((await answer)!.content, /Implicit - 500[^]*100 not shown, as only the first 500/);
    await t.command(".implicit 3");
    assert.deepEqual([t.calls.length, t.sent.length], [2, 5]);
});

test("joining a server is the person's own doing", async () => {
    const t = runPlugins([newGuildSettings], {}, { ...LIMITS, automatic: { gap: 0, perMinute: 0, perHour: 0 } });
    t.signIn(ME);
    t.response("POST", "/invites/abc", { guild: { id: GUILD }, new_member: true });
    await t.pass(10);
    assert.deepEqual(t.calls.map(({ call }) => call), [`PATCH /users/@me/guilds/${GUILD}/settings`]);
});

test("what the person sends from the voice window counts as asked for", async () => {
    const t = runPlugins([voiceMessages]);
    // The window is a real server
    mock.timers.reset();
    let url = "";
    mock.method(browser, "open", (address: string) => { url = address; });
    t.signIn(ME);
    await t.command(".voice");
    await (await fetch(`${url}?duration=1&waveform=AAAA&type=audio/mp3`, { method: "POST", body: Buffer.from("x"), headers: { origin: new URL(url).origin } })).text();
    assert.equal(t.calls[0]?.call, "POST /channels/5/attachments");
    t.set("enabled", false);
});

test("a clock that is set back makes nothing wait longer", async () => {
    const { t, context } = withContext({ sends: [3] }, LIMITS);
    t.answers["GET /a"] = t.answers["GET /b"] = {};
    context.send(3, { i: 0 });
    context.send(8, {});
    void context.rest("GET", "/a");
    await t.pass(1000);
    mock.timers.setTime(Date.now() - 3_600_000);
    context.send(3, { i: 1 });
    const reply = context.rest("GET", "/b");
    for (let i = 0; i < 6; i++) await t.pass(1000);
    assert.deepEqual([t.calls.length, t.sent.filter(({ op }) => op === 3).length], [2, 2]);
    assert.equal((await reply).status, 200);
    for (let i = 0; i < 60; i++) await t.pass(1000);
    for (let i = 0; i < 10; i++) context.send(8, {});
    assert.equal(t.sent.filter(({ op }) => op === 8).length, 11);
});

test("what waits when a plugin stops uses up nothing", async () => {
    const contexts: Context[] = [], refused: string[] = [];
    const t = runPlugins(["Stopped", "Other"].map(name => ({ name, description: "", authors: [], start: own => void contexts.push(own) })), {}, LIMITS);
    t.signIn(ME);
    for (let i = 0; i < 20; i++) contexts[0].rest("GET", `/${i}`).catch(error => refused.push(error.message));
    await t.pass();
    t.set("enabled", false);
    await t.pass(1000);
    assert.deepEqual([t.calls.length, refused.length], [1, 19]);
    for (let i = 0; i < 9; i++) void contexts[1].rest("GET", "/other");
    for (let i = 0; i < 9; i++) await t.pass(1000);
    assert.equal(t.calls.length, 10);
});

test("a presence that waits while the connection is lost is sent on the next one", async () => {
    const { t, context } = withContext({ sends: [3] }, LIMITS);
    context.send(3, { i: 0 });
    context.send(3, { i: 1 });
    t.close();
    await t.pass(5000);
    const next = t.connect();
    next.send(6, { session_id: `session of ${ME}` });
    next.dispatch("RESUMED", {});
    assert.deepEqual(next.sent, [{ op: 3, d: { i: 1 } }]);
});

test("nothing is left running after the engine closed", async () => {
    const { t } = withContext({ sends: [3], start: context => context.send(3, { i: 0 }), stop: context => context.send(3, { i: 1 }) }, LIMITS);
    const set = mock.method(globalThis, "setTimeout"), clear = mock.method(globalThis, "clearTimeout");
    t.hub.close();
    const cleared = clear.mock.calls.map(call => call.arguments[0]);
    assert.ok(set.mock.calls.every(({ result }) => cleared.includes(result)));
    assert.equal(set.mock.callCount(), 1);
});

test("a command says why nothing was asked, also when its plugin does not", async () => {
    const t = runPlugins([addAttachments], {}, LIMITS), attach = () => t.command(".attach", { replyTo: MESSAGE, attachments: [{ id: "0", filename: "a", uploaded_filename: "x/a" }] });
    t.signIn(ME);
    t.hub.pause(3_600_000, "a test");
    assert.match((await attach())!.content, /could not be loaded[^]*\n-# Discord asked to wait\. Try again in 60 minutes\.$/);
});

test("links of strangers leave something for the other plugins", async () => {
    let context: Context;
    const t = runPlugins([messageLinkEmbeds, { name: "Test", description: "", authors: [], start(own) { context = own; } }], {}, LIMITS);
    t.signIn(ME, { guilds: [READY_GUILD] });
    t.answers["GET /a"] = {};
    t.response("GET", `/channels/${CHANNEL}/messages`, []);
    for (let i = 0; i < 900; i++) {
        const id = 700_000_000_000_000_000n + BigInt(i);
        t.answers[`GET /channels/${CHANNEL}/messages?limit=1&around=${id}`] = [];
        t.dispatch("MESSAGE_CREATE", { id: String(id + 1000n), channel_id: CHANNEL, author: { id: "9", username: "ann" }, content: `https://discord.com/channels/${GUILD}/${CHANNEL}/${id}` });
        await t.pass(2000);
    }
    assert.equal(t.calls.length, 30);
    const reply = context!.rest("GET", "/a");
    await t.pass(1000);
    assert.equal((await reply).status, 200);
});

test("BetterSessions looks again when its last check is in the future, as after a wrong clock", async () => {
    const t = runPlugins([betterSessions]);
    t.saved.BetterSessions = { [`last check of ${ME}`]: Date.now() + 1e9 };
    t.signIn(ME);
    await t.pass();
    assert.deepEqual(t.calls.map(({ call }) => call), ["GET /auth/sessions"]);
});

test("a command says that Discord ended the session", async () => {
    const t = runPlugins([addAttachments]), { session } = connectAs(t.hub, "me"), calls: string[] = [];
    session.onDispatch({ op: 0, t: "READY", s: 1, d: { user: { id: ME }, session_id: "session" } });
    const attach = () => t.hub.request({
        method: "POST", route: `/channels/${CHANNEL}/messages`, query: new URLSearchParams(),
        body: { content: ".attach", message_reference: { message_id: MESSAGE }, attachments: [{ id: "0", filename: "a", uploaded_filename: "x/a" }] }
    }, async (_, route) => {
        calls.push(route);
        return { status: 401, body: null };
    }, "me") as Promise<RestReply>;
    await attach();
    assert.match((await attach()).body.content, /no longer accepts this session\. Restart Discord, or sign in again\.$/);
    assert.equal(calls.length, 1);
});
