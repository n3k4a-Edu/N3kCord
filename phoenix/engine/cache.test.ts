/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { withStringIds } from "./etf.ts";
import { fieldAt, FIXED32, FIXED64, readFields, VARINT, varint, withField, writeFields } from "./proto.ts";
import { runPlugin } from "./testing.ts";
import type { Context, PhoenixPlugin } from "./types.ts";

const id = (n: number) => String(300_000_000_000_000_000n + BigInt(n));
const ME = id(1), FRIEND = id(2), GUILD = id(10), CHANNEL = id(20), THREAD = id(21), GROUP = id(22), ROLE = id(30);
/** The way ETF has them. */
const toEtf = (value: any): any => typeof value === "string" && /^\d{18}$/.test(value) ? BigInt(value)
    : Array.isArray(value) ? value.map(toEtf)
        : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, toEtf(item)])) : value;

const status = (text: string) => withField(Buffer.alloc(0), [11, 1, 1], Buffer.from(text));
const READY = {
    v: 9, session_id: "abc", user: { id: ME, username: "me" }, users: [{ id: FRIEND, username: "friend", global_name: "Friend" }],
    user_settings_proto: status("online").toString("base64"),
    guilds: [{
        id: GUILD, data_mode: "full", member_count: 5, properties: { name: "Guild", owner_id: FRIEND, features: ["COMMUNITY"] }, emojis: [{ id: "1" }],
        roles: [{ id: GUILD, name: "@everyone", permissions: "1024" }], channels: [{ id: CHANNEL, type: 0, name: "general" }], threads: [{ id: THREAD, parent_id: CHANNEL, type: 11 }]
    }],
    merged_members: [[{ user_id: ME, nick: "Me", roles: [ROLE] }]],
    private_channels: [{ id: GROUP, type: 3, recipient_ids: [FRIEND] }],
    relationships: [{ id: FRIEND, type: 1, nickname: null, since: "2020" }]
};

for (const [form, as] of [["JSON", (value: any) => value], ["ETF", toEtf]] as const) {
    test(`what Discord tells is remembered with ids as text (${form})`, () => {
        let context!: Context;
        const plugin: PhoenixPlugin<any> = { name: "Test", description: "", authors: [], needsCache: true, start: started => void (context = started) };
        const t = runPlugin(plugin), { cache } = context;
        const tell = (name: string, d: any) => assert.equal(t.dispatch(name, as(d)).outcome, "pass");
        // Also while the plugin is off
        t.set("enabled", false);
        tell("READY", READY);
        t.set("enabled", true);
        assert.equal(context.cache, cache);
        assert.deepEqual([cache.me!.id, cache.sessionId], [ME, "abc"]);
        const { roles, ...guild } = cache.guilds.get(GUILD)!;
        assert.deepEqual(guild, { id: GUILD, data_mode: "full", member_count: 5, name: "Guild", owner_id: FRIEND, features: ["COMMUNITY"], isComplete: true });
        assert.equal(roles.get(GUILD)!.name, "@everyone");
        assert.deepEqual([cache.channels.get(CHANNEL)!.guild_id, cache.channels.get(THREAD)!.parent_id, cache.channels.get(GROUP)], [GUILD, CHANNEL, { id: GROUP, type: 3, recipient_ids: [FRIEND], guild_id: null }]);
        assert.deepEqual(cache.member(GUILD, ME), { user_id: ME, nick: "Me", roles: [ROLE] });
        assert.deepEqual([cache.users.get(FRIEND)!.global_name, cache.relationships.get(FRIEND)!.type], ["Friend", 1]);

        tell("GUILD_ROLE_CREATE", { guild_id: GUILD, role: { id: ROLE, name: "Mod" } });
        tell("GUILD_UPDATE", { id: GUILD, name: "New" });
        assert.deepEqual([cache.guilds.get(GUILD)!.name, cache.guilds.get(GUILD)!.roles.size], ["New", 2]);
        tell("GUILD_ROLE_DELETE", { guild_id: GUILD, role_id: ROLE });
        assert.ok(!cache.guilds.get(GUILD)!.roles.has(ROLE));

        tell("GUILD_MEMBER_LIST_UPDATE", { guild_id: GUILD, ops: [{ op: "SYNC", items: [{ group: {} }, { member: { user: { id: FRIEND, username: "friend" }, nick: "F", roles: [], presence: {} } }] }] });
        assert.deepEqual(cache.member(GUILD, FRIEND), { user_id: FRIEND, nick: "F", roles: [] });
        tell("GUILD_MEMBER_UPDATE", { guild_id: GUILD, user: { id: FRIEND, username: "friend" }, nick: null, roles: [ROLE] });
        assert.deepEqual(cache.member(GUILD, FRIEND), { user_id: FRIEND, nick: null, roles: [ROLE] });

        tell("READY_SUPPLEMENTAL", { guilds: [{ id: GUILD, voice_states: [{ user_id: FRIEND, channel_id: CHANNEL }] }], merged_members: [[]] });
        assert.deepEqual(cache.voiceStates.get(FRIEND), { user_id: FRIEND, channel_id: CHANNEL, guild_id: GUILD });
        tell("VOICE_STATE_UPDATE", { user_id: FRIEND, channel_id: id(40), guild_id: id(11) });
        tell("VOICE_STATE_UPDATE", { user_id: FRIEND, channel_id: null, guild_id: GUILD });
        assert.equal(cache.voiceStates.get(FRIEND)!.guild_id, id(11), "leaving one server does not undo joining the next");
        tell("VOICE_STATE_UPDATE", { user_id: FRIEND, channel_id: null, guild_id: id(11) });
        assert.equal(cache.voiceStates.size, 0);

        tell("CHANNEL_RECIPIENT_ADD", { channel_id: GROUP, user: { id: id(3), username: "third" } });
        assert.deepEqual(cache.channels.get(GROUP)!.recipient_ids, [FRIEND, id(3)]);
        tell("RELATIONSHIP_REMOVE", { id: FRIEND });
        assert.equal(cache.relationships.size, 0);

        const partial = withField(Buffer.alloc(0), [12, 1], Buffer.from("x"));
        tell("USER_SETTINGS_PROTO_UPDATE", { settings: { type: 1, proto: partial.toString("base64") }, partial: true });
        tell("USER_SETTINGS_PROTO_UPDATE", { settings: { type: 2, proto: "" }, partial: false });
        assert.deepEqual([String(fieldAt(cache.settings!, 11, 1, 1)), String(fieldAt(cache.settings!, 12, 1))], ["online", "x"]);

        tell("GUILD_DELETE", { id: GUILD, unavailable: true });
        assert.ok(cache.guilds.has(GUILD));
        tell("GUILD_DELETE", { id: GUILD });
        assert.deepEqual([cache.guilds.size, [...cache.channels.keys()], cache.member(GUILD, ME)], [0, [GROUP], undefined]);
        assert.deepEqual(t.logs, []);
    });
}

test("odd events do no harm, and an incomplete server says so", () => {
    let context!: Context;
    const t = runPlugin({ name: "Test", description: "", authors: [], needsCache: true, start: started => void (context = started) });
    t.signIn(ME, { guilds: [{ id: GUILD, data_mode: "partial", partial_updates: { roles: [{ id: ROLE }] } }] });
    assert.deepEqual([context.cache.guilds.get(GUILD)!.isComplete, context.cache.guilds.get(GUILD)!.roles.size], [false, 1]);
    for (const name of ["GUILD_MEMBERS_CHUNK", "GUILD_CREATE", "VOICE_STATE_UPDATE", "CHANNEL_RECIPIENT_ADD", "USER_SETTINGS_PROTO_UPDATE"])
        for (const d of [null, {}, { guild_id: null, members: [null, {}], voice_states: [null] }]) assert.equal(t.dispatch(name, d).outcome, "pass");
});

test("events are only read when a plugin needs them", () => {
    const t = runPlugin({ name: "Test", description: "", authors: [] });
    const { hub } = t;
    const session = hub.open({ send() { }, dispatch() { } });
    assert.ok(!session.wantsDispatch("GUILD_CREATE"));
});

test("one setting changes and everything unknown stays", () => {
    const other = [{ no: 3, type: VARINT, value: varint(300) }, { no: 200, type: FIXED32, value: Buffer.from("abcd") }];
    const audio = writeFields([{ no: 1, type: FIXED64, value: Buffer.alloc(8, 7) }]);
    const data = writeFields([other[0], { no: 11, type: 2, value: withField(audio, [3, 1], varint(1), VARINT) }, other[1]]);
    const changed = withField(data, [11, 3, 1], varint(0), VARINT);
    assert.equal(changed.length, data.length);
    assert.deepEqual(fieldAt(changed, 11, 3, 1), Buffer.from([0]));
    assert.deepEqual(fieldAt(changed, 11, 1), Buffer.alloc(8, 7));
    assert.deepEqual(readFields(changed).map(({ no }) => no), [3, 11, 200]);
    assert.deepEqual(readFields(changed).filter(({ no }) => no !== 11), other);
    assert.deepEqual(withField(changed, [11], null), writeFields(other));
    assert.deepEqual(varint(300), Buffer.from([0xac, 2]));
    assert.throws(() => readFields(Buffer.from([0x0a, 5, 1])));
    assert.deepEqual(withStringIds({ id: 5, nonce: 5n, type: 5, roles: [6n, 7], list: [{ user_id: 1 }] }), { id: "5", nonce: "5", type: 5, roles: ["6", "7"], list: [{ user_id: "1" }] });
});
