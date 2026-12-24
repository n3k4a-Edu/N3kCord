/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import dgram from "node:dgram";
import { after, afterEach, before, describe, mock, test } from "node:test";

import { withBigintIds } from "../engine/etf.ts";
import { runPlugin, runPlugins } from "../engine/testing.ts";
import type { PhoenixPlugin } from "../engine/types.ts";
import customRpc from "./customRpc.ts";
import disableCallIdle from "./disableCallIdle.ts";
import editUsers from "./editUsers.ts";
import forceOwnerCrown from "./forceOwnerCrown.ts";
import gifProviderSwitcher from "./gifProviderSwitcher.ts";
import ircColors from "./ircColors.ts";
import musicRichPresence from "./musicRichPresence.ts";
import mutualGroupDMs from "./mutualGroupDMs.ts";
import noPendingCount from "./noPendingCount.ts";
import noServerEmojis from "./noServerEmojis.ts";
import noTypingAnimation from "./noTypingAnimation.ts";
import platformIndicators from "./platformIndicators.ts";
import { colorRoleId } from "./shared/colors.ts";
import showConnections from "./showConnections.ts";
import showMeYourName from "./showMeYourName.ts";
import sortFriendRequests from "./sortFriendRequests.ts";
import typingIndicator from "./typingIndicator.ts";
import userMessagesPronouns from "./userMessagesPronouns.ts";
import userVoiceShow from "./userVoiceShow.ts";
import xsOverlay from "./xsOverlay.ts";

const id = (n: number) => String(300_000_000_000_000_000n + BigInt(n));
const ME = id(1), ANN = id(2), BEN = id(3), BOT = id(4);
/** In the first one the user is a member without rights, and in the second one the owner. */
const GUILD = id(10), OWN = id(11);
const CHANNEL = id(20), DM = id(21), GROUP = id(22), VOICE = id(23), HIDDEN = id(24), CATEGORY = id(25), THREAD = id(26);
const RED = id(30);

const ann = () => ({ id: ANN, username: "ann", global_name: "Ann" as string | null });
const ben = () => ({ id: BEN, username: "ben", global_name: null });
const everyone = (guild: string) => ({ id: guild, name: "@everyone", position: 0, color: 0, permissions: "1024" });
const ready = () => ({
    guilds: [
        {
            id: GUILD, properties: { name: "Guild", owner_id: ANN, afk_channel_id: VOICE, default_message_notifications: 0 }, emojis: [{ id: id(90), name: "a" }],
            roles: [everyone(GUILD), { id: RED, name: "Red", position: 2, color: 0xff0000, permissions: "0" }],
            channels: [
                { id: CATEGORY, type: 4, name: "Chats" }, { id: CHANNEL, type: 0, name: "general", parent_id: CATEGORY, last_message_id: id(100) }, { id: VOICE, type: 2, name: "Voice" },
                { id: HIDDEN, type: 2, name: "Secret", permission_overwrites: [{ id: GUILD, type: 0, allow: "0", deny: "1024" }] }
            ],
            threads: [{ id: THREAD, type: 11, name: "Post", parent_id: CHANNEL, applied_tags: [id(95)] }]
        },
        { id: OWN, properties: { name: "Mine", owner_id: ME, afk_channel_id: id(29) }, roles: [everyone(OWN)], channels: [] }
    ],
    private_channels: [
        { id: DM, type: 1, recipient_ids: [ANN], last_message_id: id(101) },
        { id: GROUP, type: 3, name: "", recipient_ids: [ANN, BEN], last_message_id: id(102) }, { id: id(28), type: 3, name: "[Old] group", recipient_ids: [ANN], last_message_id: null }
    ],
    users: [ann(), ben(), { id: BOT, username: "bot", bot: true }],
    merged_members: [[{ user_id: ME, nick: null, roles: [RED] }], [{ user_id: ME, nick: null, roles: [] }]]
});

/** Signs in to the servers above. With `etf` all ids are bigints, as on Phoenix's own connection. */
function start(plugin: PhoenixPlugin<any>, settings: Record<string, unknown> = {}, more: Record<string, unknown> = {}, etf = false) {
    const t = runPlugin(plugin, settings);
    const user = { id: ME, username: "me", global_name: "Me" }, first = { user, ...ready(), ...more };
    return Object.assign(t, { ready: t.signIn(ME, etf ? withBigintIds(first) : first).d });
}
const message = (parts: object = {}) => ({ id: id(200), channel_id: CHANNEL, guild_id: GUILD, author: ann(), member: { nick: null as string | null, roles: [] as string[] }, content: "x", ...parts });
const inDm = (parts: object = {}) => message({ channel_id: DM, guild_id: undefined, member: undefined, ...parts });
const member = (user: object = ann(), nick: string | null = null, roles: string[] = []) => ({ user, nick, roles });
const chunk = (...members: object[]) => ({ guild_id: GUILD, members });
const profileOf = (user: object = ann(), more: object = {}) => ({ user, user_profile: { bio: "hi", pronouns: "" }, connected_accounts: [], ...more });
const bio = (t: ReturnType<typeof runPlugin>, user: { id: string; } = ann(), more: object = {}): string => t.response("GET", `/users/${user.id}/profile`, profileOf(user, more)).body.user_profile.bio;
type Tester = ReturnType<typeof start>;
/** Takes what plugins showed the client by themselves. */
const shown = (t: Tester) => t.dispatched.splice(0).map(({ t, d }) => [t, d] as [string, any]);
const nicks = (t: Tester) => shown(t).map(([, d]) => [d.guild_id, d.user.id, d.nick]);

const allPlugins = [
    disableCallIdle, editUsers, forceOwnerCrown, gifProviderSwitcher, ircColors, musicRichPresence, mutualGroupDMs, noPendingCount, noServerEmojis, noTypingAnimation,
    platformIndicators, showConnections, showMeYourName, sortFriendRequests, typingIndicator, userMessagesPronouns, userVoiceShow, xsOverlay
];

afterEach(() => mock.restoreAll());

test("they all work together on one connection, also when Discord leaves things out", () => {
    const t = runPlugins(allPlugins);
    for (const plugin of allPlugins) {
        assert.equal(plugin.vencord, plugin.name);
        assert.equal(plugin.authors[0], "n3k4a-Edu");
        assert.ok(!plugin.requests?.global && !plugin.responses?.global);
        assert.doesNotMatch(plugin.description, /\.$/);
    }
    t.signIn(ME, withBigintIds(ready()));
    for (const event of new Set(allPlugins.flatMap(plugin => plugin.dispatches ?? []))) {
        if (event === "READY") continue;
        for (const d of event === "SESSIONS_REPLACE" ? [[]] : [{ id: "7", channel_id: "8", user_id: "9" }, { id: BigInt(GUILD), guild_id: BigInt(GUILD), channel_id: BigInt(CHANNEL), user_id: BigInt(ANN) }]) t.dispatch(event, d);
    }
    for (const body of [null, {}, [], "x"]) for (const status of [200, 404]) t.response("GET", `/users/${ANN}/profile`, body, status);
    for (const name of allPlugins.map(plugin => plugin.name)) t.set("enabled", false, name);
    assert.deepEqual(t.logs, []);
});

test("DisableCallIdle hides the AFK channel, except where the user can change it", () => {
    for (const etf of [false, true]) {
        const t = start(disableCallIdle, {}, {}, etf);
        assert.deepEqual(t.ready.guilds.map((guild: any) => String(guild.properties.afk_channel_id)), ["null", id(29)]);
        const guild = { id: GUILD, afk_channel_id: VOICE, name: "New" };
        assert.deepEqual(t.dispatch("GUILD_UPDATE", etf ? withBigintIds(guild) : guild).d.afk_channel_id, null);
        assert.equal(t.dispatch("GUILD_UPDATE", { id: OWN, afk_channel_id: VOICE }).outcome, "pass");
        assert.equal(t.dispatch("GUILD_CREATE", { id: id(12), roles: [everyone(id(12))], afk_channel_id: VOICE }).outcome, "pass", "what the user may do there is not known");
        assert.equal(t.dispatch("GUILD_CREATE", { id: id(12), roles: [everyone(id(12))], afk_channel_id: VOICE, members: [{ user_id: ME, roles: [] }] }).d.afk_channel_id, null);
    }
});

describe("EditUsers", () => {
    const setAll = `.edituser <@${ANN}> name=Best Friend color=#FF8800, pronouns="she, her" bio="has name=x in it"`;
    const COLOR = 0xff8800;

    test("the command changes someone at once, and is remembered", async () => {
        const t = start(editUsers);
        t.dispatch("GUILD_MEMBERS_CHUNK", chunk(member(ann(), "Annie", [RED])));
        const answer = await t.command(setAll);
        assert.equal(answer!.content.split("\nMessages")[0], `Only you see <@${ANN}> with:\nName: Best Friend\nColor: #ff8800\nPronouns: she, her\nAbout Me: has name=x in it`);
        assert.deepEqual(t.saved.EditUsers, { users: { [ANN]: { name: "Best Friend", color: COLOR, pronouns: "she, her", bio: "has name=x in it" } } });
        const events = shown(t);
        assert.deepEqual(events.map(([name]) => name), ["GUILD_ROLE_CREATE", "GUILD_ROLE_CREATE", "GUILD_MEMBER_UPDATE"]);
        assert.deepEqual([events[2][1].nick, events[2][1].user.global_name, events[2][1].roles], ["Best Friend", "Best Friend", [RED, colorRoleId(COLOR)]]);

        assert.equal(t.dispatch("MESSAGE_CREATE", message()).d.member.nick, "Best Friend");
        assert.equal(t.dispatch("MESSAGE_CREATE", inDm()).d.author.global_name, "Best Friend");
        assert.equal(t.dispatch("MESSAGE_CREATE", message({ author: ben() })).outcome, "pass");
        const { body } = t.response("GET", `/users/${ANN}/profile`, profileOf(ann(), { guild_member_profile: { bio: "", pronouns: "they" } }));
        assert.deepEqual([body.user.global_name, body.user_profile, body.guild_member_profile], ["Best Friend", { bio: "has name=x in it", pronouns: "she, her" }, { bio: "", pronouns: "she, her" }]);
    });

    test("changes that were saved are there from the sign-in, with the color as a role in every server", () => {
        const plugin: PhoenixPlugin<any> = { ...editUsers, start(context) {
            context.store.set("users", { [ANN]: { name: "Bestie", color: COLOR } });
            editUsers.start!(context as any);
        } };
        for (const overrideRoleColor of [false, true]) {
            const t = start(plugin, { overrideRoleColor }, {}, true);
            const roles = t.ready.guilds.map((guild: any) => guild.roles.at(-1));
            assert.deepEqual(roles.map((role: any) => [role.id, role.position, role.color]), [[BigInt(colorRoleId(COLOR)), overrideRoleColor ? 3 : 0, COLOR], [BigInt(colorRoleId(COLOR)), 0, COLOR]], "never above others where the user moderates");
            assert.equal(t.ready.users[0].global_name, "Bestie");
            const seen = t.dispatch("GUILD_MEMBERS_CHUNK", withBigintIds(chunk(member()))).d.members[0];
            assert.deepEqual([seen.nick, seen.user.global_name, seen.roles], ["Bestie", "Bestie", [BigInt(colorRoleId(COLOR))]]);
        }
    });

    test("one change or all are taken back", async () => {
        const t = start(editUsers);
        t.dispatch("GUILD_MEMBERS_CHUNK", chunk(member(ann(), "Annie")));
        await t.command(setAll);
        shown(t);
        assert.match((await t.command(`.edituser ${ANN} name= color=`))!.content, /^Only you see <@\d+> with:\nPronouns/);
        assert.deepEqual(shown(t).map(([, d]) => [d.nick, d.roles]), [["Annie", []]]);
        assert.match((await t.command(`.edituser <@${ANN}>`))!.content, /Pronouns: she, her\nAbout Me/);
        assert.match((await t.command(`.edituser <@${ANN}> reset`))!.content, /looks like everyone else/);
        assert.deepEqual(t.saved.EditUsers, { users: {} });
        assert.match((await t.command(`.edituser <@${ANN}>`))!.content, /did not change/);
        assert.equal(bio(t), "hi");
    });

    test("wrong commands and the user's own account change nothing", async () => {
        const t = start(editUsers);
        for (const text of ["", " name=x", ` <@${ANN}> Bob`, ` <@${ANN}> x name=Bob`]) assert.match((await t.command(`.edituser${text}`))!.content, /^`\.edituser </, text);
        assert.match((await t.command(`.edituser <@${ANN}> color=red`))!.content, /has to look like/);
        assert.match((await t.command(`.edituser <@${ME}> name=x`))!.content, /only changes other people/);
        assert.deepEqual(t.saved, {});
    });

    test("a server nickname can win, and nothing gets into what the user saves", async () => {
        const t = start(editUsers, { serverNicknames: "prefer" });
        await t.command(setAll);
        const nick = (name: string | null) => t.dispatch("MESSAGE_CREATE", message({ member: { nick: name, roles: [] } })).d.member.nick;
        assert.deepEqual([nick("Annie"), nick(null)], ["Annie", "Best Friend"]);
        assert.deepEqual(t.request("PATCH", `/guilds/${GUILD}/members/${ANN}`, { nick: "Best Friend", roles: [RED, colorRoleId(COLOR)] }).body, { nick: null, roles: [RED] });
        t.dispatch("GUILD_MEMBERS_CHUNK", chunk(member(ann(), "Annie")));
        shown(t);
        t.set("enabled", false);
        const events = shown(t);
        assert.deepEqual(events.findLast(([name]) => name === "GUILD_MEMBER_UPDATE")![1].roles, []);
        assert.deepEqual(events.filter(([name]) => name === "GUILD_ROLE_DELETE").map(([, d]) => [d.guild_id, d.role_id]), [[GUILD, colorRoleId(COLOR)], [OWN, colorRoleId(COLOR)]]);
    });
});

test("ForceOwnerCrown follows the owner of a server", () => {
    for (const etf of [false, true]) {
        const t = start(forceOwnerCrown, {}, {}, etf), form = (d: object) => etf ? withBigintIds(d) : d;
        assert.equal(t.dispatch("MESSAGE_CREATE", form(message())).d.member.nick, "Ann 👑");
        assert.equal(t.dispatch("MESSAGE_CREATE", form(message({ author: ben() }))).outcome, "pass");
        assert.equal(t.dispatch("MESSAGE_CREATE", form(inDm())).outcome, "pass");
        assert.equal(t.dispatch("MESSAGE_CREATE", form(message({ guild_id: OWN, author: { id: ME, username: "me" } }))).outcome, "pass");
        t.dispatch("GUILD_MEMBERS_CHUNK", form(chunk(member(), member(ben(), "Benny"))));
        t.dispatch("GUILD_UPDATE", form({ id: GUILD, owner_id: BEN }));
        assert.deepEqual(nicks(t).map(([, user, nick]) => [String(user), nick]), [[ANN, null], [BEN, "Benny 👑"]]);
    }
    const t = start(forceOwnerCrown);
    t.dispatch("GUILD_MEMBERS_CHUNK", chunk(member()));
    t.set("enabled", false);
    t.set("enabled", true);
    assert.deepEqual(nicks(t).map(([, , nick]) => nick), [null, "Ann 👑"]);
});

describe("GifProviderSwitcher", () => {
    const tenorGif = (n: number) => ({ id: `t${n}`, title: "", h1_title: `Cat ${n}`, itemurl: `https://tenor.com/${n}`, media: [{ gif: { url: "https://t/g" }, tinywebm: { url: "https://t/w", dims: [10, 20], preview: "https://t/p" }, webp: { url: "https://t/webp", dims: [1, 2], preview: "https://t/p" } }] });
    const giphyGif = (n: number) => ({ id: `g${n}`, title: "Cat", url: "https://giphy.com/1", images: { original: { url: "https://g/o" }, fixed_height: { url: "https://g/f", mp4: "https://g/m", webp: "https://g/webp", width: "30", height: "40" } } });
    /** Answers the providers by a part of the address. Returns the addresses that were asked for. */
    function provider(answers: Record<string, unknown>) {
        const asked: URL[] = [];
        mock.method(globalThis, "fetch", async (address: string) => {
            const url = new URL(address);
            asked.push(url);
            const answer = answers[Object.keys(answers).find(part => url.pathname.endsWith(part)) ?? ""];
            return answer ? Response.json(typeof answer === "function" ? answer(url) : answer) : new Response("", { status: 500 });
        });
        return asked;
    }

    test("Tenor answers in the shape of Discord", async () => {
        const asked = provider({ "/search": ({ searchParams }: URL) => searchParams.get("pos") ? { results: [tenorGif(2)] } : { next: "a", results: [tenorGif(1)] }, "/search_suggestions": { results: ["cats"] }, "/categories": { tags: [{ searchterm: "yes", image: "https://t/yes" }] }, "/trending": { results: [tenorGif(3)] }, "/registershare": {} });
        const t = runPlugin(gifProviderSwitcher);
        const ask = async (route: string, query = "") => (await t.requestLater("GET", route, null, query)).outcome;
        const cat = { id: "t1", title: "Cat 1", url: "https://tenor.com/1", gif_src: "https://t/g", src: "https://t/w", width: 10, height: 20, preview: "https://t/p" };
        assert.deepEqual(await ask("/gifs/search", "q=cat&locale=pt-BR&media_format=webm"), { status: 200, body: [cat, { ...cat, id: "t2", title: "Cat 2", url: "https://tenor.com/2" }] });
        assert.deepEqual([asked[0].host, asked[0].searchParams.get("q"), asked[0].searchParams.get("locale")], ["api.tenor.com", "cat", "pt_br"]);
        assert.equal(((await ask("/gifs/search", "q=cat&media_format=tinywebp&limit=1")) as any).body[0].src, "https://t/webp");
        assert.deepEqual(await ask("/gifs/suggest", "q=cat"), { status: 200, body: ["cats"] });
        assert.deepEqual(((await ask("/gifs/trending-gifs")) as any).body.map((gif: any) => gif.id), ["t3"]);
        const trending = ((await ask("/gifs/trending")) as any).body;
        assert.deepEqual([trending.categories, trending.gifs[0].id], [[{ name: "yes", src: "https://t/yes" }], "t3"]);
        assert.deepEqual((await t.requestLater("POST", "/gifs/select", { id: "t1", q: "cat" })).outcome, { status: 204, body: null });
        assert.match(String(asked.at(-1)), /registershare.*id=t1&q=cat/);
    });

    test("Giphy answers in the shape of Discord, and Klipy stays Discord's", async () => {
        const asked = provider({ "/gifs/search": { data: [giphyGif(1), giphyGif(1)] }, "/gifs/search/tags": { data: [{ name: "cats" }] }, "/gifs/trending": { data: [giphyGif(2)] }, "/gifs/categories": { data: [{ name: "a", gif: giphyGif(3) }, { name: "none" }] } });
        const t = runPlugin(gifProviderSwitcher, { provider: "giphy" });
        const ask = async (route: string, query = "") => (await t.requestLater("GET", route, null, query)).outcome as any;
        assert.deepEqual((await ask("/gifs/search", "q=cat&locale=zh-TW")).body, [{ id: "g1", title: "Cat", url: "https://giphy.com/1", gif_src: "https://g/o", src: "https://g/m", width: 30, height: 40, preview: "https://g/o" }]);
        assert.deepEqual(asked.map(({ searchParams }) => [searchParams.get("lang"), searchParams.get("offset")]), [["zh-TW", "0"], ["zh-TW", "50"]]);
        assert.deepEqual((await ask("/gifs/suggest", "q=cat")).body, ["cats"]);
        assert.deepEqual((await ask("/gifs/trending")).body.categories, [{ name: "a", src: "https://g/f" }]);
        const count = asked.length;
        assert.equal((await t.requestLater("POST", "/gifs/select", { id: "g1" })).outcome instanceof Object, true);
        t.set("provider", "klipy");
        assert.equal(await ask("/gifs/search", "q=cat"), "pass");
        assert.equal(asked.length, count);
    });

    test("Discord answers when the provider does not", async () => {
        provider({});
        const t = runPlugin(gifProviderSwitcher), { outcome, query } = await t.requestLater("GET", "/gifs/search", null, "q=secret");
        assert.deepEqual([outcome, String(query)], ["pass", "q=secret"]);
        assert.doesNotMatch(t.logs.join(), /secret/);
    });
});

describe("IrcColors", () => {
    const colorsOf = (roles: unknown[]) => roles.map(String).filter(role => role.startsWith("92"));

    test("everyone without a color gets one that stays the same", () => {
        const t = start(ircColors, {}, {}, true);
        const added = t.ready.guilds[0].roles.slice(2);
        assert.equal(added.length, 36);
        assert.ok(added.every((role: any) => typeof role.id === "bigint" && role.position === 0 && role.permissions === "0" && !role.hoist && !role.mentionable));
        const colorOf = (user: object, roles: string[] = []) => colorsOf(t.dispatch("GUILD_MEMBERS_CHUNK", withBigintIds(chunk(member(user, null, roles)))).d.members[0].roles);
        assert.equal(colorOf(ann()).length, 1);
        assert.deepEqual(colorOf(ann()), colorOf(ann()));
        assert.notDeepEqual(colorOf(ann()), colorOf(ben()));
        assert.deepEqual(colorOf(ann(), [RED]), [], "Red has a color already");
        assert.ok(added.some((role: any) => String(role.id) === colorOf(ann())[0]));
        assert.deepEqual(colorsOf(t.dispatch("MESSAGE_CREATE", withBigintIds(message())).d.member.roles), colorOf(ann()));
        assert.equal(t.dispatch("MESSAGE_CREATE", withBigintIds(inDm())).outcome, "pass");
        const before = colorOf(ann()), other = start(ircColors, { seed: "x" });
        assert.notDeepEqual(colorsOf(other.dispatch("GUILD_MEMBERS_CHUNK", chunk(member())).d.members[0].roles), before);
    });

    test("role colors are only replaced where the user is no moderator", () => {
        const t = start(ircColors, { applyColorOnlyToUsersWithoutColor: false, saturation: 0, lightness: 100 });
        assert.deepEqual(t.ready.guilds.map(({ roles }: any) => [roles.at(-1).color, roles.at(-1).position, roles.length]), [[0xffffff, 3, 3], [0xffffff, 0, 2]]);
        const colors = (guild_id: string) => colorsOf(t.dispatch("GUILD_MEMBERS_CHUNK", { guild_id, members: [member(ann(), null, [RED])] }).d.members[0].roles);
        assert.equal(colors(GUILD).length, 1);
        t.dispatch("GUILD_ROLE_CREATE", { guild_id: OWN, role: { id: RED, position: 1, color: 5, permissions: "0" } });
        assert.equal(colors(OWN).length, 0);
    });

    test("the roles never get to Discord, and EditUsers and names go together with them", async () => {
        const t = runPlugins([editUsers, ircColors, forceOwnerCrown]);
        t.signIn(ME, ready());
        await t.command(`.edituser <@${ANN}> color=#0000ff`);
        t.dispatched.splice(0);
        assert.deepEqual(t.dispatch("GUILD_MEMBERS_CHUNK", chunk(member())).d.members[0].roles, [colorRoleId(0xff)]);
        const [color] = t.dispatch("GUILD_MEMBERS_CHUNK", chunk(member(ben()))).d.members[0].roles;
        assert.deepEqual(t.request("PATCH", `/guilds/${GUILD}/members/${BEN}`, { roles: [RED, color] }).body, { roles: [RED] });
        t.dispatch("GUILD_UPDATE", { id: GUILD, owner_id: BEN });
        assert.deepEqual(t.dispatched.map(({ d }) => [d.nick, d.roles]), [[null, [colorRoleId(0xff)]], ["ben 👑", [color]]], "a member who is shown again keeps the color");
    });

    test("switching it off takes the roles out where the user could send them", () => {
        const t = start(ircColors);
        t.dispatch("GUILD_MEMBERS_CHUNK", { guild_id: OWN, members: [member()] });
        t.dispatch("GUILD_MEMBERS_CHUNK", chunk(member()));
        t.set("enabled", false);
        const events = shown(t);
        assert.deepEqual([...new Set(events.map(([, d]) => d.guild_id))], [OWN]);
        assert.deepEqual(events.slice(0, 2).map(([name, d]) => [name, d.user.id, d.roles]), [["GUILD_MEMBER_UPDATE", ME, []], ["GUILD_MEMBER_UPDATE", ANN, []]]);
        assert.equal(events.filter(([name]) => name === "GUILD_ROLE_DELETE").length, 36);
    });
});

describe("MusicRichPresence", () => {
    const presence = (...activities: object[]) => ({ status: "online", since: 0, activities, afk: false });
    const nowPlaying = (name: string | null, more: object = {}) => ({ recenttracks: { track: name === null ? [{ name: "Old" }] : [{ "@attr": { nowplaying: "true" }, name, artist: { "#text": "Artist" }, album: { "#text": "Album" }, url: "https://www.last.fm/t", image: [{ size: "large", "#text": "https://img/cover.png" }], ...more }] } });
    const ASSETS = "GET /oauth2/applications/1108588077900898414/assets", COVER = "POST /applications/1108588077900898414/external-assets";
    let playing: unknown;
    const asked: string[] = [];

    function play(settings: object = {}, plugins: PhoenixPlugin<any>[] = [musicRichPresence]) {
        asked.length = 0;
        mock.method(globalThis, "fetch", async (address: string) => {
            asked.push(address);
            return typeof playing === "number" ? new Response("{}", { status: playing }) : Response.json(typeof playing === "function" ? playing(address) : playing);
        });
        const t = runPlugins(plugins, { MusicRichPresence: { username: "me me", apiKey: "k", ...settings }, CustomRPC: { appName: "Custom" } });
        t.answers[ASSETS] = [{ id: "1", name: "lastfm-small" }, { id: "2", name: "lastfm-large" }, { id: "3", name: "placeholder" }, { id: "4", name: "listenbrainz-large" }, { id: "5", name: "listenbrainz-small" }];
        t.answers[COVER] = [{ external_asset_path: "external/x" }];
        t.signIn(ME);
        return t;
    }

    test("a new track is shown once, and the last one is taken away when the music stops", async () => {
        playing = nowPlaying("Song");
        const t = play({ shareUsername: true });
        assert.deepEqual(asked, [], "nothing is asked for before there is a presence");
        assert.equal(t.send(3, presence({ type: 4, state: "x" })).outcome, "pass");
        await t.pass(1);
        await t.pass();
        assert.match(asked[0], /user=me\+me/);
        assert.deepEqual(t.sent.map(({ d }) => (d as any).activities), [[{ type: 4, state: "x" }, {
            application_id: "1108588077900898414", type: 0, flags: 1, name: "some music", details: "Song", state: "Artist", status_display_type: 1,
            details_url: "https://www.last.fm/t", state_url: "https://www.last.fm/music/Artist",
            assets: { large_image: "mp:external/x", large_text: "Album", large_url: "https://www.last.fm/music/Artist/Album", small_image: "1", small_text: "Last.FM" },
            buttons: ["Last.FM Profile"], metadata: { button_urls: ["https://www.last.fm/user/me%20me"] }
        }]]);
        await t.pass(16_000);
        await t.pass(16_000);
        assert.deepEqual([asked.length, t.sent.length, t.calls.length], [3, 1, 2], "Discord hears nothing while the track is the same");
        assert.equal(t.send(3, presence()).d.activities[0].details, "Song");
        playing = nowPlaying("Next", { image: [] });
        await t.pass(16_000);
        await t.pass();
        assert.deepEqual([(t.sent[1].d as any).activities[0].assets, t.calls.length], [{ large_image: "2", large_text: "Album", large_url: "https://www.last.fm/music/Artist/Album" }, 2]);
        playing = nowPlaying(null);
        await t.pass(16_000);
        assert.deepEqual((t.sent[2].d as any).activities, []);
        t.set("enabled", false);
        await t.pass(60_000);
        assert.equal(asked.length, 5);
    });

    test("it hides behind Spotify, and with a setting behind anything else", async () => {
        playing = nowPlaying("Song");
        const spotify = { type: 2, name: "Spotify" }, game = { type: 0, name: "Game" };
        const t = play();
        t.send(3, presence(spotify));
        await t.pass(1);
        assert.deepEqual([asked, t.sent], [[], []]);
        t.send(3, presence(game));
        await t.pass(16_000);
        await t.pass();
        assert.equal((t.sent[0].d as any).activities.length, 2);
        assert.deepEqual(t.send(3, presence(spotify)).d.activities, [spotify]);
        assert.equal(t.send(3, presence(game)).d.activities.length, 2);
        t.set("hideWithActivity", true);
        assert.deepEqual(t.send(3, presence(game)).d.activities, [game]);
    });

    test("it goes together with CustomRPC", async () => {
        playing = nowPlaying("Song");
        const t = play({ useListeningStatus: true, nameFormat: "artist-first", statusDisplayType: "off", clickableLinks: false, missingArt: "placeholder", showAlbumCover: false }, [customRpc, musicRichPresence]);
        await t.pass();
        t.send(3, presence());
        await t.pass(1);
        await t.pass();
        const names = (d: any) => d.activities.map((activity: any) => activity.name);
        assert.deepEqual(names(t.sent.at(-1)!.d), ["Custom", "Artist - Song"]);
        const music = (t.sent.at(-1)!.d as any).activities[1];
        assert.deepEqual([music.type, music.status_display_type, music.details_url, music.assets.large_image], [2, 0, undefined, "3"]);
        t.set("appName", "Other", "CustomRPC");
        await t.pass(1000);
        assert.deepEqual(names(t.sent.at(-1)!.d).sort(), ["Artist - Song", "Other"]);
    });

    test("a refused key is not tried again, and is never logged", async () => {
        playing = 403;
        const t = play({ apiKey: "secret" });
        t.send(3, presence());
        await t.pass(1);
        await t.pass(16_000);
        assert.deepEqual([asked.length, t.logs.length], [1, 1]);
        assert.doesNotMatch(t.logs[0], /secret/);
        t.set("apiKey", "");
        await t.pass(20_000);
        assert.equal(asked.length, 1);
    });

    test("ListenBrainz tracks get their cover and links from the ids in them or from a search", async () => {
        const answers = (info: object | undefined) => (address: string) => {
            if (address.includes("playing-now")) return { payload: { listens: [{ playing_now: true, track_metadata: { track_name: "Song", artist_name: "Artist", release_name: "Album", additional_info: info } }] } };
            if (address.includes("coverartarchive")) return { images: [{ thumbnails: { large: "https://cover" } }] };
            return { recordings: [{ id: "rec", "artist-credit": [{ artist: { id: "art" } }], releases: [{ id: "one", title: "Other" }, { id: "two", title: "Album" }] }] };
        };
        const last = async (settings: object, info?: object) => {
            playing = answers(info);
            const t = play({ scrobblerBackend: "listenbrainz", nameFormat: "service-name", ...settings });
            t.send(3, presence());
            await t.pass(1);
            for (let i = 0; i < 5; i++) await t.pass();
            return (t.sent[0]?.d as any)?.activities[0];
        };
        const tagged = await last({}, { recording_mbid: "r", release_mbid: "l", artist_mbids: ["a"], music_service_name: "Radio" });
        assert.deepEqual([tagged.name, tagged.details_url, tagged.state_url, tagged.assets.large_url, tagged.assets.large_image], ["Radio", "https://listenbrainz.org/track/r", "https://listenbrainz.org/artist/a", "https://listenbrainz.org/release/l", "mp:external/x"]);
        assert.deepEqual(asked, ["https://api.listenbrainz.org/1/user/me%20me/playing-now", "https://coverartarchive.org/release/l"]);
        const searched = await last({ scrobblerBackend: "listenbrainz-compatible", instanceBaseURL: "https://my.site/", instanceAPIBaseUrl: "https://api.my.site" });
        assert.deepEqual([searched.name, searched.details_url, searched.assets.large_url], ["some music", "https://my.site/track/rec", "https://my.site/release/two"]);
        assert.match(asked[1], /^https:\/\/musicbrainz\.org\/ws\/2\/recording\/\?fmt=json&limit=1&query=artist/);
        assert.equal(await last({ scrobblerBackend: "listenbrainz-compatible" }), undefined);
        assert.deepEqual(asked, [], "there is no address to ask");
    });
});

test("MutualGroupDMs lists the groups, the last used first", () => {
    for (const etf of [false, true]) {
        const t = start(mutualGroupDMs, {}, { relationships: [{ id: BEN, type: 1, nickname: "Benny" }] }, etf), link = (channel: string) => `https://discord.com/channels/@me/${channel}`;
        assert.equal(bio(t), `hi\n2 Mutual Groups: [Ann, Benny](${link(GROUP)}), [Old group](${link(id(28))})`);
        assert.equal(bio(t, ben()), `hi\n1 Mutual Group: [Ann, Benny](${link(GROUP)})`);
        assert.equal(bio(t, { id: BOT, username: "bot" } as any), "hi");
        t.dispatch("CHANNEL_RECIPIENT_REMOVE", { channel_id: GROUP, user: ben() });
        assert.equal(bio(t, ben()), "hi");
    }
});

test("NoPendingCount moves friend requests only when asked to, and brings them back", () => {
    const request = { id: ANN, type: 3, nickname: null, since: null }, relationships = [request, { id: BEN, type: 1 }];
    const flags = (t: Tester) => t.ready.relationships.map((relationship: any) => relationship.is_spam_request);
    const t = start(noPendingCount, {}, { relationships });
    assert.deepEqual(flags(t), [undefined, undefined]);
    t.set("hideFriendRequestsCount", true);
    t.set("enabled", false);
    assert.deepEqual(shown(t).map(([name, d]) => [name, d.id, d.user.username, d.is_spam_request, d.should_notify]), [["RELATIONSHIP_ADD", ANN, "ann", true, false], ["RELATIONSHIP_ADD", ANN, "ann", false, false]]);

    const hiding = start(noPendingCount, { hideFriendRequestsCount: true }, { relationships }, true);
    assert.deepEqual(flags(hiding), [true, undefined]);
    assert.equal(hiding.dispatch("RELATIONSHIP_ADD", { id: BigInt(BOT), type: 3 }).d.is_spam_request, true);
    assert.equal(hiding.dispatch("RELATIONSHIP_UPDATE", { id: BigInt(ANN), nickname: "x" }).d.is_spam_request, true);
    assert.equal(hiding.dispatch("RELATIONSHIP_ADD", { id: ANN, type: 1 }).outcome, "pass");

    const offers = { user_trial_offer: { id: "1" }, user_discount_offer: null, other: 1 };
    const answer = (settings: object) => start(noPendingCount, settings as any).response("POST", "/users/@me/billing/user-offer", offers).body;
    assert.deepEqual([answer({}), answer({ hidePremiumOffersCount: false })], [{ ...offers, user_trial_offer: null }, offers]);
});

test("NoPendingCount and SortFriendRequests keep what the other one changed", () => {
    const t = runPlugins([sortFriendRequests, noPendingCount], { NoPendingCount: { hideFriendRequestsCount: true } });
    const requests = () => t.dispatched.splice(0).map(({ d }: any) => [d.user.global_name, d.is_spam_request]);
    t.signIn(ME, { ...ready(), relationships: [{ id: ANN, type: 3, since: "2025-01-01T00:00:00Z" }] });
    t.dispatch("RELATIONSHIP_ADD", { id: BEN, type: 3, since: "2025-02-01T00:00:00Z", user: ben() });
    assert.deepEqual(requests(), [["02 Ann", true]]);
    t.set("hideFriendRequestsCount", false, "NoPendingCount");
    assert.deepEqual(requests(), [["02 Ann", false], ["01 ben", false]]);
    t.set("hideFriendRequestsCount", true, "NoPendingCount");
    t.dispatched.length = 0;
    t.set("enabled", false, "SortFriendRequests");
    assert.deepEqual(requests(), [[null, true], ["Ann", true]]);
});

test("NoServerEmojis empties the lists and brings them back", () => {
    const t = start(noServerEmojis, {}, {}, true);
    assert.deepEqual(t.ready.guilds.map((guild: any) => guild.emojis), [[], undefined]);
    assert.deepEqual(t.dispatch("GUILD_CREATE", { id: id(12), emojis: [{ id: id(91) }] }).d.emojis, []);
    assert.equal(t.dispatch("GUILD_EMOJIS_UPDATE", { guild_id: id(12), emojis: [{ id: id(92) }] }).outcome, "drop");
    t.set("enabled", false);
    assert.deepEqual(shown(t), [["GUILD_EMOJIS_UPDATE", { guild_id: BigInt(GUILD), emojis: [{ id: BigInt(id(90)), name: "a" }] }], ["GUILD_EMOJIS_UPDATE", { guild_id: BigInt(id(12)), emojis: [{ id: BigInt(id(92)) }] }]]);
});

test("NoTypingAnimation comes after the plugins that need the event", () => {
    const typing = { channel_id: CHANNEL, guild_id: GUILD, user_id: ANN };
    assert.equal(start(noTypingAnimation).dispatch("TYPING_START", typing).outcome, "drop");
    const both = runPlugins([typingIndicator, noTypingAnimation]);
    both.signIn(ME, ready());
    assert.equal(both.dispatch("TYPING_START", typing).outcome, "drop");
    assert.equal(both.dispatched[0].d.name, "general ✏️");
});

test("PlatformIndicators shows the devices and follows them", () => {
    for (const etf of [false, true]) {
        const form = (d: object) => etf ? withBigintIds(d) : d;
        const t = start(platformIndicators, {}, { sessions: [{ session_id: "all", status: "online", client_info: { client: "unknown" } }, { session_id: "x", status: "online", client_info: { client: "web" } }] }, etf);
        const nick = (user: object = ann()) => t.dispatch("MESSAGE_CREATE", form(message({ author: user }))).d.member.nick;
        t.dispatch("READY_SUPPLEMENTAL", form({ guilds: [], merged_presences: { friends: [{ user_id: BEN, status: "idle", client_status: { mobile: "idle" } }], guilds: [[{ user_id: ANN, client_status: { desktop: "online", mobile: "online" } }]] } }));
        assert.deepEqual([nick(), nick(ben()), nick({ id: ME, username: "me", global_name: "Me" }), nick({ id: BOT, username: "bot" })], ["Ann 🖥️📱", "ben 📱", "Me 🌐", null]);
        assert.equal(t.dispatch("MESSAGE_CREATE", form(inDm())).outcome, "pass");
        assert.equal(bio(t), "hi\nOn: 🖥️ Desktop, 📱 Mobile");

        t.dispatch("GUILD_MEMBERS_CHUNK", form(chunk(member())));
        const update = (client_status: object) => t.dispatch("PRESENCE_UPDATE", form({ user: { id: ANN }, guild_id: OWN, status: "online", client_status }));
        update({ mobile: "dnd" });
        update({ mobile: "online" });
        update({});
        assert.deepEqual(nicks(t).map(([guild, , name]) => [String(guild), name]), [[GUILD, "Ann 📱"], [GUILD, null]], "once for each change");
        assert.equal(bio(t), "hi");
        const item = { member: { ...member(), presence: { user: { id: ANN }, status: "online", client_status: { vr: "online" } } } };
        assert.equal(t.dispatch("GUILD_MEMBER_LIST_UPDATE", form({ guild_id: GUILD, ops: [{ op: "INSERT", item }] })).d.ops[0].item.member.nick, "Ann 🥽");
        shown(t);
        t.set("names", false);
        t.set("badges", false);
        assert.deepEqual([nicks(t).map(([, , name]) => name), bio(t)], [[null], "hi"]);
    }
});

test("ShowConnections links public profiles and nothing that a name could fake", () => {
    const t = start(showConnections);
    const accounts = (...connected_accounts: object[]) => bio(t, ann(), { connected_accounts }).split("\n").at(-1);
    assert.equal(accounts({ type: "steam", id: "765", name: "Ann", verified: true }, { type: "xbox", id: "1", name: "a_b" }), "Steam: [Ann](https://steamcommunity.com/profiles/765) ✓ · Xbox: a\\_b");
    assert.equal(accounts({ type: "github", id: "1", name: "a](https://evil.com)" }), "GitHub: [a(https://evil.com)](https://github.com/a%5d%28https://evil.com%29)");
    assert.equal(accounts({ type: "mastodon", id: "1", name: "ann@example.social" }, { type: "domain", id: "1", name: "ann.dev" }), "Mastodon: [ann@example.social](https://example.social/@ann) · Domain: [ann.dev](https://ann.dev/)");
    assert.equal(accounts({ type: "domain", id: "1", name: "user@evil.com" }, { type: "bluesky", id: "1", name: "@ann.dev" }, { type: "new", id: "1", name: "x" }), "Domain: user@evil.com · Bluesky: [@ann.dev](https://bsky.app/profile/ann.dev) · new: x");
    assert.equal(accounts(), "hi");
    assert.equal(bio(t, { id: ME }, { connected_accounts: [{ type: "xbox", id: "1", name: "me" }] }), "hi");
});

test("ShowMeYourName shows both names in the chosen way", () => {
    const relationships = [{ id: BEN, type: 1, nickname: "Bestie" }];
    const nick = (settings: object, name: string | null, user: object = ann()) => start(showMeYourName, settings as any, { relationships }).dispatch("MESSAGE_CREATE", message({ author: user, member: { nick: name, roles: [] } })).d.member.nick;
    assert.deepEqual(["user-nick", "nick-user", "user", "nick"].map(mode => nick({ mode }, "Annie")), ["ann (Annie)", "Annie (ann)", "ann", "Annie"]);
    assert.deepEqual([nick({}, "ANN"), nick({}, null), nick({ displayNames: true }, "Annie"), nick({ displayNames: true }, null)], ["ANN", null, "Ann (Annie)", null]);
    assert.deepEqual(["dms", "always", "fallback"].map(friendNicknames => nick({ friendNicknames }, "Benny", ben())), ["ben (Benny)", "ben (Bestie)", "ben (Benny)"]);
    assert.equal(nick({ friendNicknames: "fallback" }, null, ben()), "ben (Bestie)");

    const t = start(showMeYourName, { mode: "nick-user" }, { relationships }, true);
    const direct = (author: object) => t.response("GET", `/channels/${DM}/messages`, [inDm({ author })]).body[0].author.global_name;
    const other = { id: id(5), username: "kitty", global_name: "Cat" };
    assert.deepEqual([direct(other), direct(ben())], ["Cat (kitty)", null]);
    t.dispatch("GUILD_MEMBERS_CHUNK", withBigintIds(chunk(member(ann(), "Annie"))));
    assert.deepEqual(t.request("PATCH", `/guilds/${GUILD}/members/${ANN}`, { nick: "Anna (ann)" }).body, { nick: "Anna" });
    t.set("mode", "user");
    assert.deepEqual(nicks(t), [[BigInt(GUILD), BigInt(ANN), "ann"]]);
});

test("SortFriendRequests numbers the requests and puts the names back", () => {
    const relationships = [{ id: ANN, type: 3, since: "2025-01-01T00:00:00Z" }, { id: BEN, type: 4, since: "2025-03-01T00:00:00Z" }, { id: BOT, type: 1, since: "2025-04-01T00:00:00Z" }];
    for (const etf of [false, true]) {
        const form = (d: object) => etf ? withBigintIds(d) : d;
        const t = start(sortFriendRequests, {}, { relationships }, etf), names = () => shown(t).map(([, d]) => [String(d.id), d.user.global_name]);
        assert.deepEqual(t.ready.users.map((user: any) => user.global_name), ["02 Ann", "01 ben", undefined]);
        const cat = { id: id(5), username: "cat", global_name: "Cat" };
        const added = t.dispatch("RELATIONSHIP_ADD", form({ id: cat.id, type: 3, since: "2025-05-01T00:00:00Z", user: cat, should_notify: true })).d;
        assert.equal(added.user.global_name, "01 Cat");
        assert.deepEqual(names().sort(), [[ANN, "03 Ann"], [BEN, "02 ben"]]);
        const seen = t.dispatch("GUILD_MEMBERS_CHUNK", form(chunk(member()))).d.members[0];
        assert.deepEqual([seen.nick, seen.user.global_name], [null, "03 Ann"], "the friend list has the same name");

        assert.equal(t.dispatch("RELATIONSHIP_ADD", form({ id: cat.id, type: 1, user: cat })).d.user.global_name, "Cat");
        assert.deepEqual(names().sort(), [[ANN, "02 Ann"], [BEN, "01 ben"]]);
        t.dispatch("RELATIONSHIP_REMOVE", form({ id: BEN, type: 4 }));
        assert.deepEqual(shown(t).map(([, d]) => [d.user.global_name, d.should_notify]), [[null, false], ["01 Ann", false]]);
        t.set("showDates", true);
        assert.match(names()[0][1], /^01 Ann \(.*202[45].*\)$/);
        t.set("enabled", false);
        assert.deepEqual(names(), [[ANN, "Ann"]]);
    }
});

describe("TypingIndicator", () => {
    const typing = (user_id = ANN, channel_id = CHANNEL) => ({ channel_id, guild_id: GUILD, user_id, timestamp: 1 });
    const names = (t: Tester) => shown(t).map(([, d]) => d.name);

    test("the channel has a mark while someone types", async () => {
        for (const etf of [false, true]) {
            const form = (d: object) => etf ? withBigintIds(d) : d;
            const t = start(typingIndicator, {}, {}, etf);
            t.dispatch("MESSAGE_CREATE", form(message({ id: id(300) })));
            assert.equal(t.dispatch("TYPING_START", form(typing())).outcome, "pass");
            t.dispatch("TYPING_START", form(typing(BEN)));
            const [[event, channel], ...others] = shown(t), same = (value: string) => etf ? BigInt(value) : value;
            assert.deepEqual([event, channel.id, channel.guild_id, channel.parent_id, channel.name, channel.last_message_id, others], ["CHANNEL_UPDATE", same(CHANNEL), same(GUILD), same(CATEGORY), "general ✏️", same(id(300)), []]);
            assert.equal(t.dispatch("CHANNEL_UPDATE", form({ id: CHANNEL, guild_id: GUILD, type: 0, name: "talk" })).d.name, "talk ✏️");
            t.dispatch("MESSAGE_CREATE", form(message()));
            await t.pass(9000);
            t.dispatch("TYPING_START", form(typing(BEN)));
            await t.pass(9000);
            assert.deepEqual(names(t), [], "Ben types on");
            await t.pass(1000);
            assert.deepEqual(names(t), ["talk"]);
            t.dispatch("TYPING_START", form(typing(ANN, THREAD)));
            assert.deepEqual(shown(t).map(([name, d]) => [name, d.name, d.applied_tags]), [["THREAD_UPDATE", "Post ✏️", [same(id(95))]]]);
            t.set("enabled", false);
            assert.deepEqual(names(t), ["Post"]);
        }
    });

    test("muted channels and people the user does not want are left out", () => {
        const relationships = [{ id: ANN, type: 2 }, { id: BEN, type: 0, user_ignored: true }];
        const muted = (end_time: string | null) => ({ entries: [{ guild_id: GUILD, channel_overrides: [{ channel_id: CHANNEL, muted: true, mute_config: { end_time } }] }] });
        const count = (settings: object, more: object, user = id(5)) => {
            const t = start(typingIndicator, settings as any, more as any, true);
            t.dispatch("TYPING_START", withBigintIds(typing(user)));
            return names(t).length;
        };
        assert.deepEqual([count({}, {}), count({}, {}, ME)], [1, 0]);
        assert.deepEqual([count({}, { relationships }, ANN), count({}, { relationships }, BEN), count({ includeBlockedUsers: true }, { relationships }, ANN), count({ includeIgnoredUsers: true }, { relationships }, BEN)], [0, 0, 1, 1]);
        assert.deepEqual([count({}, { user_guild_settings: muted(null) }), count({ includeMutedChannels: true }, { user_guild_settings: muted(null) }), count({}, { user_guild_settings: muted("2020-01-01T00:00:00Z") })], [0, 1, 1]);
        const t = start(typingIndicator);
        t.dispatch("TYPING_START", typing(ANN, DM));
        assert.deepEqual(names(t), []);
    });

    test("the opened channel can be left out, and the mark is never saved", () => {
        const t = start(typingIndicator, { includeCurrentChannel: false });
        t.dispatch("TYPING_START", typing());
        t.request("GET", `/channels/${CHANNEL}/messages`, null, "limit=50");
        t.request("GET", `/channels/${VOICE}/messages`, null, "limit=50");
        assert.deepEqual(names(t), ["general ✏️", "general", "general ✏️"]);
        const save = (name: string) => t.request("PATCH", `/channels/${CHANNEL}`, { name, topic: "x" }).body;
        assert.deepEqual([save("general ✏️"), save("new-✏️"), save("plain")], [{ name: "general", topic: "x" }, { name: "new", topic: "x" }, { name: "plain", topic: "x" }]);
        t.dispatch("CHANNEL_UPDATE", { id: CHANNEL, guild_id: GUILD, type: 0, name: "✏️-art" });
        assert.equal(save("✏️-art-2").name, "✏️-art-2");
    });
});

test("UserMessagesPronouns remembers the profiles that were opened", () => {
    for (const etf of [false, true]) {
        const form = (d: object) => etf ? withBigintIds(d) : d;
        const t = start(userMessagesPronouns, {}, {}, etf), nick = (user: object = ann(), guild_id = GUILD) => t.dispatch("MESSAGE_CREATE", form(message({ author: user, guild_id }))).d.member.nick;
        t.dispatch("GUILD_MEMBERS_CHUNK", form(chunk(member(ann(), "Annie"))));
        assert.equal(nick(), null);
        const open = (user: { id: string; }, pronouns: string, more: object = {}) => t.response("GET", `/users/${user.id}/profile`, profileOf(user, { user_profile: { pronouns }, ...more }), 200, `guild_id=${GUILD}`);
        open(ann(), " She/\nHer ", { guild_member: { guild_id: GUILD, nick: "Annie" }, guild_member_profile: { guild_id: GUILD, pronouns: "It/Its" } });
        assert.deepEqual(nicks(t).map(([, , name]) => name), ["Annie (it/its)"]);
        assert.deepEqual([nick(), nick(ann(), OWN), t.dispatch("MESSAGE_CREATE", form(inDm())).d.author.global_name], ["Ann (it/its)", "Ann (she/ her)", "Ann (she/ her)"]);
        open({ id: BOT, username: "bot", bot: true } as any, "x");
        open({ id: ME, username: "me" } as any, "He/Him");
        assert.deepEqual([nick({ id: BOT, username: "bot" }), nick({ id: ME, username: "me", global_name: "Me" })], [null, "Me (he/him)"]);
        t.set("showSelf", false);
        t.set("pronounsFormat", "CAPITALIZED");
        assert.deepEqual([nick(), nick({ id: ME, username: "me", global_name: "Me" })], ["Ann (It/Its)", null]);
        open(ann(), "");
        assert.equal(nick(), null);
    }
});

test("UserVoiceShow follows who is in a channel that the user can see", () => {
    for (const etf of [false, true]) {
        const form = (d: object) => etf ? withBigintIds(d) : d;
        const t = start(userVoiceShow, {}, {}, etf);
        t.dispatch("GUILD_MEMBERS_CHUNK", form(chunk(member(), member(ben()))));
        const join = (channel_id: string | null, more: object = {}) => t.dispatch("VOICE_STATE_UPDATE", form({ guild_id: GUILD, user_id: ANN, channel_id, session_id: "s", ...more }));
        join(VOICE);
        join(VOICE, { self_mute: true });
        assert.equal(t.dispatch("MESSAGE_CREATE", form(message())).d.member.nick, "Ann 🔊");
        assert.equal(bio(t), `hi\nIn voice: <#${VOICE}>`);
        join(HIDDEN);
        assert.equal(bio(t), "hi");
        join(null);
        assert.deepEqual(nicks(t).map(([, user, name]) => [String(user), name]), [[ANN, "Ann 🔊"], [ANN, null]], "once for each change");
        t.dispatch("PASSIVE_UPDATE_V2", form({ guild_id: GUILD, updated_voice_states: [{ user_id: BEN, channel_id: VOICE }], removed_voice_states: [] }));
        t.dispatch("PASSIVE_UPDATE_V2", form({ guild_id: GUILD, removed_voice_states: [BEN] }));
        assert.deepEqual(nicks(t).map(([, , name]) => name), ["ben 🔊", null]);
        join(VOICE);
        shown(t);
        t.set("showInUserProfileModal", false);
        t.set("showInNames", false);
        assert.deepEqual([bio(t), nicks(t).map(([, , name]) => name)], ["hi", [null]]);
    }
});

describe("XSOverlay", () => {
    /** XSOverlay's end of the connection. */
    class Socket extends EventTarget {
        static OPEN = 1;
        static isRunning = true;
        static opened: string[] = [];
        static got: any[] = [];
        readyState = 0;
        constructor(url: string) {
            super();
            Socket.opened.push(url);
            queueMicrotask(() => {
                this.readyState = Socket.isRunning ? 1 : 3;
                this.dispatchEvent(new Event(Socket.isRunning ? "open" : "error"));
            });
        }
        send(data: string) { Socket.got.push(JSON.parse(data)); }
        close() { this.readyState = 3; }
    }
    const real = Object.getOwnPropertyDescriptor(globalThis, "WebSocket")!;
    before(() => Object.defineProperty(globalThis, "WebSocket", { value: Socket, configurable: true }));
    after(() => Object.defineProperty(globalThis, "WebSocket", real));

    function run(settings: Record<string, unknown> = {}, more: Record<string, unknown> = {}, etf = false) {
        Object.assign(Socket, { isRunning: true, opened: [], got: [] });
        return start(xsOverlay, settings, more, etf);
    }
    async function notifications(t: Tester) {
        await t.pass();
        await t.pass();
        return Socket.got.splice(0).map(({ jsonData }) => JSON.parse(jsonData));
    }
    async function titles(t: Tester, ...messages: object[]) {
        for (const each of messages) t.dispatch("MESSAGE_CREATE", each);
        return (await notifications(t)).map(({ title }) => title);
    }

    test("messages become readable notifications", async () => {
        for (const etf of [false, true]) {
            const load = mock.method(globalThis, "fetch", async () => new Response("png"));
            const t = run({}, {}, etf), form = (d: object) => etf ? withBigintIds(d) : d;
            const content = `<@${BEN}> <@&${RED}> <#${CHANNEL}> <a:wave:${id(90)}> <@${id(99)}>`;
            t.dispatch("MESSAGE_CREATE", form(message({ content, author: { ...ann(), avatar: "hash" }, mentions: [ben()], referenced_message: {}, attachments: [{ filename: "a.png", content_type: "image/png" }, { filename: "b.zip" }], embeds: [{}] })));
            const [notification] = await notifications(t);
            assert.deepEqual([notification.title, notification.content], ["ann (Guild, #general) (reply)",
                "<b><color=#7289da>@ben</color></b> <b><color=#ff0000>@Red</color></b> <b><color=#8a2be2>#general</color></b> :wave: <b><color=#7289da>@unknown-user</color></b> [embed] [image: a.png] [attachment: b.zip]"]);
            assert.deepEqual([notification.icon, notification.useBase64Icon, notification.height, notification.timeout, notification.volume], ["cG5n", true, 200, 5, 0.2]);
            assert.equal(load.mock.calls.length, 1);
            t.dispatch("MESSAGE_CREATE", form(inDm({ content: "", sticker_items: [{}], author: { ...ann(), avatar: "hash" } })));
            t.dispatch("MESSAGE_CREATE", form(inDm({ channel_id: GROUP, author: ben() })));
            assert.deepEqual((await notifications(t)).map(({ title, content, icon }) => [title, content, icon]).sort(), [["ann", "sent a sticker", "cG5n"], ["ben (ann, ben)", "x", "default"]]);
            assert.equal(load.mock.calls.length, 1, "a picture is loaded once");
            assert.deepEqual(Socket.opened, ["ws://127.0.0.1:42070/?client=N3kCord"]);
            assert.deepEqual(t.logs, []);
        }
    });

    test("it is quiet when Discord would be", async () => {
        const entry = (parts: object) => ({ user_guild_settings: { entries: [{ guild_id: GUILD, ...parts }] } }), forMe = { mentions: [{ id: ME, username: "me" }] };
        const count = async (parts: object, more: Record<string, unknown> = {}, settings = {}) => (await titles(run(settings, more), message(parts))).length;
        assert.deepEqual([await count({}), await count({ author: { id: ME, username: "me" } }), await count({ author: { id: BOT, username: "bot", bot: true } }), await count({ author: { id: BOT, username: "bot", bot: true } }, {}, { botNotifications: true }), await count({ flags: 1 << 12 }), await count({ content: "" })], [1, 0, 0, 1, 0, 0]);
        assert.deepEqual([await count({}, { relationships: [{ id: ANN, type: 2 }] }), await count({}, { relationships: [{ id: ANN, type: 0, user_ignored: true }] }), await count(forMe, { sessions: [{ session_id: "all", status: "dnd" }] })], [0, 0, 0]);
        assert.deepEqual([await count(forMe, entry({ muted: true })), await count(forMe, entry({ channel_overrides: [{ channel_id: CATEGORY, muted: true }] })), await count({}, entry({ muted: true, mute_config: { end_time: "2020-01-01T00:00:00Z" } }))], [0, 0, 1]);
        const mentions = { message_notifications: 1 };
        assert.deepEqual([await count({}, entry(mentions)), await count(forMe, entry(mentions)), await count({ mention_everyone: true }, entry(mentions)), await count({ mention_everyone: true }, entry({ ...mentions, suppress_everyone: true })), await count({ mention_roles: [RED] }, entry(mentions)), await count({ mention_roles: [RED] }, entry({ ...mentions, suppress_roles: true }))], [0, 1, 1, 0, 1, 0]);
        assert.deepEqual([await count(forMe, entry({ message_notifications: 2 })), await count({}, entry({ message_notifications: 3 })), await count({}, entry({ ...mentions, channel_overrides: [{ channel_id: CHANNEL, message_notifications: 0 }] }))], [0, 1, 1]);
        assert.deepEqual([await count({ channel_id: THREAD }), await count({ channel_id: THREAD, ...forMe })], [0, 1]);
        const everywhere = [message(), inDm(), inDm({ channel_id: GROUP })];
        for (const [setting, left] of [["serverNotifications", ["ann", "ann (ann, ben)"]], ["dmNotifications", ["ann (Guild, #general)", "ann (ann, ben)"]], ["groupDmNotifications", ["ann (Guild, #general)", "ann"]]] as const)
            assert.deepEqual(await titles(run({ [setting]: false }), ...everywhere), left);

        const t = run();
        t.dispatch("SESSIONS_REPLACE", [{ session_id: `session of ${ME}`, status: "dnd" }]);
        t.dispatch("USER_GUILD_SETTINGS_UPDATE", { guild_id: null, channel_overrides: [{ channel_id: DM, muted: true }] });
        assert.deepEqual(await titles(t, message()), []);
        t.dispatch("SESSIONS_REPLACE", [{ session_id: `session of ${ME}`, status: "online" }]);
        assert.deepEqual(await titles(t, message(), inDm()), ["ann (Guild, #general)"]);
    });

    test("a call rings once", async () => {
        const t = run({}, {}, true), call = (ringing: string[]) => ({ channel_id: BigInt(DM), ringing: ringing.map(BigInt) });
        t.dispatch("CALL_CREATE", call([ME]));
        t.dispatch("CALL_UPDATE", call([ME]));
        assert.deepEqual((await notifications(t)).map(({ title, content }) => [title, content]), [["ann is calling you...", "Incoming call"]]);
        t.dispatch("CALL_UPDATE", call([]));
        t.dispatch("CALL_CREATE", call([ANN]));
        assert.deepEqual(await notifications(t), []);
        t.set("callNotifications", false);
        t.dispatch("CALL_CREATE", call([ME]));
        assert.deepEqual(await notifications(t), []);
    });

    test("nothing breaks while XSOverlay is closed, and it is found again", async () => {
        const t = run({ webSocketPort: 5 });
        Socket.isRunning = false;
        assert.deepEqual(await titles(t, message({ content: "secret" }), message()), []);
        assert.equal(t.logs.length, 1);
        assert.doesNotMatch(t.logs[0], /secret/);
        Socket.isRunning = true;
        assert.equal((await titles(t, message())).length, 1);
        assert.equal(Socket.opened.at(-1), "ws://127.0.0.1:5/?client=N3kCord");
    });

    test("an old XSOverlay gets it over UDP", async () => {
        const sent: any[] = [], socket = { on() { }, close() { }, send: (data: string, port: number, host: string, done: () => void) => { sent.push([JSON.parse(data), port, host]); done(); } };
        mock.method(dgram, "createSocket", () => socket as any);
        const t = run({ preferUDP: true, lengthBasedTimeout: false, timeout: 9 });
        assert.deepEqual(await titles(t, message()), []);
        assert.deepEqual([sent[0][0].messageType, sent[0][0].title, sent[0][0].timeout, ...sent[0].slice(1)], [1, "ann (Guild, #general)", 9, 42069, "127.0.0.1"]);
        assert.deepEqual(Socket.opened, []);
    });
});
