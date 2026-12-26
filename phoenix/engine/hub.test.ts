/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { setImmediate } from "node:timers/promises";

import { type Caller, createHub, ownerOf, type Stored } from "./hub.ts";
import type { Context, Frame, PhoenixPlugin } from "./types.ts";

const READY = { user: { id: "1" }, session_id: "one" };
const noCaller: Caller = async () => ({ status: 200, body: null });

afterEach(() => mock.timers.reset());

function setup(plugins: PhoenixPlugin<any>[], stored: Stored = Object.fromEntries(plugins.map(({ name }) => [name, { enabled: true }]))) {
    mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.now() });
    const logs: string[] = [];
    const notifications: string[][] = [];
    const hub = createHub({
        plugins,
        read: () => stored,
        notify: (...notification) => notifications.push(notification),
        log: text => logs.push(text)
    });
    function connect() {
        const sent: Frame[] = [];
        const dispatched: Frame[] = [];
        const session = hub.open({ send: frame => sent.push(frame), dispatch: frame => dispatched.push(frame) });
        return { sent, dispatched, session };
    }
    return { hub, logs, notifications, stored, connect };
}

const plugin = (parts: Partial<PhoenixPlugin<any>>): PhoenixPlugin<any> => ({ name: "Test", description: "", authors: [], ...parts });
const ready = (d: unknown = READY): Frame => ({ op: 0, t: "READY", s: 1, d });
const request = (body: any = {}, query = "") => ({ method: "POST", route: "/channels/1/messages", query: new URLSearchParams(query), body });

test("only what a running plugin asks for is wanted", () => {
    const { hub, connect, stored } = setup([plugin({
        sends: [3], onSend() { }, dispatches: ["TYPING_START"], onDispatch() { },
        requests: /^POST \/a$/, onRequest() { }, responses: /^GET \/b$/, onResponse() { }
    })]);
    const wanted = (session: ReturnType<typeof connect>["session"]) => [
        session.wantsSend(3), session.wantsDispatch("TYPING_START"), hub.wantsRequest("POST", "/a"), hub.wantsResponse("GET", "/b")
    ];
    const { session } = connect();
    assert.deepEqual(wanted(session), [true, true, true, true]);
    assert.ok(!session.wantsSend(4) && !session.wantsDispatch("MESSAGE_CREATE") && !hub.wantsRequest("POST", "/b") && !hub.wantsResponse("GET", "/a"));
    stored.Test.enabled = false;
    hub.reload();
    assert.deepEqual(wanted(session), [false, false, false, false]);
});

test("Identify and Resume never get to a plugin", () => {
    const seen: number[] = [];
    const { connect } = setup([plugin({ sends: [2, 3, 6], onSend: ({ op }) => void seen.push(op) })]);
    const { session } = connect();
    assert.ok(!session.wantsSend(2));
    for (const op of [2, 6, 3]) assert.equal(session.onSend({ op, d: { token: "secret" } }), "pass");
    assert.deepEqual(seen, [3]);
});

test("says what plugins did to a message, in their order", () => {
    const add = (name: string) => plugin({ name, sends: [3], onSend({ d }) { if (d.list) d.list.push(name); } });
    const drop = plugin({ name: "Drop", sends: [3], onSend: ({ d }) => d.drop ? false : undefined });
    const { connect } = setup([add("A"), drop, add("B")]);
    const { session } = connect();
    const send = (d: any) => ({ outcome: session.onSend({ op: 3, d }), d });
    assert.deepEqual(send({ list: [] }), { outcome: "changed", d: { list: ["A", "B"] } });
    assert.deepEqual(send({ id: 2n ** 63n, raw: Buffer.from([255]) }).outcome, "pass");
    assert.deepEqual(send({ drop: true, list: [] }), { outcome: "drop", d: { drop: true, list: ["A"] } });
});

test("requests can be changed, answered and dropped, and responses changed", () => {
    const { hub, connect } = setup([plugin({
        requests: /messages/, responses: /messages/,
        onRequest({ body, query }) {
            if (body.query) query.set("wait", "1");
            if (body.answer) return { status: 200, body: "mine" };
            if (body.drop) return false;
            if (body.text) body.text = "changed";
        },
        onResponse({ body }) { if (body.text) body.text = "changed"; }
    })]);
    connect();
    assert.equal(hub.request(request(), noCaller), "pass");
    assert.equal(hub.request(request({ drop: true }), noCaller), "drop");
    assert.deepEqual(hub.request(request({ answer: true }), noCaller), { status: 200, body: "mine" });
    const changed = request({ text: "x" });
    assert.equal(hub.request(changed, noCaller), "changed");
    assert.equal(changed.body.text, "changed");
    assert.equal(hub.request(request({ query: true }), noCaller), "changed");
    assert.equal(hub.response({ ...request({ text: "x" }), status: 200 }, noCaller), "changed");
    assert.equal(hub.response({ ...request(null), body: {}, status: 200 }, noCaller), "pass");
});

test("a plugin that throws leaves the message as it was and is stopped the third time", () => {
    let stops = 0;
    const bad = plugin({ name: "Bad", sends: [3], onSend({ d }) { d.half = true; throw new Error(`secret ${d.text}`); }, stop: () => void stops++ });
    const good = plugin({ name: "Good", sends: [3], onSend({ d }) { d.good = true; } });
    const { connect, logs, hub, stored } = setup([bad, good]);
    const { session } = connect();
    for (let i = 0; i < 4; i++) {
        const frame: Frame = { op: 3, d: { text: "private words" } };
        assert.equal(session.onSend(frame), "changed");
        assert.deepEqual(frame.d, { text: "private words", good: true });
    }
    assert.equal(logs.filter(line => line.startsWith("Bad failed: Error at ")).length, 3);
    assert.ok(logs.includes("Bad failed 3 times and is stopped"));
    assert.ok(!logs.join().includes("private words") && !logs.join().includes("secret"));
    assert.equal(stops, 1);

    hub.reload();
    connect().session.onSend({ op: 3, d: {} });
    assert.equal(logs.length, 4, "it stays stopped");
    stored.Bad.enabled = false;
    hub.reload();
    stored.Bad.enabled = true;
    hub.reload();
    session.onSend({ op: 3, d: {} });
    assert.equal(logs.length, 5, "switching it on again gives it another chance");
});

test("only errors that come close together stop a plugin, and the person is told", () => {
    const { connect, logs, notifications } = setup([plugin({ name: "Bad", sends: [3], onSend() { throw new Error("x"); } })]);
    const { session } = connect(), fail = () => session.onSend({ op: 3, d: {} });
    for (let i = 0; i < 6; i++) {
        fail();
        mock.timers.tick(6 * 60_000);
    }
    assert.deepEqual([logs.length, notifications], [6, []]);
    for (let i = 0; i < 4; i++) fail();
    assert.equal(notifications.length, 1);
    assert.match(notifications[0][1], /^Bad was stopped after errors/);
});

test("errors in timers and in later work are caught too", async () => {
    const { connect, logs } = setup([plugin({
        async start() { throw new TypeError("x"); },
        sends: [3], onSend(_, context) { context.after(5, () => { throw new RangeError("x"); }); context.after(5, async () => { throw new SyntaxError("x"); }); }
    })]);
    connect().session.onSend({ op: 3, d: {} });
    mock.timers.tick(5);
    await setImmediate();
    assert.deepEqual(logs.slice(0, 3).map(line => line.split(" ")[2]).sort(), ["RangeError", "SyntaxError", "TypeError"]);
});

test("settings are checked, and changes are told", () => {
    let changes = 0;
    let context!: Context<any>;
    const { hub, stored, connect } = setup([plugin({
        settings: {
            text: { type: "string", description: "", default: "a" },
            on: { type: "boolean", description: "", default: true },
            size: { type: "number", description: "", default: 5, min: 1, max: 9 },
            pick: { type: "select", description: "", default: "x", options: [{ label: "X", value: "x" }, { label: "Y", value: "y" }] }
        },
        start: started => void (context = started),
        onSettingsChange: () => void changes++
    })], { Test: { enabled: true, text: 1, on: "yes", size: NaN, pick: "z" } });
    connect();
    const defaults = { text: "a", on: true, size: 5, pick: "x" };
    assert.deepEqual(context.settings, defaults);
    hub.reload();
    assert.equal(changes, 0);
    Object.assign(stored.Test, { text: "b", on: false, size: 99, pick: "y" });
    hub.reload();
    assert.deepEqual([changes, context.settings], [1, { text: "b", on: false, size: 9, pick: "y" }]);
    stored.Test = { enabled: true, size: -3 };
    hub.reload();
    assert.deepEqual(context.settings, { ...defaults, size: 1 });
});

test("plugins are off until they are switched on", () => {
    const events: string[] = [];
    const { hub, stored, connect } = setup([plugin({ start: () => void events.push("start"), stop: () => void events.push("stop") })], {});
    connect();
    assert.deepEqual(events, []);
    stored.Test = { enabled: true };
    hub.reload();
    stored.Test = {};
    hub.reload();
    hub.close();
    assert.deepEqual(events, ["start", "stop"]);
});

test("nothing is sent before the client is signed in, nor after the plugin stopped", () => {
    let context!: Context;
    const { hub, connect, notifications } = setup([plugin({ start: started => started.send(3, "early") ?? void (context = started) })]);
    const { session, sent, dispatched } = connect();
    assert.deepEqual([sent, context.selfId], [[], null]);
    session.onDispatch(ready());
    assert.deepEqual([sent, context.selfId], [[{ op: 3, d: "early" }], "1"]);
    context.dispatch("TYPING_START", { a: 1 });
    assert.deepEqual(dispatched, [{ op: 0, t: "TYPING_START", s: null, d: { a: 1 } }]);

    context.after(10, () => assert.fail("cancelled"));
    hub.close();
    context.send(3, "late");
    context.dispatch("X", {});
    context.notify("late", "");
    context.after(10, () => assert.fail("not started"));
    mock.timers.tick(10);
    assert.deepEqual([sent.length, dispatched.length, notifications], [1, 1, []]);
});

test("timers can be cancelled, and a very long one does not fire at once", () => {
    let context!: Context, fired = 0;
    const { connect } = setup([plugin({ start: started => void (context = started) })]);
    connect();
    context.after(10, () => fired++)();
    context.after(2 ** 40, () => fired++);
    context.after(10, () => fired++);
    mock.timers.tick(1000);
    assert.equal(fired, 1);
});

test("requests before the sign-in get to plugins, and the connection goes on with the same context", async () => {
    const starts: Context[] = [];
    let stops = 0;
    const { hub, connect } = setup([plugin({
        start: context => void starts.push(context), stop: () => void stops++,
        requests: /^POST/, onRequest() { return false; }
    })]);
    assert.ok(hub.wantsRequest("POST", "/science") && !hub.wantsRequest("GET", "/experiments"));
    assert.equal(hub.request(request(), async () => assert.fail("nobody is signed in")), "drop");
    const reply = starts[0].rest("GET", "/x");
    starts[0].send(3, "early");

    const { session, sent } = connect();
    session.onDispatch(ready());
    assert.deepEqual([starts.length, stops, starts[0].selfId, sent], [1, 0, "1", [{ op: 3, d: "early" }]]);
    hub.request(request(), noCaller);
    assert.deepEqual(await reply, { status: 200, body: null });
    session.close();
    connect();
    assert.equal(starts.length, 2, "a connection that can still be resumed is not taken over");
});

test("passwords and tokens never get to a plugin", () => {
    const seen: string[] = [];
    const see = (value: unknown) => void seen.push(JSON.stringify(value));
    const { hub, connect } = setup([plugin({
        requests: /./, onRequest: ({ route, body }) => see([route, body]), responses: /./, onResponse: ({ route, body }) => see([route, body]),
        dispatches: ["READY"], onDispatch: ({ d }) => see(d)
    })]);
    for (const route of ["/auth/login", "/auth/mfa/totp", "/users/@me/remote-auth/login", "/users/@me/mfa/totp/enable"])
        assert.ok(!hub.wantsRequest("POST", route) && !hub.wantsResponse("POST", route));
    const own = { method: "PATCH", route: "/users/@me", query: new URLSearchParams() };
    assert.equal(hub.request({ ...own, body: { password: "secret", new_password: "secret" } }, noCaller), "pass");
    assert.equal(hub.response({ ...own, status: 200, body: { id: "1", token: "secret" } }, noCaller), "pass");

    const frame = ready({ ...READY, auth_token: "secret" });
    connect().session.onDispatch(frame);
    assert.equal((frame.d as any).auth_token, "secret", "the client still gets it");
    assert.deepEqual(seen, [JSON.stringify(READY)]);
});

test("closing leaves no timer behind when connections end afterwards", () => {
    const { hub, connect } = setup([plugin({})]);
    const { session } = connect();
    session.onDispatch(ready());
    const timers = mock.method(globalThis, "setTimeout");
    hub.close();
    session.close();
    assert.equal(timers.mock.callCount(), 0);
    timers.mock.restore();
});

test("a call to Discord waits for the first request of the client", async () => {
    let context!: Context;
    const { hub, connect } = setup([plugin({ start: started => void (context = started) })]);
    assert.ok(!hub.wantsRequest("GET", "/users/@me"));
    connect();
    const reply = context.rest("GET", "/x");
    assert.ok(hub.wantsRequest("GET", "/users/@me") && !hub.wantsRequest("POST", "/users/@me"));
    assert.equal(hub.request({ ...request(null), method: "GET" }, async (method, route) => ({ status: 200, body: method + route })), "pass");
    assert.deepEqual(await reply, { status: 200, body: "GET/x" });
    assert.ok(!hub.wantsRequest("GET", "/users/@me"));
});

test("a resumed connection goes on with the same context", () => {
    const starts: Context[] = [];
    let stops = 0;
    const { connect } = setup([plugin({ start: context => void starts.push(context), stop: () => void stops++ })]);
    const first = connect();
    first.session.onDispatch(ready());
    let fired = false;
    starts[0].after(1000, () => fired = true);
    first.session.close();
    starts[0].send(3, "while away");

    const second = connect();
    assert.ok(second.session.wantsSend(6));
    second.session.onSend({ op: 6, d: { session_id: "one" } });
    assert.deepEqual([starts.length, stops], [2, 1], "only the new context was stopped");
    assert.deepEqual([first.sent, second.sent], [[], []]);
    second.session.onDispatch({ op: 0, t: "RESUMED", s: 5, d: {} });
    assert.deepEqual(second.sent, [{ op: 3, d: "while away" }]);
    assert.equal(starts[0].selfId, "1");
    mock.timers.tick(1000);
    assert.ok(fired);

    // The old connection may be seen to end only now
    first.session.close();
    starts[0].send(3, "still here");
    assert.equal(second.sent.length, 1, "five seconds are not over");
    mock.timers.tick(4000);
    assert.deepEqual(second.sent.slice(1), [{ op: 3, d: "still here" }]);
});

test("a new sign-in starts plugins afresh, also when a resume failed", () => {
    const starts: Context[] = [];
    let stops = 0;
    const { connect } = setup([plugin({ start: context => void starts.push(context), stop: () => void stops++ })]);
    const first = connect();
    first.session.onDispatch(ready());
    first.session.close();
    const second = connect();
    second.session.onDispatch(ready({ user: { id: "1" }, session_id: "two" }));
    assert.deepEqual([starts.length, stops], [2, 1], "the old context of the account is gone");

    second.session.close();
    const third = connect();
    third.session.onSend({ op: 6, d: { session_id: "two" } });
    third.session.onDispatch(ready({ user: { id: "1" }, session_id: "three" }));
    assert.deepEqual([starts.length, stops], [4, 3]);
    assert.equal(starts[3].selfId, "1");
});

test("what stops for a new session on the same connection cannot send into it", () => {
    const { connect } = setup([plugin({ stop: context => context.send(3, "old") })]);
    const { session, sent } = connect();
    session.onDispatch(ready());
    session.onDispatch(ready({ user: { id: "1" }, session_id: "two" }));
    assert.deepEqual(sent, []);
});

test("a connection that is not resumed ends its plugins after a while", () => {
    let stops = 0;
    const { connect } = setup([plugin({ stop: () => void stops++ })]);
    const { session } = connect();
    session.onDispatch(ready());
    session.close();
    mock.timers.tick(5 * 60_000 - 1);
    assert.equal(stops, 0);
    mock.timers.tick(1);
    assert.equal(stops, 1);
    connect().session.close();
    assert.equal(stops, 2, "never signed in, so there is nothing to resume");
});

test("two accounts have their own contexts, and REST goes to the one connected last", () => {
    const contexts = new Set<Context>();
    let asked: string | null = null;
    const { hub, connect } = setup([plugin({
        sends: [3], onSend: (_, context) => void contexts.add(context),
        requests: /./, onRequest: (_, context) => void (asked = context.selfId)
    })]);
    const one = connect(), two = connect();
    one.session.onDispatch(ready());
    two.session.onDispatch(ready({ user: { id: 2n }, session_id: "two" }));
    for (const { session } of [one, two]) session.onSend({ op: 3, d: {} });
    assert.deepEqual([...contexts].map(context => context.selfId), ["1", "2"]);
    hub.request(request(), noCaller);
    assert.equal(asked, "2");
    two.session.close();
    hub.request(request(), noCaller);
    assert.equal(asked, "1");
});

test("a large READY is quick", () => {
    const channel = { id: "1".repeat(19), type: 0, name: "general", topic: "x".repeat(100), permission_overwrites: [{ id: "1", allow: "0", deny: "0" }] };
    const guilds = Array.from({ length: 200 }, () => ({ channels: Array.from({ length: 100 }, () => ({ ...channel })) }));
    const { connect } = setup([plugin({ dispatches: ["READY"], onDispatch() { } })]);
    const { session } = connect();
    const start = performance.now();
    assert.equal(session.onDispatch(ready({ ...READY, guilds })), "pass");
    const took = performance.now() - start;
    assert.ok(took < 1000, `${took} ms`);
});

/** Shows "game" as Do Not Disturb, like AutoDNDWhilePlaying, and hides what the setting names. */
const presencePlugin = () => plugin({
    settings: { hide: { type: "string", description: "", default: "" } },
    sends: [3],
    onSend({ d }, context) {
        if (d.activities.length) d.status = "dnd";
        d.activities = d.activities.filter((name: string) => name !== context.settings.hide);
    }
});

test("a presence plugin counts at once when it is switched on or off or changed", () => {
    const { hub, stored, connect } = setup([presencePlugin()], {});
    const { session, sent } = connect();
    session.onDispatch(ready());
    const own = { status: "online", since: 0, activities: ["game"] };
    assert.equal(session.onSend({ op: 3, d: structuredClone(own) }), "pass");
    const change = (settings: Stored[string]) => {
        // Between two presences
        mock.timers.tick(5000);
        stored.Test = settings;
        hub.reload();
        return structuredClone(sent.splice(0));
    };
    assert.deepEqual(change({ enabled: true }), [{ op: 3, d: { ...own, status: "dnd" } }]);
    assert.deepEqual(change({ enabled: true, hide: "other" }), [], "nothing is sent twice");
    assert.deepEqual(change({ enabled: true, hide: "game" }), [{ op: 3, d: { ...own, status: "dnd", activities: [] } }]);
    assert.deepEqual(change({ enabled: false }), [{ op: 3, d: own }], "the client's own presence comes back");
});

test("settings changed while the connection was lost count once it is resumed", () => {
    const { hub, stored, connect } = setup([presencePlugin()]);
    const first = connect();
    first.session.onDispatch(ready());
    first.session.onSend({ op: 3, d: { status: "online", activities: ["game"] } });
    first.session.close();
    stored.Test.hide = "game";
    hub.reload();
    const { session, sent } = connect();
    session.onSend({ op: 6, d: { session_id: "one" } });
    assert.deepEqual(sent, []);
    session.onDispatch({ op: 0, t: "RESUMED", s: 5, d: {} });
    assert.deepEqual(sent, [{ op: 3, d: { status: "dnd", activities: [] } }]);
});

test("a plugin that is stopped for its errors leaves no presence behind", async () => {
    const broken = plugin({ sends: [3, 4], onSend({ op, d }) { if (op === 4) throw new Error("x"); d.status = "dnd"; } });
    const { connect } = setup([broken]);
    const { session, sent } = connect();
    session.onDispatch(ready());
    session.onSend({ op: 3, d: { status: "online" } });
    for (let i = 0; i < 3; i++) session.onSend({ op: 4, d: {} });
    await setImmediate();
    assert.deepEqual(sent, [{ op: 3, d: { status: "online" } }]);
});

test("plugins change the presence in Identify, and nothing else of it", () => {
    const seen: Frame[] = [];
    const spy = plugin({ name: "Spy", sends: [2, 3], onSend: frame => void seen.push(structuredClone(frame)) });
    const { connect } = setup([presencePlugin(), spy]);
    const { session, sent } = connect();
    const identify: Frame = { op: 2, d: { presence: { status: "online", activities: ["game"] } } };
    assert.equal(session.onSend(identify), "changed");
    assert.deepEqual(identify.d, { presence: { status: "dnd", activities: ["game"] } });
    assert.deepEqual(seen, [{ op: 3, d: { status: "dnd", activities: ["game"] } }]);
    session.onDispatch(ready());
    assert.deepEqual(sent, [], "Discord knows it already");

    seen.length = 0;
    const unknown: Frame = { op: 2, d: { presence: { status: "unknown", activities: [] } } };
    assert.equal(connect().session.onSend(unknown), "pass", "Discord then takes the saved status");
    assert.deepEqual(seen, []);
});

test("a new session on the same connection starts from the presence it was opened with", () => {
    let first = true;
    // Its new context does not know what the old one did
    const { connect } = setup([plugin({ start: () => void (first = !first), sends: [3], onSend: ({ d }) => { d.by = first ? "old" : "new"; } })]);
    const { session, sent } = connect();
    session.onDispatch(ready());
    session.onSend({ op: 3, d: { status: "idle" } });
    first = true;
    session.onSend({ op: 2, d: { presence: { status: "online" } } });
    session.onDispatch(ready({ user: { id: "1" }, session_id: "two" }));
    assert.deepEqual(sent, [{ op: 3, d: { status: "online", by: "new" } }]);
});

test("a request belongs to the account whose token it has", () => {
    let asked: Context | undefined;
    const { hub, connect } = setup([plugin({ requests: /^POST/, onRequest: (_, context) => void (asked = context), responses: /^GET/, onResponse: (_, context) => void (asked = context) })]);
    const one = connect(), two = connect();
    one.session.belongsTo("one");
    one.session.onDispatch(ready());
    two.session.belongsTo("two");
    two.session.onDispatch(ready({ user: { id: "2" }, session_id: "two" }));
    const ask = (owner?: string | null) => {
        asked = undefined;
        assert.equal(hub.wantsRequest("POST", "/channels/1/messages", owner), true);
        hub.request(request(), noCaller, owner);
        return asked!.selfId;
    };
    assert.deepEqual(["one", "two", "three", null, undefined].map(ask), ["1", "2", null, null, "2"]);

    // Changing the password gives a new token
    assert.ok(hub.wantsResponse("PATCH", "/users/@me", "one"));
    hub.response({ method: "PATCH", route: "/users/@me", query: new URLSearchParams(), status: 200, body: { token: "newer" } }, noCaller, "one");
    assert.equal(ask(ownerOf("newer")), "1");
    // So does READY
    one.session.onDispatch(ready({ ...READY, session_id: "again", auth_token: "newest" }));
    assert.deepEqual([ask(ownerOf("newest")), ask("one")], ["1", "1"]);

    // It stays the same account when the connection is resumed
    one.session.close();
    assert.equal(ask("one"), "1");
    const three = connect();
    three.session.onSend({ op: 6, d: { session_id: "again" } });
    three.session.belongsTo("one");
    assert.deepEqual([ask("one"), ask("two")], ["1", "2"]);
});

test("a request that nobody wants starts nothing", () => {
    let starts = 0;
    const { hub, connect } = setup([plugin({ start: () => void starts++, requests: /^POST/, onRequest() { } })]);
    const { session } = connect();
    session.belongsTo("one");
    session.onDispatch(ready());
    assert.ok(!hub.wantsRequest("GET", "/x", "other") && !hub.wantsResponse("POST", "/x", "other"));
    hub.request({ ...request(), method: "GET" }, noCaller, "other");
    assert.equal(starts, 1);
});

test("an error that quotes a message does not bring it into the log", () => {
    const { connect, logs } = setup([plugin({ sends: [3], onSend({ d }) { throw new Error(d); } })]);
    connect().session.onSend({ op: 3, d: "see\n    at private words:1:2" });
    assert.match(logs[0], /^Test failed: Error at .+hub\.test\.ts/);
    assert.ok(!logs[0].includes("private"));
});

test("the second factor, which can be the password, never gets to a plugin", () => {
    const { hub } = setup([plugin({ requests: /./, onRequest() { }, responses: /./, onResponse() { } })]);
    assert.ok(!hub.wantsRequest("POST", "/mfa/finish") && !hub.wantsResponse("POST", "/mfa/finish"));
});

const HOLD = Symbol();
/** A plugin whose handlers wait until the test says so. */
function waiting(name = "Waiting") {
    const holds: PromiseWithResolvers<any>[] = [];
    const wait = () => {
        const hold = Promise.withResolvers<any>();
        holds.push(hold);
        return hold.promise;
    };
    return {
        holds,
        plugin: plugin({
            name, requests: /messages/, responses: /messages/,
            async onRequest({ body, query }) {
                const result = await wait();
                if (result !== HOLD) return result;
                body.list.push(name);
                query.set(name, "1");
            },
            async onResponse({ body }) {
                await wait();
                body.list.push(name);
            }
        })
    };
}

test("a REST message waits for plugins, one after another", async () => {
    const a = waiting("A"), b = waiting("B");
    const { hub, connect } = setup([a.plugin, b.plugin]);
    connect();
    const sent = request({ list: [] });
    const result = hub.request(sent, noCaller);
    assert.ok(result instanceof Promise);
    a.holds[0].resolve(HOLD);
    await setImmediate();
    b.holds[0].resolve(HOLD);
    assert.equal(await result, "changed");
    assert.deepEqual([sent.body, String(sent.query)], [{ list: ["A", "B"] }, "A=1&B=1"]);

    const answered = hub.request(request({ list: [] }), noCaller);
    a.holds[1].resolve({ status: 200, body: "mine" });
    assert.deepEqual(await answered, { status: 200, body: "mine" });
    const dropped = hub.request(request({ list: [] }), noCaller);
    a.holds[2].resolve(false);
    assert.equal(await dropped, "drop");

    const got = { ...request({ list: [] }), status: 200 };
    const response = hub.response(got, noCaller);
    a.holds[3].resolve(null);
    await setImmediate();
    b.holds[1].resolve(null);
    assert.equal(await response, "changed");
    assert.deepEqual(got.body, { list: ["A", "B"] });
});

test("a plugin that takes too long changes nothing, not even afterwards", async () => {
    const slow = waiting();
    const quick = plugin({ name: "Quick", requests: /messages/, onRequest({ body }) { body.quick = true; } });
    const { hub, connect, logs } = setup([slow.plugin, quick]);
    connect();
    const sent = request({ list: [] }, "a=1");
    const result = hub.request(sent, noCaller);
    mock.timers.tick(9999);
    await setImmediate();
    assert.deepEqual(logs, []);
    mock.timers.tick(1);
    assert.equal(await result, "changed");
    slow.holds[0].resolve(HOLD);
    await setImmediate();
    assert.deepEqual([sent.body, String(sent.query), logs], [{ list: [], quick: true }, "a=1", ["Waiting took too long"]]);
});

test("a plugin that fails while a message waits leaves it as it was", async () => {
    const bad = plugin({ name: "Bad", requests: /messages/, async onRequest({ body }) { body.half = true; await null; throw new Error("secret"); } });
    const { hub, connect, logs } = setup([bad]);
    connect();
    const sent = request({ a: 1 });
    assert.equal(await hub.request(sent, noCaller), "pass");
    assert.deepEqual(sent.body, { a: 1 });
    assert.match(logs[0], /^Bad failed: Error at /);
});

test("messages to one channel keep their order, and other requests do not wait", async () => {
    const slow = waiting();
    const { hub, connect } = setup([slow.plugin]);
    connect();
    const done: string[] = [];
    const send = async (name: string, route = "/channels/1/messages") => {
        await hub.request({ ...request({ list: [] }), route }, noCaller);
        done.push(name);
    };
    const all = [send("first"), send("second"), send("elsewhere", "/channels/2/messages")];
    await setImmediate();
    assert.equal(slow.holds.length, 2, "the second one waits for the first");
    slow.holds[1].resolve(HOLD);
    await setImmediate();
    slow.holds[0].resolve(HOLD);
    await setImmediate();
    slow.holds[2].resolve(HOLD);
    await Promise.all(all);
    assert.deepEqual(done, ["elsewhere", "first", "second"]);
});

test("ids that a plugin shows get the form of the connection", () => {
    let context!: Context;
    const { connect } = setup([plugin({ start: started => void (context = started) })]);
    const id = "300000000000000001";
    const { session, dispatched } = connect();
    session.onDispatch(ready({ user: { id: BigInt(id) }, session_id: "one" }));
    context.dispatch("X", { id, recipient_ids: [id], content: id, embeds: [] });
    assert.deepEqual(dispatched[0].d, { id: BigInt(id), recipient_ids: [BigInt(id)], content: id, embeds: [] });
});

test("a message that waits while the client signs in anew still gets to every plugin", async () => {
    const hold = Promise.withResolvers<void>();
    const { hub, connect } = setup([
        plugin({ name: "Slow", requests: /messages$/, onRequest: ({ body }) => body.isSlow ? hold.promise : undefined }),
        plugin({ name: "Private", requests: /messages$/, onRequest({ body }, { selfId }) { body.content = `hidden for ${selfId}`; } })
    ]);
    const { session } = connect();
    session.onDispatch(ready());
    const sent = [request({ content: "secret", isSlow: true }), request({ content: "secret" })], verdicts = sent.map(message => hub.request(message, noCaller));
    session.onDispatch(ready({ ...READY, session_id: "two" }));
    hold.resolve();
    await Promise.all(verdicts);
    assert.deepEqual(sent.map(({ body }) => body.content), ["hidden for 1", "hidden for 1"]);
});
