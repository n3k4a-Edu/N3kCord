/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, mock, test } from "node:test";

import { fieldAt, FIXED32, VARINT, varint, withField } from "../engine/proto.ts";
import { runPlugin, runPlugins } from "../engine/testing.ts";
import { type Context, definePhoenixPlugin, type PhoenixPlugin } from "../engine/types.ts";
import { guildIdOf, idIn, maskedLink, refusalOf } from "./_shared.ts";
import { addColor, addColorRoles, colorRoleId, removeColorRoles, ROLE_EVENTS, ROLE_REQUESTS, showColorRole } from "./shared/colors.ts";
import { lookups } from "./shared/lookups.ts";
import { memberSearch, PEOPLE_EVENTS, peopleIn } from "./shared/members.ts";
import { addNote, isOwn, loadMessage, recentMessages, shownMessages } from "./shared/messages.ts";
import { shownNames } from "./shared/names.ts";
import { openedChannel } from "./shared/opened.ts";
import { addBioLine, PROFILE } from "./shared/profiles.ts";
import { can, colorRoleOf, findRole, hexOf, memberOf, PERMISSIONS, permissionsOf, rolesOf } from "./shared/roles.ts";
import { AUDIO, partOf, savePart, SHOW_CURRENT_GAME, showPart, STATUS } from "./shared/settings.ts";
import { spotifyTrack, type Track } from "./shared/spotify.ts";
import { isDiscordFile, loadFile, system, toFileName } from "./shared/system.ts";

const id = (n: number) => String(300_000_000_000_000_000n + BigInt(n));
const ME = id(1), ANN = id(2), GUILD = id(10), CHANNEL = id(20), DM = id(21), ADMIN = id(30), RED = id(31), BLUE = id(32);
const role = (roleId: string, position: number, parts: object = {}) => ({ id: roleId, name: `Role ${position}`, position, color: 0, permissions: "0", ...parts });
const READY = {
    guilds: [{
        id: GUILD, properties: { name: "Guild", owner_id: ANN },
        roles: [role(GUILD, 0, { name: "@everyone", permissions: "1024" }), role(RED, 2, { name: "Red", color: 0xff0000 }), role(BLUE, 3, { name: "Blueberry", color: 0xff }), role(ADMIN, 4, { permissions: "8" })],
        channels: [{ id: CHANNEL, type: 0, permission_overwrites: [{ id: GUILD, type: 0, allow: "2048", deny: "1024" }, { id: RED, type: 0, allow: "1024", deny: "0" }] }]
    }],
    private_channels: [{ id: DM, type: 1, recipient_ids: [ANN] }],
    users: [{ id: ANN, username: "ann", global_name: "Ann" }],
    merged_members: [[{ user_id: ME, nick: null, roles: [RED] }]]
};
const ann = () => ({ id: ANN, username: "ann", global_name: "Ann" as string | null });

/** A plugin that only gives its context to the test. */
function probe(parts: Partial<PhoenixPlugin<any>> = {}, ready: object = READY) {
    let context!: Context<any>;
    const plugin = definePhoenixPlugin<any>({ name: "Probe", description: "", authors: [], needsCache: true, ...parts, start(started) { context = started; parts.start?.(started); } });
    const t = runPlugin(plugin);
    t.signIn(ME, ready as any);
    return { t, context };
}

test("small helpers", async () => {
    assert.deepEqual([`<@${ANN}>`, `<@!${ANN}>`, `<@&${ANN}>`, `<#${ANN}>`, ANN, "ann", `<@${ANN}`, undefined].map(idIn), [ANN, ANN, ANN, ANN, ANN, null, null, null]);
    assert.equal(maskedLink("a [b]", "https://x.y/?q=a b>"), "[a b](<https://x.y/?q=a%20b%3E>)");
    assert.deepEqual([refusalOf({ status: 204, body: null }), refusalOf({ status: 403, body: { message: "Missing Permissions" } }), refusalOf({ status: 429, body: { retry_after: 1.2 } })],
        [null, "Discord refused this: Missing Permissions", "Discord asks you to wait 2 seconds before you try this again."]);
    const { t, context } = probe();
    t.answers["GET /channels/7"] = { id: "7", guild_id: GUILD };
    assert.deepEqual(await Promise.all([CHANNEL, DM, "7", "8"].map(channel => guildIdOf(context, channel))), [GUILD, null, GUILD, undefined]);
});

describe("names", () => {
    const decorator = (name: string, change: Parameters<typeof shownNames>[0], options?: Parameters<typeof shownNames>[1]): PhoenixPlugin<any> =>
        ({ name, description: "", authors: [], needsCache: true, ...shownNames(change, options).hooks });
    const crown = decorator("Crown", ({ name, guildId, userId }, { cache }) => guildId && cache.guilds.get(guildId)?.owner_id === userId ? `${name} [crown]` : undefined);
    const both = decorator("Both", ({ name, user }) => name === user.username ? undefined : `${name} (${user.username})`, { replaces: true });
    const message = (parts: object = {}) => ({ id: id(50), channel_id: CHANNEL, guild_id: GUILD, author: ann(), member: { nick: null as string | null, roles: [] }, content: "x", ...parts });
    const member = (nick: string | null) => ({ user: ann(), nick, roles: [] });
    function start() {
        const t = runPlugins([crown, both]);
        t.signIn(ME, READY);
        return t;
    }

    test("all plugins together make one name, and none adds its part twice", () => {
        const t = start(), full = "Ann (ann) [crown]";
        const first = t.dispatch("MESSAGE_CREATE", message()).d;
        assert.deepEqual([first.member.nick, first.author.global_name], [full, "Ann"], "the name in other servers stays");
        assert.equal(t.dispatch("GUILD_MEMBERS_CHUNK", { guild_id: GUILD, members: [member("Annie")] }).d.members[0].nick, "Annie (ann) [crown]");
        assert.equal(t.dispatch("GUILD_MEMBER_LIST_UPDATE", { guild_id: GUILD, ops: [{ items: [{ group: {} }, { member: member(null) }] }, { item: { member: member("ann") } }] }).d.ops[0].items[1].member.nick, full);
        assert.deepEqual(t.dispatch("MESSAGE_CREATE", message({ guild_id: undefined, member: undefined, channel_id: DM })).d.author.global_name, "Ann (ann)");
        assert.equal(t.response("GET", `/channels/${DM}/messages`, [message({ guild_id: undefined, member: undefined, channel_id: DM })]).body[0].author.global_name, "Ann (ann)");
        assert.equal(t.response("GET", `/channels/${CHANNEL}/messages`, [message({ member: undefined })]).outcome, "pass", "without a member the name in the server is not known");
        assert.equal(t.dispatch("MESSAGE_CREATE", message({ webhook_id: "1" })).outcome, "pass");
        const profile = t.response("GET", `/users/${ANN}/profile`, { user: ann(), guild_member: { nick: null, guild_id: GUILD } }).body;
        assert.deepEqual([profile.guild_member.nick, profile.user.global_name], [full, "Ann (ann)"]);
    });

    test("the user's own name is left alone, except in messages when a plugin wants it", () => {
        const own = message({ author: { id: ME, username: "me", global_name: "Me" } });
        assert.equal(start().dispatch("MESSAGE_CREATE", own).outcome, "pass");
        const t = runPlugin(decorator("Self", ({ name }) => `${name}!`, { showsSelf: () => true }));
        t.signIn(ME, READY);
        assert.equal(t.dispatch("MESSAGE_CREATE", own).d.member.nick, "Me!");
        assert.equal(t.dispatch("GUILD_MEMBER_UPDATE", { guild_id: GUILD, user: { id: ME, username: "me" }, nick: null, roles: [] }).outcome, "pass");
    });

    test("what was added does not get into a nickname that is edited", () => {
        const t = start(), route = `/guilds/${GUILD}/members/${ANN}`;
        const edit = (nick: string) => t.request("PATCH", route, { nick }).body.nick;
        assert.equal(edit("free"), "free");
        t.dispatch("GUILD_MEMBERS_CHUNK", { guild_id: GUILD, members: [member(null)] });
        assert.deepEqual([edit("Ann (ann) [crown]"), edit("Anna (ann) [crown]"), edit("Other")], [null, "Anna", "Other"]);
        assert.deepEqual(t.request("PATCH", route, { roles: [] }).body, { roles: [] });
    });

    test("a name goes back when a plugin stops", () => {
        const t = start();
        t.dispatch("GUILD_MEMBERS_CHUNK", { guild_id: GUILD, members: [member("Annie")] });
        t.set("enabled", false, "Both");
        t.set("enabled", false, "Crown");
        assert.deepEqual(t.dispatched.map(({ t, d }) => [t, d.guild_id, d.user.id, d.nick]), [["GUILD_MEMBER_UPDATE", GUILD, ANN, "Annie [crown]"], ["GUILD_MEMBER_UPDATE", GUILD, ANN, "Annie"]]);
    });

    test("an error only takes out the plugin that made it", () => {
        const bad = decorator("Bad", () => { throw new Error("secret"); });
        const t = runPlugins([bad, crown]);
        t.signIn(ME, { ...READY, users: [] });
        assert.throws(() => t.dispatch("MESSAGE_CREATE", message()), /Bad: names failed: Error/);
        assert.equal(t.logs.length, 1);
    });
});

test("people are found in every event that has them", () => {
    const { t, context } = probe();
    const seen = (name: string, d: any) => [...peopleIn({ op: 0, t: name, d }, context)].map(({ place, guildId, member }) => [place, guildId, !!member]);
    const someone = { user: ann(), roles: [] };
    assert.deepEqual(seen("READY", { ...READY, relationships: [{ user: ann() }] }), [["user", null, false], ["user", null, false], ["member", GUILD, true]]);
    assert.deepEqual(seen("GUILD_CREATE", { id: GUILD, members: [{ user_id: "5", roles: [] }] }), [], "nobody knows who this is");
    assert.deepEqual(seen("TYPING_START", { guild_id: GUILD, member: someone }), [["member", GUILD, true]]);
    assert.deepEqual(seen("MESSAGE_CREATE", { guild_id: GUILD, author: ann(), member: {}, mentions: [{ ...ann(), member: {} }], referenced_message: { author: ann() } }), [["message", GUILD, true], ["mention", GUILD, true], ["reply", GUILD, false]]);
    for (const name of PEOPLE_EVENTS) for (const d of [null, {}, { guild_id: GUILD, member: null, members: [null], ops: [{ item: null }] }]) assert.deepEqual(seen(name, d), []);
    assert.deepEqual(t.logs, []);
});

test("Discord is asked for members in hundreds, and every part is waited for", async () => {
    const search = memberSearch(), { t, context } = probe({ dispatches: search.dispatches, onDispatch: search.onDispatch });
    let found: any[] | null | undefined;
    search.ask(context, [GUILD], Array.from({ length: 150 }, (_, i) => id(i)), members => { found = members; });
    assert.deepEqual(t.sent.map(({ op, d }) => [op, d.user_ids.length]), [[8, 100], [8, 50]]);
    const { nonce } = t.sent[0].d, chunk = (index: number, count: number) => t.dispatch("GUILD_MEMBERS_CHUNK", { guild_id: GUILD, members: [{ user: ann() }], chunk_index: index, chunk_count: count, nonce });
    chunk(0, 2);
    chunk(1, 2);
    assert.equal(found, undefined);
    chunk(0, 1);
    assert.equal(found!.length, 3);
    found = undefined;
    search.ask(context, [GUILD], [ANN], members => { found = members; });
    await t.pass(10_000);
    assert.equal(found, null);
});

test("roles, colours and permissions", async () => {
    const { t, context } = probe();
    const roles = (await rolesOf(context, GUILD))!;
    assert.deepEqual([colorRoleOf(roles, { roles: [RED, BLUE, ADMIN] })!.id, colorRoleOf(roles, { roles: [ADMIN] }), hexOf(0xff)], [BLUE, null, "#0000ff"]);
    assert.deepEqual([`<@&${RED}>`, RED, "@red", "blue", "none"].map(text => findRole(roles, text)?.id), [RED, RED, RED, BLUE, undefined]);
    t.answers[`GET /guilds/${id(11)}/roles`] = [role(id(11), 0)];
    assert.deepEqual([(await rolesOf(context, id(11)))!.size, await rolesOf(context, id(12))], [1, null]);
    assert.deepEqual([(await memberOf(context, GUILD, ME))!.roles, await memberOf(context, GUILD, ANN)], [[RED], null]);

    const guild = context.cache.guilds.get(GUILD)!, channel = context.cache.channels.get(CHANNEL);
    const { VIEW_CHANNEL, SEND_MESSAGES } = PERMISSIONS;
    assert.deepEqual([VIEW_CHANNEL, PERMISSIONS.MODERATE_MEMBERS, PERMISSIONS.SEND_POLLS, PERMISSIONS.BYPASS_SLOWMODE], [1024n, 1n << 40n, 1n << 49n, 1n << 52n]);
    assert.deepEqual([permissionsOf(guild, "5", []), permissionsOf(guild, "5", [], channel), permissionsOf(guild, "5", [RED], channel)], [VIEW_CHANNEL, SEND_MESSAGES, VIEW_CHANNEL | SEND_MESSAGES]);
    for (const [user, ids] of [[ANN, []], ["5", [ADMIN]]] as [string, string[]][]) assert.ok(permissionsOf(guild, user, ids, channel) & PERMISSIONS.MANAGE_GUILD);
    assert.deepEqual([can(context, "VIEW_CHANNEL", GUILD, CHANNEL), can(context, "MANAGE_GUILD", GUILD), can(context, "VIEW_CHANNEL", GUILD, "9"), can(context, "VIEW_CHANNEL", "9")], [true, false, false, false]);
});

test("a colour is a role that only the client knows", () => {
    const colors: PhoenixPlugin<any> = {
        name: "Colors", description: "", authors: [], needsCache: true, dispatches: [...ROLE_EVENTS, "MESSAGE_CREATE"], requests: ROLE_REQUESTS,
        onDispatch(frame, context) {
            addColorRoles(frame, [0xff, 0xabcdef]);
            for (const seen of peopleIn(frame, context)) addColor(seen, 0xff);
        },
        onRequest: removeColorRoles
    };
    const { t, context } = probe(colors);
    const guild = t.dispatch("GUILD_CREATE", { id: BigInt(GUILD), roles: [role(GUILD, 0), role(RED, 7)] }).d;
    assert.deepEqual(guild.roles.slice(2).map((added: any) => [added.id, added.position, added.color, added.permissions]), [[BigInt(colorRoleId(0xff)), 0, 0xff, "0"], [BigInt(colorRoleId(0xabcdef)), 0, 0xabcdef, "0"]]);
    addColorRoles({ op: 0, t: "GUILD_CREATE", d: guild }, [0xff, 1], () => true);
    assert.deepEqual([guild.roles.length, guild.roles.at(-1).position], [5, 8]);
    assert.equal(context.cache.guilds.get(GUILD)!.roles.size, 2, "the cache has what Discord sent");
    assert.deepEqual(t.dispatch("MESSAGE_CREATE", { guild_id: GUILD, author: ann(), member: { roles: [RED] } }).d.member.roles, [RED, colorRoleId(0xff)]);
    assert.deepEqual(t.request("PATCH", `/guilds/${GUILD}/members/${ANN}`, { roles: [RED, colorRoleId(0xff)], nick: "x" }).body, { roles: [RED], nick: "x" });
    assert.deepEqual(t.request("PATCH", `/guilds/${GUILD}/roles`, [{ id: colorRoleId(5), position: 1 }, { id: RED, position: 2 }]).body, [{ id: RED, position: 2 }]);
    showColorRole(context, 5);
    assert.deepEqual(t.dispatched.map(({ t, d }) => [t, d.guild_id, d.role.id]), [["GUILD_ROLE_CREATE", GUILD, colorRoleId(5)]]);
});

test("notes stay outside of code, and unknown authors count as the user", async () => {
    const note = (content: string | null) => { const message = { content }; addNote(message, "a\nb"); return message.content; };
    assert.deepEqual([note("hi"), note(null), note("```js")], ["hi\n-# a\n-# b", "-# a\n-# b", "```js\n```\n-# a\n-# b"]);
    const { t, context } = probe();
    assert.deepEqual([{ author: { id: BigInt(ME) } }, {}, { author: { id: ANN } }].map(message => isOwn(message, context)), [true, true, false]);
    t.answers[`GET /channels/${CHANNEL}/messages?limit=1&around=50`] = [{ id: "50" }];
    t.answers[`GET /channels/${CHANNEL}/messages?limit=1&around=51`] = [{ id: "50" }];
    assert.deepEqual([await loadMessage(context, CHANNEL, "50"), await loadMessage(context, CHANNEL, "51"), await loadMessage(context, CHANNEL, "52")], [{ id: "50" }, null, null]);
    const shown = probe(shownMessages(message => addNote(message, "x"))).t;
    assert.equal(shown.dispatch("MESSAGE_CREATE", { id: "1", content: "a" }).d.content, "a\n-# x");
    assert.equal(shown.response("GET", `/channels/${CHANNEL}/messages`, [{ id: "1", content: "a" }]).body[0].content, "a\n-# x");
});

test("the newest messages of opened channels are remembered", () => {
    const recent = recentMessages(3), { t, context } = probe(recent);
    const message = (n: number, content = "") => ({ id: id(n), channel_id: CHANNEL, content });
    t.dispatch("MESSAGE_CREATE", message(50));
    assert.deepEqual(recent.in(context, CHANNEL), []);
    t.response("GET", `/channels/${CHANNEL}/messages`, [message(52), message(51), message(50)]);
    t.dispatch("MESSAGE_CREATE", message(53));
    t.dispatch("MESSAGE_UPDATE", { id: id(52), channel_id: CHANNEL, content: "new" });
    t.dispatch("MESSAGE_DELETE", { id: id(51), channel_id: CHANNEL });
    assert.deepEqual(recent.in(context, CHANNEL).map(({ id, content }) => [id, content]), [[id(52), "new"], [id(53), ""]]);
    assert.deepEqual([recent.get(context, CHANNEL, id(52)).content, recent.channels(context)], ["new", [CHANNEL]]);
});

test("the opened channel is known from what the client asks for", () => {
    const changes: (string | null)[][] = [];
    const opened = openedChannel(({ channelId, guildId }) => void changes.push([channelId, guildId])), { t, context } = probe(opened.hooks);
    const list = (channels: object, guild = GUILD) => t.send(37, { subscriptions: { [guild]: { channels } } });
    assert.equal(opened.current(context), null);
    t.request("GET", `/channels/${CHANNEL}/messages`);
    list({ [CHANNEL]: [[0, 99]] });
    list({ [CHANNEL]: [[0, 99]], [id(25)]: [[0, 99]] });
    list({ [CHANNEL]: [[0, 99], [100, 199]], [id(25)]: [[0, 99]] });
    t.send(13, { channel_id: DM });
    t.send(14, { guild_id: GUILD, channels: { [CHANNEL]: [[0, 99]] } });
    t.send(37, { subscriptions: { [GUILD]: { typing: true } } });
    assert.deepEqual(changes, [[CHANNEL, GUILD], [id(25), GUILD], [DM, null], [CHANNEL, GUILD]]);
    assert.deepEqual(opened.current(context), { channelId: CHANNEL, guildId: GUILD });
});

test("lookups run one at a time, a few in a minute, and remember what is not there", async () => {
    let running = 0, most = 0;
    const loaded: string[] = [];
    const users = lookups<string>(async key => {
        most = Math.max(most, ++running);
        loaded.push(key);
        await null;
        running--;
        if (key === "broken") throw new Error("x");
        return key === "gone" ? null : `user ${key}`;
    }, { perMinute: 4 });
    const { t, context } = probe();
    assert.deepEqual(await Promise.all(["a", "a", "gone", "broken", "b", "c"].map(key => users.find(key, context))), [true, true, false, false, true, false]);
    assert.deepEqual([loaded, most], [["a", "gone", "broken", "b"], 1]);
    assert.deepEqual(["a", "gone", "broken", "c"].map(key => users.known(key, context)), ["user a", null, undefined, undefined]);
    users.add("d", "D", context);
    assert.ok(await users.find("d", context));
    await t.pass(60_001);
    assert.ok(await users.find("c", context));
});

test("a line in the profile of others", () => {
    const { t } = probe({ responses: PROFILE, onResponse: (response, context) => addBioLine(response, context, "line") });
    const bio = (user: object, guild = "") => {
        const { user_profile, guild_member_profile } = t.response("GET", `/users/${ANN}/profile`, { user, user_profile: { bio: "me" }, guild_member_profile: { bio: guild } }).body;
        return [user_profile.bio, guild_member_profile.bio];
    };
    assert.deepEqual([bio(ann()), bio(ann(), "here"), bio({ id: ME }), bio({ ...ann(), bot: true })], [["me\nline", ""], ["me\nline", "here\nline"], ["me", ""], ["me", ""]]);
});

test("account settings are read, saved and shown by part", async () => {
    const online = withField(Buffer.alloc(0), [1, 1], Buffer.from("online")), settings = withField(Buffer.alloc(0), [STATUS], online);
    const { t, context } = probe({}, { user_settings_proto: settings.toString("base64") });
    assert.deepEqual([partOf(context, STATUS), partOf(context, AUDIO)], [online, Buffer.alloc(0)]);
    const next = withField(online, [SHOW_CURRENT_GAME, 1], varint(1), VARINT);
    await savePart(context, STATUS, next);
    const { call, body }: any = t.calls[0], sent = Buffer.from(body.settings, "base64");
    assert.equal(call, "PATCH /users/@me/settings-proto/1");
    assert.deepEqual([String(fieldAt(sent, STATUS, 1, 1)), fieldAt(sent, STATUS, SHOW_CURRENT_GAME, 1)], ["online", Buffer.from([1])]);
    const loud = Buffer.alloc(4);
    loud.writeFloatLE(300);
    showPart(context, AUDIO, withField(Buffer.alloc(0), [1, 2, 2], loud, FIXED32));
    const { settings: shown, partial } = t.dispatched[0].d as any;
    assert.deepEqual([partial, fieldAt(Buffer.from(shown.proto, "base64"), AUDIO, 1, 2, 2)!.readFloatLE()], [true, 300]);
    assert.equal(partOf(probe({}, {}).context, STATUS), null);
});

test("the current track comes from the client or another session", () => {
    const changes: (string | undefined)[] = [];
    const spotify = spotifyTrack(track => void changes.push(track?.title)), { t, context } = probe(spotify.hooks);
    const activity = (details: string) => ({
        type: 2, name: "Spotify", details, state: "A; B", sync_id: "s1", party: { id: "spotify:1" }, timestamps: { start: 1, end: 2 },
        assets: { large_image: "spotify:ab67", large_text: "Album" }, metadata: { album_id: "al", artist_ids: ["x", "y"] }
    });
    t.dispatch("SESSIONS_REPLACE", [{ activities: [] }, { activities: [{ type: 0, name: "Game" }, activity("One")] }]);
    const expected: Track = { id: "s1", title: "One", artists: ["A", "B"], artistIds: ["x", "y"], album: "Album", albumId: "al", cover: "https://i.scdn.co/image/ab67", start: 1, end: 2 };
    assert.deepEqual(spotify.current(context), expected);
    t.send(3, { activities: [activity("Two")] });
    t.send(3, { activities: [activity("Two")] });
    t.dispatch("SESSIONS_REPLACE", []);
    t.send(3, { activities: [{ type: 2, name: "Spotify", details: "Fake", party: { id: "other" } }] });
    assert.deepEqual(changes, ["One", "Two", undefined]);
});

test("files come only from Discord, get a safe name and never replace one", async t => {
    assert.deepEqual(["https://media.discordapp.net/x", "http://cdn.discordapp.com/a", "https://cdn.discordapp.com.evil.com/", "https://cdn.discordapp.com@evil.com/", "https://a@cdn.discordapp.com/", null].map(isDiscordFile), [true, false, false, false, false, false]);
    assert.deepEqual(["CON.txt", "a\u202Egnp.exe", "..", "", "../a:b.png", "x. . "].map(toFileName), ["_CON.txt", "a_gnp.exe", "file", "file", ".._a_b.png", "x"]);

    const dir = mkdtempSync(join(tmpdir(), "n3kcord-download-")), address = "https://cdn.discordapp.com/attachments/1/2/a.png";
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const answer = mock.method(globalThis, "fetch", async () => new Response("hello"));
    assert.deepEqual([await system.download(address, "a.png", dir), await system.download(address, "a.png", dir)], ["a.png", "a (1).png"]);
    assert.equal(readFileSync(join(dir, "a.png"), "utf8"), "hello");
    if (process.platform === "win32") assert.match(readFileSync(`${join(dir, "a.png")}:Zone.Identifier`, "utf8"), /ZoneId=3/);
    assert.equal(String(await loadFile(address, 5)), "hello");
    await assert.rejects(loadFile(address, 4), /too big/);
    await assert.rejects(loadFile("https://example.com/a", 5), /Not a file/);
    answer.mock.mockImplementation(async () => new Response(new ReadableStream({ start: stream => stream.error(new Error("cut")) })));
    await assert.rejects(system.download(address, "b.png", dir), /cut/);
    answer.mock.restore();
    assert.deepEqual(readdirSync(dir).sort(), ["a (1).png", "a.png"]);
});
