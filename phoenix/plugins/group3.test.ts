/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";

import { BYTES, fieldAt, FIXED32, FIXED64, readFields, VARINT, varint, withField, writeFields } from "../engine/proto.ts";
import { NOW, runPlugin, runPlugins } from "../engine/testing.ts";
import type { PhoenixPlugin } from "../engine/types.ts";
import accountPanelServerProfile from "./accountPanelServerProfile.ts";
import betterRoleContext from "./betterRoleContext.ts";
import betterRoleDot from "./betterRoleDot.ts";
import betterSessions from "./betterSessions.ts";
import biggerStreamPreview from "./biggerStreamPreview.ts";
import copyUserURLs from "./copyUserURLs.ts";
import customCommands from "./customCommands.ts";
import expressionManager from "./expressionManager.ts";
import friendInvites from "./friendInvites.ts";
import gameActivityToggle from "./gameActivityToggle.ts";
import implicitRelationships from "./implicitRelationships.ts";
import jumpToTop from "./jumpToTop.ts";
import pauseInvitesForever from "./pauseInvitesForever.ts";
import permissionsViewer from "./permissionsViewer.ts";
import pinDms from "./pinDms.ts";
import readAllNotificationsButton from "./readAllNotificationsButton.ts";
import reviewDB from "./reviewDB.ts";
import { withBigintIds } from "./shared/messages.ts";
import { AUDIO, STATUS, STREAM_AUDIO, USER_AUDIO } from "./shared/settings.ts";
import { system } from "./shared/system.ts";
import startupTimings from "./startupTimings.ts";
import supportHelper from "./supportHelper.ts";
import vencordToolbox from "./vencordToolbox.ts";
import viewIcons from "./viewIcons.ts";
import volumeBooster from "./volumeBooster.ts";

const id = (n: number) => String(300_000_000_000_000_000n + BigInt(n));
/** The id of something made at that time. */
const idAt = (time: number) => String(BigInt(time - 1_420_070_400_000) << 22n);
const ME = id(1), ANN = id(2), BOB = id(3), GUILD = id(10), OTHER_GUILD = id(11), CHANNEL = id(20), DM = id(21), GROUP = id(22), THREAD = id(23), MESSAGE = id(50);
const ADMIN = id(30), RED = id(31), BLUE = id(32);
const HOUR = 3_600_000;

const role = (roleId: string, position: number, parts: object = {}) => ({ id: roleId, name: `Role ${position}`, position, color: 0, permissions: "0", ...parts });
const READY = {
    guilds: [
        {
            id: GUILD, properties: { name: "My Guild", owner_id: ANN, icon: "a_icon", banner: "banner" },
            roles: [role(GUILD, 0, { name: "@everyone", permissions: "1024" }), role(RED, 2, { name: "Red Team", color: 0xff0000, icon: "roleicon", permissions: "3072" }), role(BLUE, 3, { color: 0xff }), role(ADMIN, 4, { name: "Admin", permissions: "8" })],
            channels: [{ id: CHANNEL, type: 0, name: "chat", permission_overwrites: [{ id: ANN, type: 1, allow: "0", deny: "2048" }, { id: GUILD, type: 0, allow: "2048", deny: "1024" }, { id: RED, type: 0, allow: "1024", deny: "0" }] }],
            threads: [{ id: THREAD, type: 11, parent_id: CHANNEL, name: "thread", member: { user_id: ME } }]
        },
        { id: OTHER_GUILD, properties: { name: "Other", owner_id: ME }, roles: [role(OTHER_GUILD, 0, { permissions: "1024" })], channels: [] }
    ],
    private_channels: [{ id: DM, type: 1, recipient_ids: [ANN], last_message_id: id(60) }, { id: GROUP, type: 3, name: "Group", icon: "groupicon", recipient_ids: [ANN, BOB], last_message_id: id(61) }],
    users: [{ id: ANN, username: "ann", global_name: "Ann" }],
    merged_members: [[{ user_id: ME, nick: "Myself", roles: [RED], joined_at: new Date(NOW - HOUR).toISOString() }], [{ user_id: ME, roles: [] }]]
};

let copied: string[] = [];
beforeEach(() => {
    copied = [];
    mock.method(system, "copy", async (text: string) => void copied.push(text));
});
afterEach(() => mock.restoreAll());

/** Every test runs with ids as text, and those that call this with `isEtf` with numbers too. */
function start(plugin: PhoenixPlugin<any>, settings: Record<string, unknown> = {}, ready: object = {}, isEtf = false) {
    const t = runPlugin(plugin, settings);
    signIn(t, ready, isEtf);
    return t;
}
function signIn(t: ReturnType<typeof runPlugin>, ready: object = {}, isEtf = false) {
    const d = { user: { id: ME, username: "me", global_name: "Me" }, session_id: "s", ...READY, ...ready };
    t.dispatch("READY", isEtf ? withBigintIds(d) : d);
}
const SESSIONS = { user_sessions: [{ id_hash: "one", client_info: { os: "Windows", platform: "Discord Client" } }] };
const inBoth = (name: string, run: (isEtf: boolean) => Promise<void> | void) => {
    test(name, () => run(false));
    test(`${name}, with ids as numbers`, () => run(true));
};
const fakeFetch = (answer: (url: string) => Response | Promise<Response>) => mock.method(globalThis, "fetch", async (url: string) => answer(String(url)));
const embedOf = (answer: any) => answer.embeds[0];

test("every plugin is described, and no two have the same command", () => {
    const all: PhoenixPlugin<any>[] = [
        accountPanelServerProfile, betterRoleContext, betterRoleDot, betterSessions, biggerStreamPreview, copyUserURLs, customCommands, expressionManager, friendInvites, gameActivityToggle,
        implicitRelationships, jumpToTop, pauseInvitesForever, permissionsViewer, pinDms, readAllNotificationsButton, reviewDB, startupTimings, supportHelper, vencordToolbox, viewIcons, volumeBooster
    ];
    const names = all.flatMap(plugin => plugin.commands ?? []).map(command => command.name);
    assert.deepEqual([new Set(all.map(plugin => plugin.name)).size, new Set(names).size], [22, names.length]);
    for (const plugin of all) {
        assert.equal(plugin.vencord, plugin.name);
        assert.equal(plugin.authors[0], "n3k4a-Edu");
        for (const command of plugin.commands ?? []) assert.ok(plugin.name === "VencordToolbox" || /^[a-z][a-z\d]*$/.test(command.name) && command.description);
    }
});

describe("servers and roles", () => {
    inBoth("AccountPanelServerProfile shows the profile that others see in this server", async isEtf => {
        const t = start(accountPanelServerProfile, {}, {}, isEtf);
        const route = `GET /users/${ME}/profile?guild_id=${GUILD}&with_mutual_guilds=false`;
        t.answers[route] = {
            user: { id: ME, username: "me", global_name: "Me", avatar: "mine", banner: "a_wide" }, user_profile: { bio: "general", pronouns: "any" },
            guild_member: { nick: "Myself", avatar: "a_here", roles: [RED, BLUE], joined_at: "2025-01-01T00:00:00Z" }, guild_member_profile: { bio: "", pronouns: "they" }
        };
        const answer = await t.command(".serverprofile", { channel: CHANNEL }), embed = embedOf(answer);
        assert.deepEqual([answer!.content, embed.title, embed.description], [`<@${ME}>`, "Myself", "general"]);
        assert.equal(embed.thumbnail.url, `https://cdn.discordapp.com/guilds/${GUILD}/users/${ME}/avatars/a_here.webp?size=256&animated=true`);
        assert.equal(embed.image.url, `https://cdn.discordapp.com/banners/${ME}/a_wide.webp?size=1024&animated=true`);
        assert.deepEqual(embed.fields.map((field: any) => field.value), ["they", "<t:1735689600:D>", `<@&${RED}> <@&${BLUE}>`]);
        assert.match((await t.command(".serverprofile", { channel: DM }))!.content, /channels of a server/);
        t.answers[route] = 403;
        assert.match((await t.command(".serverprofile", { channel: CHANNEL }))!.content, /did not give your profile/);
    });

    inBoth("BetterRoleContext finds a role by mention, id and name", async isEtf => {
        const t = start(betterRoleContext, { roleIconFileFormat: "webp" }, {}, isEtf);
        for (const text of [`<@&${RED}>`, RED, "red team", "@Red Team", "red"]) {
            const embed = embedOf(await t.command(`.role ${text}`, { channel: CHANNEL }));
            assert.deepEqual([embed.color, embed.image.url], [0xff0000, `https://cdn.discordapp.com/role-icons/${RED}/roleicon.webp?size=1024`]);
            assert.equal(embed.description, `<@&${RED}>\nColour: \`#ff0000\`\nID: \`${RED}\`\nPosition: 2`);
        }
        assert.deepEqual(copied, []);
        t.set("copyColor", true);
        assert.match(embedOf(await t.command(".role red", { channel: CHANNEL })).description, /#ff0000` \(copied\)/);
        assert.match(embedOf(await t.command(".role admin", { channel: CHANNEL })).description, /Colour: none/);
        assert.deepEqual(copied, ["#ff0000"]);
        assert.match((await t.command(".role green", { channel: CHANNEL }))!.content, /no such role/);
        assert.match((await t.command(".role", { channel: CHANNEL }))!.content, /\.role <role>/);
        assert.deepEqual(t.calls, [], "Discord is not asked for what is known");
    });

    test("BetterRoleContext asks for the roles when Discord only sent changes", async () => {
        const t = start(betterRoleContext, {}, { guilds: [{ id: GUILD, data_mode: "partial", properties: { name: "x" }, channels: [{ id: CHANNEL, type: 0 }] }], merged_members: [] });
        assert.match((await t.command(".role red", { channel: CHANNEL }))!.content, /did not give the roles/);
        t.answers[`GET /guilds/${GUILD}/roles`] = READY.guilds[0].roles;
        assert.equal(embedOf(await t.command(".role red", { channel: CHANNEL })).color, 0xff0000);
    });

    inBoth("BetterRoleDot copies the colour of the highest coloured role", async isEtf => {
        const t = start(betterRoleDot, {}, {}, isEtf);
        t.answers[`GET /guilds/${GUILD}/members/${ANN}`] = { user: { id: ANN }, roles: [RED, ADMIN, BLUE] };
        assert.deepEqual(embedOf(await t.command(`.rolecolor <@${ANN}>`, { channel: CHANNEL })), { type: "rich", color: 0xff, description: `Copied \`#0000ff\`, which <@${ANN}> has from <@&${BLUE}>` });
        await t.command(`.rolecolor ${ME}`, { channel: CHANNEL });
        assert.deepEqual(copied, ["#0000ff", "#ff0000"]);
        t.answers[`GET /guilds/${GUILD}/members/${ANN}`] = { user: { id: ANN }, roles: [ADMIN] };
        assert.match((await t.command(`.rolecolor <@${ANN}>`, { channel: CHANNEL }))!.content, /no role with a colour/);
        assert.match((await t.command(`.rolecolor <@${BOB}>`, { channel: CHANNEL }))!.content, /not in this server/);
        assert.match((await t.command(".rolecolor ann", { channel: CHANNEL }))!.content, /\.rolecolor <@user>/);
        assert.equal(copied.length, 2);
    });

    inBoth("PermissionsViewer shows roles, people and channels", async isEtf => {
        const t = start(permissionsViewer, {}, {}, isEtf);
        const show = async (text = "") => embedOf(await t.command(`.permissions ${text}`, { channel: CHANNEL }));
        assert.equal((await show()).description, [`**<@&${ADMIN}>**: Administrator`, `**<@&${BLUE}>**: nothing`, `**<@&${RED}>**: View Channel, Send Messages`, "**@everyone**: View Channel"].join("\n"));
        assert.deepEqual(await show(`<@&${RED}>`), { type: "rich", title: "Permissions of Red Team", description: "View Channel\nSend Messages" });
        assert.deepEqual(await show(`<@${ME}>`), { type: "rich", title: "Permissions of Myself", description: `**Granted by <@&${RED}>**: View Channel, Send Messages` });
        t.set("permissionsSortOrder", "lowest");
        assert.equal((await show(`<@${ME}>`)).description, `**Granted by @everyone**: View Channel\n**Granted by <@&${RED}>**: Send Messages`);
        t.answers[`GET /guilds/${GUILD}/members/${ANN}`] = { user: { id: ANN }, nick: null, roles: [ADMIN] };
        const owner = await show(ANN);
        assert.equal(owner.title, "Permissions of Ann");
        assert.match(owner.description, /^\*\*Server Owner\*\*: everything\n.+: View Channel\n.+: Administrator$/);

        const channel = `**<@&${RED}>**\nAllowed: View Channel\n**@everyone**\nAllowed: Send Messages\nDenied: View Channel\n**<@${ANN}>**\nDenied: Send Messages`;
        for (const shown of [`<#${CHANNEL}>`, CHANNEL, `<#${THREAD}>`]) assert.deepEqual(await show(shown), { type: "rich", title: "Permissions in #chat", description: channel });
        assert.match((await t.command(`.permissions <@${BOB}>`, { channel: CHANNEL }))!.content, /not in this server/);
        for (const wrong of ["ann", "0", `<@${ANN}> x`, `<@${ANN}> 1 2`]) assert.match((await t.command(`.permissions ${wrong}`, { channel: CHANNEL }))!.content, /\.permissions \[@user/);
    });

    test("PermissionsViewer cuts long lists into pages", async () => {
        const every = String((1n << 47n) - 1n), roles = Array.from({ length: 12 }, (_, i) => role(id(100 + i), i + 1, { permissions: every }));
        const t = start(permissionsViewer, {}, { guilds: [{ ...READY.guilds[0], roles: [...READY.guilds[0].roles, ...roles] }] });
        const first = embedOf(await t.command(".permissions", { channel: CHANNEL })), pages = Number(/of (\d+)/.exec(first.footer.text)![1]);
        let text = "";
        for (let page = 1; page <= pages; page++) {
            const { description } = embedOf(await t.command(`.permissions ${page}`, { channel: CHANNEL }));
            assert.ok(description.length <= 4096);
            text += `${description}\n`;
        }
        assert.ok(pages > 1 && roles.every(({ id }) => text.includes(id)));
        assert.match(first.footer.text, /Send \.permissions 2 for more/);
        assert.match((await t.command(`.permissions ${pages + 1}`, { channel: CHANNEL }))!.content, /only \d+ pages/);
    });

    inBoth("PauseInvitesForever asks first, and keeps every other feature of the server", async isEtf => {
        const t = start(pauseInvitesForever, {}, {}, isEtf), route = `/guilds/${GUILD}`;
        const send = async (text: string) => (await t.command(text, { channel: CHANNEL }))!.content;
        assert.match(await send(".pauseinvites"), /Send `\.pauseinvites confirm`/);
        assert.match(await send(".pauseinvites now"), /\.pauseinvites \[confirm\]/);
        assert.equal(t.calls.length, 0);

        assert.match(await send(".pauseinvites confirm"), /nothing was changed/);
        t.answers[`GET ${route}`] = { features: ["COMMUNITY", "NEWS"] };
        t.answers[`PATCH ${route}`] = {};
        assert.match(await send(".pauseinvites confirm"), /Invites are paused/);
        assert.deepEqual(t.calls.at(-1), { call: `PATCH ${route}`, body: { features: ["COMMUNITY", "NEWS", "INVITES_DISABLED"] } });
        assert.match(await send(".resumeinvites confirm"), /not paused/);

        t.answers[`GET ${route}`] = { features: ["COMMUNITY", "INVITES_DISABLED", "NEWS"] };
        assert.match(await send(".resumeinvites confirm"), /work again/);
        assert.deepEqual(t.calls.at(-1)!.body, { features: ["COMMUNITY", "NEWS"] });
        const count = t.calls.length;
        assert.match(await send(".pauseinvites confirm"), /already paused/);
        assert.equal(t.calls.length, count + 1);
        t.answers[`PATCH ${route}`] = 403;
        assert.match(await send(".resumeinvites confirm"), /Discord refused this/);
        assert.match((await t.command(".pauseinvites", { channel: DM }))!.content, /channels of a server/);
    });
});

describe("people", () => {
    test("BetterSessions lists devices, names them and marks new ones", async () => {
        const session = (hash: string, os = "Windows") => ({ id_hash: hash, approx_last_used_time: "2025-12-24T09:00:00.000Z", client_info: { os, platform: "Discord Client", location: "Cairo, Egypt" } });
        const t = runPlugin(betterSessions);
        t.answers["GET /auth/sessions"] = { user_sessions: [session("one")] };
        signIn(t);
        await t.pass();
        assert.deepEqual(t.notifications, [], "everything would be new the first time");

        t.answers["GET /auth/sessions"] = { user_sessions: [session("two", "Linux"), session("one")] };
        t.dispatch("AUTH_SESSION_CHANGE", { auth_session_id_hash: "x" });
        t.dispatch("AUTH_SESSION_CHANGE", { auth_session_id_hash: "x" });
        await t.pass();
        assert.deepEqual(t.notifications, [{ title: "New session", body: "Linux \xb7 Discord Client\nCairo, Egypt" }]);
        assert.match((await t.command(".sessionname 1 Laptop"))!.content, /Send `\.sessions` first/);

        const time = "Cairo, Egypt \xb7 <t:1766566800:F>";
        assert.equal((await t.command(".sessions"))!.content, `1. **Linux \xb7 Discord Client** \`NEW\`\n   ${time}\n2. **Windows \xb7 Discord Client**\n   ${time}`);
        assert.match((await t.command('.sessionname 2 "My PC" at home'))!.content, /is now called \*\*My PC at home\*\*/);
        assert.equal((await t.command(".sessions"))!.content, `1. **Linux \xb7 Discord Client**\n   ${time}\n2. **My PC at home** (Windows \xb7 Discord Client)\n   ${time}`);
        assert.match((await t.command(".sessionname x"))!.content, /\.sessionname <number>/);
        assert.match((await t.command(".sessionname 3 x"))!.content, /use a number/);

        // Signed out there, so nothing about it is kept
        t.answers["GET /auth/sessions"] = { user_sessions: [session("one")] };
        await t.command(".sessions");
        assert.deepEqual(t.saved.BetterSessions, { [`last check of ${ME}`]: NOW, [`sessions of ${ME}`]: { one: { name: "My PC at home", isNew: false } } });
        await t.command(".sessionname 1");
        assert.match((await t.command(".sessions"))!.content, /^1\. \*\*Windows/);
        t.answers["GET /auth/sessions"] = { user_sessions: [null, { id_hash: "odd" }] };
        assert.match((await t.command(".sessions"))!.content, /did not give your devices/);
        assert.ok((t.saved.BetterSessions[`sessions of ${ME}`] as any).one);
        t.answers["GET /auth/sessions"] = 401;
        assert.match((await t.command(".sessions"))!.content, /did not give your devices/);
        assert.deepEqual(t.logs, []);
    });

    test("BetterSessions looks at nothing by itself when that is off, and never on a timer", async () => {
        const t = start(betterSessions, { notifyNew: false });
        t.dispatch("AUTH_SESSION_CHANGE", {});
        await t.pass(HOUR);
        assert.deepEqual(t.calls, []);
        t.set("notifyNew", true);
        t.dispatch("AUTH_SESSION_CHANGE", {});
        await t.pass(HOUR);
        assert.equal(t.calls.length, 1);
    });

    test("BetterSessions does not look again at each sign-in, but does when a login changes", async () => {
        const t = runPlugin(betterSessions);
        t.answers["GET /auth/sessions"] = SESSIONS;
        signIn(t);
        function again() {
            signIn(t);
            // Plugins ask with the session of the client's own requests
            t.request("GET", "/users/@me");
        }
        await t.pass();
        assert.equal(t.calls.length, 1);
        again();
        await t.pass(HOUR - 1);
        again();
        await t.pass(1);
        assert.equal(t.calls.length, 1);
        t.dispatch("AUTH_SESSION_CHANGE", {});
        await t.pass(HOUR);
        assert.equal(t.calls.length, 2);
        again();
        await t.pass();
        assert.equal(t.calls.length, 3);
    });

    test("BetterSessions looks again at the next sign-in when Discord gave no answer", async () => {
        const t = runPlugin(betterSessions);
        async function again() {
            signIn(t);
            t.request("GET", "/users/@me");
            await t.pass();
            return t.calls.length;
        }
        t.answers["GET /auth/sessions"] = 500;
        assert.deepEqual([await again(), await again()], [1, 2]);
        t.answers["GET /auth/sessions"] = SESSIONS;
        assert.deepEqual([await again(), await again()], [3, 3]);
    });

    inBoth("BiggerStreamPreview shows the preview of a stream in a server or a call", async isEtf => {
        const t = start(biggerStreamPreview, {}, {}, isEtf);
        const voice = (parts: object) => {
            const state = { user_id: ANN, channel_id: CHANNEL, guild_id: GUILD, self_stream: true, ...parts };
            t.dispatch("VOICE_STATE_UPDATE", isEtf ? withBigintIds(state) : state);
        };
        const ask = () => t.command(`.streampreview <@${ANN}>`);
        assert.match((await ask())!.content, /cannot see a stream/);
        voice({ self_stream: false });
        assert.match((await ask())!.content, /cannot see a stream/);
        assert.deepEqual(t.calls, []);
        voice({});
        assert.match((await ask())!.content, /no preview/);
        t.answers[`GET /streams/guild:${GUILD}:${CHANNEL}:${ANN}/preview`] = { url: "https://media.discordapp.net/a" };
        assert.equal(embedOf(await ask()).image.url, "https://media.discordapp.net/a");
        voice({ guild_id: GUILD, channel_id: null });
        voice({ guild_id: null, channel_id: DM });
        t.answers[`GET /streams/call:${DM}:${ANN}/preview`] = { url: "https://media.discordapp.net/b" };
        assert.equal(embedOf(await ask()).image.url, "https://media.discordapp.net/b");
        assert.equal(t.calls.length, 3);
    });

    test("CopyUserURLs copies the link of a user or of the author of a message", async () => {
        const t = start(copyUserURLs), history = `GET /channels/5/messages?limit=1&around=${MESSAGE}`;
        for (const text of [`<@${ANN}>`, `<@!${ANN}>`, ANN]) assert.equal((await t.command(`.userurl ${text}`))!.content, `Copied \`<https://discord.com/users/${ANN}>\``);
        assert.deepEqual(t.calls, []);
        t.answers[history] = [{ id: MESSAGE, author: { id: BOB } }];
        await t.command(".userurl", { replyTo: MESSAGE });
        assert.deepEqual(copied, [...Array(3).fill(`<https://discord.com/users/${ANN}>`), `<https://discord.com/users/${BOB}>`]);
        t.answers[history] = [{ id: MESSAGE, author: { id: BOB }, webhook_id: "1" }];
        assert.match((await t.command(".userurl", { replyTo: MESSAGE }))!.content, /no profile/);
        for (const text of ["", " ann", ` <@&${RED}>`, ` <#${CHANNEL}>`]) assert.match((await t.command(`.userurl${text}`))!.content, /\.userurl \[@user\]/);
        assert.equal(copied.length, 4);
    });

    test("FriendInvites makes one call for each command", async () => {
        const t = start(friendInvites), invite = { code: "abc", expires_at: "2025-12-31T10:00:00Z", uses: 1, max_uses: 5 };
        assert.equal((await t.command(".friendinvites"))!.content, "Discord refused this: error 404");
        Object.assign(t.answers, { "GET /users/@me/invites": [invite, invite], "POST /users/@me/invites": invite, "DELETE /users/@me/invites": [invite] });
        assert.equal((await t.command(".createfriendinvite"))!.content, "discord.gg/abc \xb7 Expires: <t:1767175200:R> \xb7 Max uses: `5`");
        const line = "_discord.gg/abc_ \xb7 Expires: <t:1767175200:R> \xb7 Times used: `1/5`";
        assert.equal((await t.command(".friendinvites"))!.content, `${line}\n${line}`);
        t.answers["GET /users/@me/invites"] = [];
        assert.equal((await t.command(".friendinvites"))!.content, "You have no active friend invites!");
        assert.equal((await t.command(".revokefriendinvites"))!.content, "All friend invites have been revoked.");
        assert.deepEqual(t.calls.map(({ call }) => call.split(" ")[0]), ["GET", "POST", "GET", "GET", "DELETE"]);
        assert.deepEqual(t.calls[1].body, {});
    });

    inBoth("ImplicitRelationships lists people without a relationship by affinity or name", async isEtf => {
        const t = start(implicitRelationships, {}, { relationships: [{ id: BOB, type: 1, user: { id: BOB, username: "bob" } }, { id: ANN, type: 0, user_ignored: true }] }, isEtf);
        assert.match((await t.command(".implicit"))!.content, /did not give your affinities/);
        const affinity = (user: string, rank: number) => ({ other_user_id: user, communication_rank: rank });
        t.answers["GET /users/@me/affinities/v2"] = { user_affinities: [affinity(id(5), 3), affinity(ANN, 2), affinity(BOB, 1), affinity(id(6), 4), affinity(ME, 0)] };
        const ask = async () => {
            const answer = t.command(".implicit");
            await t.pass();
            const { d }: any = t.sent.at(-1);
            assert.deepEqual([d.guild_id, d.user_ids], [[GUILD, OTHER_GUILD], [id(5), id(6)]]);
            for (const guild_id of [GUILD, OTHER_GUILD]) {
                const chunk = { guild_id, nonce: d.nonce, chunk_index: 0, chunk_count: 1, members: guild_id === GUILD ? [{ user: { id: id(5), username: "aaron" }, roles: [] }] : [] };
                t.dispatch("GUILD_MEMBERS_CHUNK", isEtf ? withBigintIds(chunk) : chunk);
            }
            return (await answer)!;
        };
        const answer = await ask();
        assert.equal(answer.content, `**Implicit - 2**\n1. <@${ANN}>\n2. <@${id(5)}>\n-# 1 not shown, as Discord does not say who they are.`);
        assert.deepEqual(answer.mentions.map((user: any) => user.username), ["ann", "aaron"]);
    });

    test("ImplicitRelationships sorts by name, has pages and asks for nobody it knows", async () => {
        const people = Array.from({ length: 30 }, (_, i) => ({ id: id(100 + i), username: `user${String(99 - i)}` }));
        const t = start(implicitRelationships, { sortByAffinity: false }, { users: people });
        t.answers["GET /users/@me/affinities/v2"] = { user_affinities: people.map((user, i) => ({ other_user_id: user.id, communication_rank: i })) };
        const first = (await t.command(".implicit"))!.content;
        assert.match(first, new RegExp(`^\\*\\*Implicit - 30\\*\\*\n1\\. <@${id(129)}>[^]+\n25\\..+\n-# Send \`\\.implicit 2\``));
        assert.equal((await t.command(".implicit 2"))!.content.split("\n").length, 6);
        assert.deepEqual(t.sent, []);
        assert.match((await t.command(".implicit x"))!.content, /\.implicit \[page\]/);
    });

    test("ReviewDB shows reviews without links, mentions or formatting", async () => {
        const t = start(reviewDB, {}, { relationships: [{ id: BOB, type: 2 }] }), asked: string[] = [];
        const review = (sender: string, comment: string, parts: object = {}) => ({ comment, sender: { discordID: sender, username: "a_b" }, timestamp: 1_700_000_000, type: 0, score: 2, ...parts });
        let answer: object = { reviews: [review(ANN, `hi <@${ME}> https://evil.example **x**`), review(BOB, "blocked"), review(ANN, "Be nice", { type: 3, timestamp: 0 })], reviewCount: 7, hasNextPage: true };
        fakeFetch(url => {
            asked.push(url);
            return Response.json(answer);
        });
        const embed = embedOf(await t.command(`.reviews <@${ANN}>`));
        assert.equal(embed.title, "Reviews (7)");
        assert.deepEqual(embed.fields.map(({ name, value }: any) => [name, value]), [["a\\_b", "Be nice"], ["a\\_b", `-# <t:1700000000:D> \xb7 Score: 2\nhi \\<\\@${ME}\\> https\\:\\/\\/evil\\.example \\*\\*x\\*\\*`]]);
        assert.match(embed.footer.text, /2 for more/);

        t.set("showWarning", false);
        t.set("hideTimestamps", true);
        t.set("hideBlockedUsers", false);
        const server = embedOf(await t.command(".reviews server 3", { channel: CHANNEL }));
        assert.deepEqual([server.fields.length, server.description], [3, "My Guild"]);
        assert.doesNotMatch(server.fields[1].value, /<t:/);
        assert.deepEqual(asked, [`https://manti.vendicated.dev/api/reviewdb/users/${ANN}/reviews?limit=5&offset=0`, `https://manti.vendicated.dev/api/reviewdb/users/${GUILD}/reviews?limit=5&offset=10&flags=2`]);

        answer = { reviews: [review(ANN, "_".repeat(1000))], reviewCount: 1, hasNextPage: false };
        const long = embedOf(await t.command(`.reviews ${ANN}`)).fields[0].value;
        assert.ok(long.length <= 1024 && long.endsWith("\\_..."));
        answer = { reviews: [], reviewCount: 0, hasNextPage: false };
        assert.match(embedOf(await t.command(`.reviews ${ANN}`)).description, /nobody reviewed this user/);
        answer = { reviews: [], reviewCount: 0, hasOptedOut: true };
        assert.match((await t.command(`.reviews ${ANN}`))!.content, /opted out/);
        assert.match((await t.command(".reviews server", { channel: DM }))!.content, /not a server/);
        assert.match((await t.command(".reviews"))!.content, /\.reviews <@user/);
        assert.deepEqual(t.calls, [], "Discord's session is never used");

        fakeFetch(() => new Response("", { status: 429 }));
        assert.match((await t.command(`.reviews ${ANN}`))!.content, /too fast/);
        fakeFetch(() => { throw new Error("offline"); });
        assert.match((await t.command(`.reviews ${ANN}`))!.content, /could not be reached/);
    });

    inBoth("ViewIcons shows pictures in the chosen format and size", async isEtf => {
        const t = start(viewIcons, { format: "png", imgSize: "512" }, {}, isEtf), cdn = "https://cdn.discordapp.com";
        const urls = async (text: string, channel = CHANNEL) => (await t.command(text, { channel }))!.embeds.map((embed: any) => embed.image.url);
        t.answers[`GET /users/${ANN}`] = { id: ANN, username: "ann", avatar: "still", banner: "a_moves", avatar_decoration_data: { asset: "a_deco" } };
        t.answers[`GET /guilds/${GUILD}/members/${ANN}`] = { user: { id: ANN }, avatar: "a_here", roles: [] };
        const avatar = await t.command(`.avatar <@${ANN}>`, { channel: CHANNEL });
        assert.deepEqual(avatar!.embeds.map((embed: any) => embed.image.url), [`${cdn}/avatars/${ANN}/still.png?size=512`, `${cdn}/guilds/${GUILD}/users/${ANN}/avatars/a_here.webp?size=512&animated=true`]);
        assert.equal(embedOf(avatar).url, `${cdn}/avatars/${ANN}/still.png?size=4096`);
        assert.equal((await urls(`.avatar <@${ANN}>`, DM)).length, 1);
        assert.deepEqual(await urls(`.banner <@${ANN}>`), [`${cdn}/banners/${ANN}/a_moves.webp?size=512&animated=true`]);
        assert.deepEqual(await urls(`.decoration <@${ANN}>`), [`${cdn}/avatar-decoration-presets/a_deco.png?size=512&passthrough=true`]);

        // Discord does not answer about the user here, so what is known is enough
        assert.deepEqual(await urls(".avatar", DM), [`${cdn}/embed/avatars/${(BigInt(ME) >> 22n) % 6n}.png?size=512`]);
        assert.match((await t.command(".banner", { channel: DM }))!.content, /has no banner/);
        assert.match((await t.command(".decoration"))!.content, /no avatar decoration/);
        assert.match((await t.command(`.avatar <@${BOB}>`))!.content, /did not give this user/);
        assert.match((await t.command(".avatar bob"))!.content, /\.avatar \[@user\]/);

        assert.deepEqual(await urls(".servericon"), [`${cdn}/icons/${GUILD}/a_icon.webp?size=512&animated=true`]);
        assert.deepEqual(await urls(".serverbanner"), [`${cdn}/banners/${GUILD}/banner.png?size=512`]);
        assert.deepEqual(await urls(".groupicon", GROUP), [`${cdn}/channel-icons/${GROUP}/groupicon.png?size=512`]);
        for (const channel of [DM, CHANNEL]) assert.match((await t.command(".groupicon", { channel }))!.content, /works in a group/);
        assert.match((await t.command(".servericon", { channel: DM }))!.content, /channels of a server/);
    });
});

describe("messages", () => {
    const send = async (t: ReturnType<typeof runPlugin>, content: string) => {
        const { outcome, body } = await t.requestLater("POST", "/channels/5/messages", { content, nonce: "77", message_reference: { message_id: MESSAGE } });
        return typeof outcome === "object" ? { private: outcome.body.content as string } : body.content as string;
    };

    test("CustomCommands sends the finished text and keeps the reply", async () => {
        const t = start(customCommands, { commands: "greet = Hello {{user}}! I am {{ mood = great }}.\\nBye;;rules=Read {{user}} = {{USER}}\nfixed = same" });
        assert.equal(await send(t, ".greet Ann"), "Hello Ann! I am great.\nBye");
        assert.equal(await send(t, "/greet Ann very good"), "Hello Ann! I am very good.\nBye");
        assert.equal(await send(t, '.greet mood="so so" "Ann B"'), "Hello Ann B! I am so so.\nBye");
        assert.equal(await send(t, ".GREET User=https://a.b/?x=1"), "Hello https://a.b/?x=1! I am great.\nBye");
        assert.equal(await send(t, ".rules x=$&"), "Read x=$& = x=$&");
        assert.equal(await send(t, ".fixed"), "same");
        assert.deepEqual(await send(t, ".greet Ann --private"), { private: "Hello Ann! I am great.\nBye" });
        assert.deepEqual(await send(t, ".greet"), { private: "Nothing was sent. Use it as `.greet <user> [mood]`" });
        assert.deepEqual(await send(t, ".greet --private"), { private: "Nothing was sent. Use it as `.greet <user> [mood]`" });
        assert.deepEqual(await send(t, ".greet --help"), { private: "Use it as `.greet <user> [mood]`" });
        assert.deepEqual(await send(t, ".fixed text"), { private: "Nothing was sent. Use it as `.fixed`" });
        for (const other of ["hello", ".unknown", "greet Ann", ". greet"]) assert.equal(await send(t, other), other);
        const { body } = await t.requestLater("POST", "/channels/5/messages", { content: ".fixed", nonce: "77", message_reference: { message_id: MESSAGE } });
        assert.deepEqual(body, { content: "same", nonce: "77", message_reference: { message_id: MESSAGE } });
    });

    test("CustomCommands lists the commands, and says which ones cannot work", async () => {
        const t = runPlugins([customCommands, jumpToTop], { CustomCommands: { commands: `greet = Hello {{user}}\ntop = x\nbad-name = x\ngreet = again\nlong = ${"y".repeat(100)}\nnot a command` } });
        assert.deepEqual((await t.command(".commands"))!.content.split("\n"), [
            "`.greet <user>`: Hello {{user}}",
            "`top` does not work: JumpToTop already has a command with this name",
            "`bad-name` does not work: a name can only have the letters a to z and digits, and starts with a letter",
            "`greet` does not work: the name is there twice, and the first one is used",
            `\`.long\`: ${"y".repeat(72)}...`
        ]);
        t.set("enabled", false, "JumpToTop");
        assert.match((await t.command(".commands"))!.content, /`\.top`: x/);
        t.set("commands", "");
        assert.match((await t.command(".commands"))!.content, /no commands yet/);
    });

    test("ExpressionManager clones the first emoji of a message", async () => {
        const t = start(expressionManager), history = `GET /channels/5/messages?limit=1&around=${MESSAGE}`, loaded: string[] = [];
        const say = (message: object) => { t.answers[history] = [{ id: MESSAGE, content: "", ...message }]; };
        let file = "picture";
        fakeFetch(url => {
            loaded.push(url);
            return new Response(file);
        });
        const clone = async (text: string) => (await t.command(`.clone ${text}`, { replyTo: MESSAGE }))!.content;
        say({ content: `:x: <a:dance:${id(70)}> <:other:${id(71)}>` });
        t.answers[`POST /guilds/${GUILD}/emojis`] = {};
        assert.equal(await clone("my guild"), "Cloned `:dance:` to **My Guild**.");
        assert.deepEqual(t.calls.at(-1), { call: `POST /guilds/${GUILD}/emojis`, body: { name: "dance", image: `data:image/gif;base64,${Buffer.from("picture").toString("base64")}` } });
        assert.equal(await clone("My Guild jump"), "Cloned `:jump:` to **My Guild**.");
        say({ message_snapshots: [{ message: { content: `<:other:${id(71)}>` } }] });
        assert.equal(await clone('"My Guild"'), "Cloned `:other:` to **My Guild**.");
        say({ reactions: [{ emoji: { id: null, name: "x" } }, { emoji: { id: id(72), name: "react" } }] });
        assert.equal(await clone(GUILD), "Cloned `:react:` to **My Guild**.");
        assert.deepEqual(loaded, [`${id(70)}.gif`, `${id(70)}.gif`, `${id(71)}.png`, `${id(72)}.png`].map(name => `https://cdn.discordapp.com/emojis/${name}?size=128`));

        assert.equal(await clone("other"), "Discord refused this: error 404");
        assert.match(await clone("guild"), /in no server with this name/);
        assert.match(await clone("My Guild a-b"), /2 to 32 letters/);
        assert.match(await clone("My Guild two names"), /2 to 32 letters/);
        file = "x".repeat(256 * 1024 + 1);
        assert.match(await clone("my guild"), /more than 256 KB/);
        say({ content: "nothing" });
        assert.match(await clone("my guild"), /no emoji of a server/);
        delete t.answers[history];
        assert.match(await clone("my guild"), /message could not be loaded/);
        assert.match((await t.command(".clone my guild"))!.content, /^Reply to a message/);
    });

    test("ExpressionManager renames, and deletes only what was confirmed in time", async () => {
        const t = start(expressionManager), emoji = `<:smile:${id(70)}>`, route = `/guilds/${GUILD}/emojis/${id(70)}`;
        const say = async (text: string, channel = CHANNEL) => (await t.command(text, { channel }))!.content;
        Object.assign(t.answers, { [`PATCH ${route}`]: {}, [`DELETE ${route}`]: 204 });
        assert.equal(await say(`.emojirename ${emoji} grin`), "`:smile:` is now called `:grin:`.");
        assert.deepEqual(t.calls, [{ call: `PATCH ${route}`, body: { name: "grin" } }]);
        assert.match(await say(`.emojirename ${emoji} g`), /2 to 32/);
        assert.match(await say(".emojirename smile grin"), /\.emojirename <emoji>/);
        assert.match(await say(`.emojirename ${emoji} grin`, DM), /server that the emoji is from/);

        assert.match(await say(".emojidelete confirm"), /nothing to confirm/);
        assert.match(await say(`.emojidelete ${emoji}`), /cannot be undone/);
        await t.pass(60_001);
        assert.match(await say(".emojidelete confirm"), /nothing to confirm/);
        assert.equal(t.calls.length, 1);
        await say(`.emojidelete ${emoji}`);
        assert.equal(await say(".emojidelete confirm", DM), "Deleted `:smile:`.");
        assert.equal(t.calls.at(-1)!.call, `DELETE ${route}`);
        assert.match(await say(".emojidelete confirm"), /nothing to confirm/);
    });

    test("ExpressionManager copies the link to a sticker", async () => {
        const t = start(expressionManager);
        const link = async (format_type?: number) => {
            t.answers[`GET /channels/5/messages?limit=1&around=${MESSAGE}`] = [{ id: MESSAGE, sticker_items: format_type ? [{ id: id(80), name: "s", format_type }] : [] }];
            return (await t.command(".stickerlink", { replyTo: MESSAGE }))!.content;
        };
        await link(4);
        await link(2);
        assert.deepEqual(copied, ["gif", "png"].map(type => `https://media.discordapp.net/stickers/${id(80)}.${type}?size=512&lossless=true&animated=true`));
        assert.match(await link(3), /no link to it/);
        assert.match(await link(), /no sticker/);
    });

    inBoth("JumpToTop links to the first message", async isEtf => {
        const t = start(jumpToTop, {}, {}, isEtf);
        const ask = async (channel: string) => (await t.command(".top", { channel }))!.content;
        assert.match(await ask(CHANNEL), /did not give the messages/);
        for (const channel of [CHANNEL, DM]) t.answers[`GET /channels/${channel}/messages?after=0&limit=1`] = [{ id: MESSAGE }];
        assert.equal(await ask(CHANNEL), `First message: https://discord.com/channels/${GUILD}/${CHANNEL}/${MESSAGE}`);
        assert.equal(await ask(DM), `First message: https://discord.com/channels/@me/${DM}/${MESSAGE}`);
        t.answers[`GET /channels/${DM}/messages?after=0&limit=1`] = [];
        assert.match(await ask(DM), /no messages/);
    });

    inBoth("PinDMs keeps a list for each account", async isEtf => {
        const t = start(pinDms, {}, {}, isEtf);
        const say = async (text: string, channel = CHANNEL) => (await t.command(text, { channel }))!.content;
        const dm = `https://discord.com/channels/@me/${DM} <@${ANN}>`, group = `https://discord.com/channels/@me/${GROUP} **Group**`;
        assert.match(await say(".pins"), /Nothing is pinned/);
        assert.match(await say(".pin"), /direct message or a group/);
        assert.match(await say(".pin", DM), /^Pinned/);
        assert.match(await say(".pin", DM), /pinned already/);
        await say(".pin", GROUP);
        assert.equal(await say(".pins"), `1. ${group}\n2. ${dm}`);
        const message = { id: id(62), channel_id: DM, author: { id: ANN } };
        t.dispatch("MESSAGE_CREATE", isEtf ? withBigintIds(message) : message);
        assert.equal(await say(".pins"), `1. ${dm}\n2. ${group}`);

        t.set("pinOrder", "custom");
        await say(".pin 1", GROUP);
        assert.equal(await say(".pins"), `1. ${group}\n2. ${dm}`);
        await say(".pin 1", DM);
        assert.equal(await say(".pins"), `1. ${dm}\n2. ${group}`);
        assert.deepEqual(t.saved.PinDMs, { [`pins of ${ME}`]: [DM, GROUP] });

        assert.equal(await say(".unpin 1"), "Unpinned.");
        assert.equal(await say(".pins"), `1. ${group}`);
        assert.match(await say(".unpin 2"), /no pin with this number/);
        assert.match(await say(".unpin", DM), /not pinned/);
        assert.match(await say(".unpin"), /with a number/);
        assert.match(await say(".unpin x"), /\.unpin \[number\]/);
        await say(".unpin", GROUP);
        assert.match(await say(".pins"), /Nothing is pinned/);
    });

    describe("ReadAllNotificationsButton", () => {
        const OLD = idAt(NOW - 2 * HOUR), NEW = idAt(NOW - HOUR / 2), NEWER = idAt(NOW - HOUR / 4), LATER = idAt(NOW);
        const channel = (n: number, last: string | null, parts: object = {}) => ({ id: id(200 + n), type: 0, last_message_id: last, ...parts });
        const guild = (channels: object[], threads: object[] = []) => ({ guilds: [{ ...READY.guilds[0], channels, threads }], merged_members: [READY.merged_members[0]] });
        const read = (n: number, last: string, parts: object = {}) => ({ id: id(200 + n), last_message_id: last, mention_count: 0, ...parts });

        inBoth("marks what is unread in servers, and nothing else", async isEtf => {
            const t = start(readAllNotificationsButton, {}, {
                ...guild([
                    channel(0, NEW), channel(1, NEW), channel(2, NEW), channel(3, OLD), channel(4, null), channel(5, NEW, { permission_overwrites: [{ id: GUILD, type: 0, allow: "0", deny: "1024" }, { id: RED, type: 0, allow: "0", deny: "1024" }] }),
                    channel(6, OLD), channel(7, OLD), channel(8, OLD), channel(9, NEW)
                ], [channel(20, NEW, { type: 11, parent_id: id(200), member: { user_id: ME } }), channel(21, NEW, { type: 11, parent_id: id(200) })]),
                read_state: { version: 7, partial: false, entries: [read(0, OLD), read(1, NEW), read(6, OLD), read(7, OLD), read(8, OLD), read(9, OLD), read(1, OLD, { read_state_type: 1 })] }
            }, isEtf);
            const dispatch = (name: string, d: object) => t.dispatch(name, isEtf ? withBigintIds(d) : d);
            dispatch("MESSAGE_CREATE", { id: NEWER, channel_id: id(206), guild_id: GUILD, author: { id: ANN } });
            dispatch("MESSAGE_CREATE", { id: NEWER, channel_id: id(207), guild_id: GUILD, author: { id: ME } });
            dispatch("MESSAGE_CREATE", { id: NEWER, channel_id: DM, author: { id: ANN } });
            dispatch("PASSIVE_UPDATE_V2", { guild_id: GUILD, updated_channels: [{ id: id(208), last_message_id: NEWER }] });
            t.request("POST", `/channels/${id(209)}/messages/${NEW}/ack`, { token: null });
            t.answers["POST /read-states/ack-bulk"] = 204;

            const expected = [[0, NEW], [2, NEW], [6, NEWER], [8, NEWER], [20, NEW]].map(([n, message]) => ({ channel_id: id(200 + Number(n)), message_id: message, read_state_type: 0 }));
            assert.equal((await t.command(".readall"))!.content, "Marked 5 channels as read.");
            assert.deepEqual(t.calls, [{ call: "POST /read-states/ack-bulk", body: { read_states: expected } }]);
            assert.deepEqual(t.dispatched.map(({ t, d }) => [t, d]), expected.map(({ channel_id, message_id }) => ["MESSAGE_ACK", isEtf ? { channel_id: BigInt(channel_id), message_id: BigInt(message_id as string), version: 7 } : { channel_id, message_id, version: 7 }]));
            assert.match((await t.command(".readall"))!.content, /nothing unread/);

            // Marked as unread again, on this or another device
            dispatch("MESSAGE_ACK", { channel_id: id(200), message_id: OLD, version: 9, manual: true });
            assert.equal((await t.command(".readall"))!.content, "Marked 1 channel as read.");
            assert.equal((t.dispatched.at(-1)!.d as any).version, 9);
        });

        test("goes on slowly with many channels, and stops when Discord refuses", async () => {
            const t = start(readAllNotificationsButton, {}, { ...guild(Array.from({ length: 250 }, (_, i) => channel(i, NEW))), read_state: [] });
            t.answers["POST /read-states/ack-bulk"] = 204;
            const sizes = () => t.calls.map(({ body }: any) => body.read_states.length);
            const answer = t.command(".readall");
            await t.pass();
            assert.deepEqual(sizes(), [100]);
            await t.pass(1000);
            assert.deepEqual(sizes(), [100, 100]);
            t.answers["POST /read-states/ack-bulk"] = 429;
            await t.pass(1000);
            assert.match((await answer)!.content, /wait before[^]+200 channels of 250/);
            assert.equal(t.dispatched.length, 200);
        });

        test("says what it does not know", async () => {
            const t = start(readAllNotificationsButton, {}, { ...guild([channel(0, NEW), channel(1, NEW)]), read_state: { partial: true, entries: [read(0, OLD)] } });
            t.answers["POST /read-states/ack-bulk"] = 204;
            t.dispatch("CHANNEL_UNREAD_UPDATE", { guild_id: GUILD, channel_unread_updates: [{ id: id(200), last_message_id: LATER }] });
            assert.match((await t.command(".readall"))!.content, /^Marked 1 channel as read\.\n-# Discord did not say whether you read 1 channel,/);
            assert.equal((t.calls[0].body as any).read_states[0].message_id, LATER);

            const late = runPlugin(readAllNotificationsButton);
            late.set("enabled", false);
            signIn(late);
            late.set("enabled", true);
            assert.match((await late.command(".readall"))!.content, /Restart Discord first/);
            assert.deepEqual(late.calls, []);
        });
    });
});

describe("account settings", () => {
    const text = (value: string) => writeFields([{ no: 1, type: BYTES, value: Buffer.from(value) }]);
    const settingsWith = (no: number, part: Buffer) => ({ user_settings_proto: writeFields([{ no: 1, type: BYTES, value: text("versions") }, { no, type: BYTES, value: part }]).toString("base64") });

    test("GameActivityToggle only changes the one switch", async () => {
        const other = { no: 2, type: BYTES, value: Buffer.from("custom status") }, status = writeFields([{ no: 1, type: BYTES, value: text("dnd") }, other]);
        const t = start(gameActivityToggle, {}, settingsWith(STATUS, status)), route = "PATCH /users/@me/settings-proto/1";
        const sent = () => Buffer.from((t.calls.at(-1)!.body as any).settings, "base64");
        assert.equal((await t.command(".gameactivity"))!.content, "Discord refused this: error 404");
        t.answers[route] = {};
        assert.equal((await t.command(".gameactivity"))!.content, "Game activity is now **off**.");
        const off = sent();
        assert.deepEqual(readFields(off).map(({ no }) => no), [STATUS]);
        assert.deepEqual([String(fieldAt(off, STATUS, 1, 1)), String(fieldAt(off, STATUS, 2)), fieldAt(off, STATUS, 3)], ["dnd", "custom status", Buffer.alloc(0)]);

        t.dispatch("USER_SETTINGS_PROTO_UPDATE", { settings: { type: 1, proto: off.toString("base64") }, partial: true });
        assert.equal((await t.command(".gameactivity"))!.content, "Game activity is now **on**.");
        assert.deepEqual(fieldAt(sent(), STATUS, 3, 1), Buffer.from([1]));
        t.dispatch("USER_SETTINGS_PROTO_UPDATE", { settings: { type: 1, proto: sent().toString("base64") }, partial: true });
        assert.equal((await t.command(".gameactivity"))!.content, "Game activity is now **off**.");
        // A zero that is written out
        const zero = withField(status, [3, 1], varint(0), VARINT);
        assert.equal((await start(gameActivityToggle, {}, settingsWith(STATUS, zero)).command(".gameactivity"))!.content, "Discord refused this: error 404");
    });

    test("GameActivityToggle writes nothing when the settings look different", async () => {
        for (const ready of [{}, { user_settings_proto: "" }, settingsWith(STATUS, text("what")), settingsWith(STATUS, writeFields([{ no: 1, type: BYTES, value: text("busy") }]))]) {
            const t = start(gameActivityToggle, {}, ready);
            assert.match((await t.command(".gameactivity"))!.content, /nothing was changed/);
            assert.deepEqual(t.calls, []);
        }
    });

    test("GameActivityToggle switches the one Spotify account", async () => {
        const t = start(gameActivityToggle), list = "GET /users/@me/connections", spotify = { type: "spotify", id: "me/1", show_activity: true, revoked: false };
        const ask = async () => (await t.command(".spotifyactivity"))!.content;
        assert.match(await ask(), /did not give/);
        t.answers[list] = [{ ...spotify, revoked: true }, { type: "steam", id: "1" }];
        assert.match(await ask(), /no Spotify/);
        t.answers[list] = [spotify, spotify];
        assert.match(await ask(), /more than one/);
        t.answers[list] = [spotify, { ...spotify, revoked: true }];
        t.answers["PATCH /users/@me/connections/spotify/me%2F1"] = {};
        assert.equal(await ask(), "Spotify activity is now **off**.");
        assert.deepEqual(t.calls.at(-1)!.body, { show_activity: false });
    });

    describe("VolumeBooster", () => {
        const float = (value: number) => {
            const data = Buffer.alloc(4);
            data.writeFloatLE(value);
            return data;
        };
        const entry = (user: string, volume: number, kind = USER_AUDIO) => {
            const key = Buffer.alloc(8);
            key.writeBigUInt64LE(BigInt(user));
            return { no: kind, type: BYTES, value: writeFields([{ no: 1, type: FIXED64, value: key }, { no: 2, type: BYTES, value: writeFields([{ no: 1, type: VARINT, value: varint(1) }, { no: 2, type: FIXED32, value: float(volume) }]) }]) };
        };
        /** Every volume in the settings, by kind and user. */
        const volumesIn = (proto: string) => Object.fromEntries(readFields(fieldAt(Buffer.from(proto, "base64"), AUDIO)!)
            .map(({ no, value }) => [`${no === USER_AUDIO ? "user" : "stream"} ${fieldAt(value, 1)!.readBigUInt64LE()}`, fieldAt(value, 2, 2)!.readFloatLE()]));
        const shown = (t: ReturnType<typeof runPlugin>) => volumesIn((t.dispatched.at(-1)!.d as any).settings.proto);
        const ready = () => settingsWith(AUDIO, writeFields([entry(ANN, 80), entry(ANN, 50, STREAM_AUDIO)]));

        inBoth("shows the client a volume that the account never gets", async isEtf => {
            const t = start(volumeBooster, {}, ready(), isEtf);
            assert.match((await t.command(`.uservolume <@${ANN}> 300`))!.content, /is at 300% now/);
            assert.deepEqual(shown(t), { [`user ${ANN}`]: 300, [`stream ${ANN}`]: 50 });
            const { proto } = (t.dispatched[0].d as any).settings;
            assert.deepEqual(fieldAt(Buffer.from(proto, "base64"), AUDIO, USER_AUDIO, 2, 1), Buffer.from([1]), "muted stays");
            await t.command(`.uservolume stream <@${BOB}> 400%`);
            assert.deepEqual(shown(t), { [`user ${ANN}`]: 300, [`stream ${ANN}`]: 50, [`stream ${BOB}`]: 400 });
            assert.deepEqual(t.calls, []);

            const { body } = t.request("PATCH", "/users/@me/settings-proto/1", { settings: proto, required_data_version: 3 }) as { body: any; };
            assert.deepEqual([volumesIn(body.settings), body.required_data_version], [{ [`user ${ANN}`]: 200, [`stream ${ANN}`]: 50 }, 3]);

            // Discord tells the client what was saved, which must not make it quieter
            const saved = { settings: { type: 1, proto: body.settings }, partial: true };
            assert.equal(volumesIn((t.dispatch("USER_SETTINGS_PROTO_UPDATE", saved).d as any).settings.proto)[`user ${ANN}`], 300);
            const status = { settings: { type: 1, proto: settingsWith(STATUS, text("x")).user_settings_proto }, partial: true };
            assert.deepEqual(t.dispatch("USER_SETTINGS_PROTO_UPDATE", status).outcome, "pass");
        });

        test("keeps the volume after a restart, and takes it back", async () => {
            const t = runPlugin(volumeBooster);
            t.saved.VolumeBooster = { [`boosts of ${ME}`]: { user: { [BOB]: 350 }, stream: {} } };
            const { d } = t.dispatch("READY", { user: { id: ME, username: "me" }, session_id: "s", ...ready() }) as { d: any; };
            assert.deepEqual(volumesIn(d.user_settings_proto), { [`user ${ANN}`]: 80, [`stream ${ANN}`]: 50, [`user ${BOB}`]: 350 });
            assert.equal(String(fieldAt(Buffer.from(d.user_settings_proto, "base64"), 1, 1)), "versions");
            await t.command(`.uservolume <@${ANN}> 250`);
            t.set("multiplier", 1.5);
            assert.deepEqual(shown(t), { [`user ${ANN}`]: 250, [`stream ${ANN}`]: 50, [`user ${BOB}`]: 300 });
            assert.match((await t.command(`.uservolume <@${ANN}> off`))!.content, /volume of your account settings/);
            assert.equal(shown(t)[`user ${ANN}`], 80);
            assert.match((await t.command(`.uservolume <@${ANN}> off`))!.content, /not louder/);
            await t.command(`.uservolume <@${ANN}> 250`);
            t.set("enabled", false);
            assert.deepEqual(shown(t), { [`user ${ANN}`]: 80, [`stream ${ANN}`]: 50, [`user ${BOB}`]: 100 });
        });

        test("a slider that the user moves ends it", async () => {
            const t = start(volumeBooster, {}, ready());
            await t.command(`.uservolume <@${ANN}> 300`);
            t.request("PATCH", "/users/@me/settings-proto/1", { settings: settingsWith(AUDIO, writeFields([entry(ANN, 60)])).user_settings_proto });
            assert.deepEqual(t.saved.VolumeBooster, { [`boosts of ${ME}`]: { user: {}, stream: {} } });
        });

        test("refuses what makes no sense", async () => {
            const t = start(volumeBooster, {}, ready());
            for (const wrong of ["", "ann 300", `<@${ANN}>`, `<@${ANN}> loud`, `<@${ANN}> 300 1`, "stream 300"]) assert.match((await t.command(`.uservolume ${wrong}`))!.content, /\.uservolume \[stream\]/);
            for (const wrong of ["200", "401", "-5"]) assert.match((await t.command(`.uservolume <@${ANN}> ${wrong}`))!.content, /more than 200 and at most 400/);
            assert.match((await start(volumeBooster).command(`.uservolume <@${ANN}> 300`))!.content, /not known/);
            assert.deepEqual([t.dispatched, t.saved], [[], {}]);
        });
    });
});

describe("N3kCord itself", () => {
    test("StartupTimings shows when things happened, and Discord's trace", async () => {
        const t = runPlugin(startupTimings);
        await t.pass(500);
        t.request("GET", "/gateway");
        await t.pass(1000);
        const trace = JSON.stringify(["gateway-prd", { micros: 45_600, calls: ["id_created", { micros: 700, calls: [] }] }]);
        signIn(t, { _trace: [trace, "plain ``` text"] });
        await t.pass(250);
        t.dispatch("READY_SUPPLEMENTAL", {});
        t.request("GET", "/channels/5/messages");
        t.request("GET", "/channels/6/messages");
        const { content } = (await t.command(".startup"))!;
        assert.equal(content, [
            "**Startup Timings**", "```", "Start     Interval  Event",
            "0.000s    0.000s    First contact with Discord", "0.500s    0.500s    Asked for the gateway", "1.500s    1.000s    Signed in (READY)",
            "1.750s    0.250s    Everything loaded (READY_SUPPLEMENTAL)", "1.750s    0.000s    First channel opened", "```",
            "**Server Trace**", "```", "gateway-prd: 45.6 ms", "  id_created: 0.7 ms", "plain ''' text", "```"
        ].join("\n"));

        t.set("enabled", false);
        t.set("enabled", true);
        assert.match((await t.command(".startup"))!.content, /Restart Discord first/);
    });

    test("SupportHelper copies versions and plugins, and nothing about the account", async () => {
        const t = runPlugins([supportHelper, jumpToTop, pinDms]);
        t.set("enabled", false, "PinDMs");
        signIn(t);
        await t.command(".debug", { channel: CHANNEL });
        assert.match(copied[0], /^>>> \*\*N3kCord\*\*: 1\.15\.23-n3k\.1\n\*\*Vencord\*\*: 1\.15\.23\n\*\*Client\*\*: Discord Phoenix 2\.0\.102170\n\*\*Platform\*\*: .+\n\*\*Enabled Plugins \(2\):\*\*\n```\nSupportHelper, JumpToTop\n```$/);
        for (const secret of [ME, GUILD, "My Guild", process.env.USERNAME || "no name"]) assert.ok(!copied[0].includes(secret));
        assert.match((await t.command(".debug plugins"))!.content, /^\*\*Enabled Plugins[^]+in your clipboard now\.$/);
        assert.match((await t.command(".debug all"))!.content, /\.debug \[plugins \| window\]/);
        assert.equal(copied.length, 2);
        assert.deepEqual(t.calls, []);
    });

    test("VencordToolbox lists plugins with their commands and switches them", async () => {
        const silent: PhoenixPlugin<any> = { name: "Silent", description: "Does nothing", authors: [] };
        const t = runPlugins([vencordToolbox, jumpToTop, silent]);
        const say = async (text: string) => (await t.command(text))!.content;
        assert.match(await say(".toolbox"), /^\*\*VencordToolbox\*\*\n- `\.toolbox \[on\|off\] \[plugin\]` .+\n\*\*JumpToTop\*\*\n- `\.top` Links to the first message in this channel\n\*\*Others:\*\* Silent$/);
        assert.equal(await say(".toolbox silent"), "**Silent** is on\nDoes nothing");
        assert.equal(await say(".toolbox off jumptotop"), "**JumpToTop** is off now.");
        assert.equal(await t.command(".top"), null, "Discord gets it again");
        assert.doesNotMatch(await say(".toolbox"), /JumpToTop/);
        assert.match(await say(".toolbox off JumpToTop"), /already off/);
        assert.match(await say(".toolbox on JumpToTop"), /^\*\*JumpToTop\*\* is on now\.\nSend \.top/);
        assert.ok(await t.command(".top"));
        assert.match(await say(".toolbox on Nothing"), /no plugin with this name/);
        for (const wrong of ["maybe JumpToTop", "on Jump To"]) assert.match(await say(`.toolbox ${wrong}`), /`\.toolbox \[on\|off\]/);
        assert.match(await say(".toolbox off VencordToolbox"), /Only N3kCord's Phoenix page/);
        assert.equal(await t.command(".toolbox"), null);
    });
});
