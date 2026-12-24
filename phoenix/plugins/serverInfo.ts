/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin } from "../engine/types.ts";
import { answerPrivately, idToTime, isCommand, perAccount, SENT_MESSAGES } from "./_shared.ts";

const REQUEST_GUILD_MEMBERS = 8;
const MAX_IDS_PER_REQUEST = 100;
const ANSWER_TIMEOUT_MS = 10_000;
/** More would push the other lists out of the notification. */
const MAX_NAMES = 5;
const INFO_COMMAND = ".serverinfo";
const PEOPLE_COMMAND = ".serverpeople";

const FRIEND = 1;
const BLOCKED = 2;

interface Person {
    id: string;
    name: string;
    isFriend: boolean;
    isBlocked: boolean;
    isIgnored: boolean;
}

/** The question to Discord which of these people are in the server. */
interface Search {
    nonce: string;
    unanswered: number;
    people: Person[];
    here: Set<string>;
}

let searches = 0;
const accounts = perAccount(() => ({ search: null as Search | null }));

async function get(context: Context, route: string) {
    try {
        const { status, body } = await context.rest("GET", route);
        return status === 200 ? body : null;
    } catch {
        return null;
    }
}

const getName = (user: any): string | undefined => user?.global_name ?? user?.username;

/** Commands name a channel, not its server. */
async function getGuildId(context: Context, channelId: string): Promise<string | null> {
    const channel = await get(context, `/channels/${channelId}`);
    if (channel?.guild_id) return channel.guild_id;
    context.notify("ServerInfo", channel ? "This is not a server." : "Discord did not say which server this is. Try again in a few seconds.");
    return null;
}

async function showInfo(context: Context, channelId: string) {
    const guildId = await getGuildId(context, channelId);
    if (!guildId) return;
    const guild = await get(context, `/guilds/${guildId}?with_counts=true`);
    if (!guild) return context.notify("ServerInfo", "Discord did not give this server's info. Try again in a few seconds.");

    const [owner, member, channels] = await Promise.all([
        guild.owner_id ? get(context, `/users/${guild.owner_id}`) : null,
        get(context, `/guilds/${guildId}/members/${context.selfId}`),
        get(context, `/guilds/${guildId}/channels`)
    ]);
    const created = new Date(idToTime(guildId)).toISOString().slice(0, 10);
    // Without @everyone
    const roles = Math.max((guild.roles?.length ?? 0) - 1, 0);
    const verification = ["None", "Low", "Medium", "High", "Highest"][guild.verification_level] ?? "?";

    // Windows shows about four lines, so the fields share them
    const lines = [
        `Owner: ${getName(owner) ?? guild.owner_id ?? "?"} | Created: ${created} | Joined: ${member?.joined_at?.slice(0, 10) ?? "?"}`,
        `Members: ${guild.approximate_member_count ?? "?"} | Channels: ${channels?.length ?? "?"} | Roles: ${roles}`,
        `Boosts: ${guild.premium_subscription_count ?? 0} (Level ${guild.premium_tier ?? 0}) | Verification: ${verification}`,
        `Vanity: ${guild.vanity_url_code ? `discord.gg/${guild.vanity_url_code}` : "-"} | Locale: ${guild.preferred_locale ?? "-"}`
    ];
    if (guild.description) lines.push(guild.description);
    context.notify(guild.name ?? "ServerInfo", lines.join("\n"));
}

function showPeople(context: Context, { people, here }: Search) {
    const present = people.filter(({ id }) => here.has(id));
    const line = (label: string, list: Person[]) => {
        const names = list.slice(0, MAX_NAMES).map(({ name }) => name).join(", ");
        const rest = list.length > MAX_NAMES ? ` and ${list.length - MAX_NAMES} more` : "";
        return `${label} (${list.length})${names && `: ${names}`}${rest}`;
    };
    context.notify("People you know in this server", [
        line("Friends", present.filter(person => person.isFriend)),
        line("Blocked", present.filter(person => person.isBlocked)),
        line("Ignored", present.filter(person => person.isIgnored))
    ].join("\n"));
}

async function findPeople(context: Context, channelId: string) {
    const account = accounts(context);
    // A new question replaces the one before it, also while this one is still being prepared
    const search: Search = account.search = { nonce: `serverinfo-${++searches}`, unanswered: 0, people: [], here: new Set() };
    const guildId = await getGuildId(context, channelId);
    if (!guildId) return;
    const relationships = await get(context, "/users/@me/relationships");
    if (!Array.isArray(relationships)) return context.notify("ServerInfo", "Discord did not give your friend list. Try again in a few seconds.");
    if (account.search !== search) return;

    search.people = relationships
        .filter(relationship => relationship?.id != null)
        .map(({ id, type, user, user_ignored }) => ({
            id: String(id),
            name: getName(user) ?? String(id),
            isFriend: type === FRIEND,
            isBlocked: type === BLOCKED,
            isIgnored: user_ignored === true
        }))
        .filter(person => person.isFriend || person.isBlocked || person.isIgnored);
    if (!search.people.length) return showPeople(context, search);

    for (let at = 0; at < search.people.length; at += MAX_IDS_PER_REQUEST) {
        search.unanswered++;
        context.send(REQUEST_GUILD_MEMBERS, {
            guild_id: [guildId],
            user_ids: search.people.slice(at, at + MAX_IDS_PER_REQUEST).map(({ id }) => id),
            presences: false,
            nonce: search.nonce
        });
    }
    context.after(ANSWER_TIMEOUT_MS, () => {
        if (account.search !== search) return;
        account.search = null;
        context.notify("ServerInfo", "Discord did not say who is in this server. Try again later.");
    });
}

// Vencord adds a window with tabs. Here there is nowhere to add one, so the info tab and the friends, blocked and
// ignored tabs are two commands that answer with a notification.
export default definePhoenixPlugin({
    name: "ServerInfo",
    description: `Send ${INFO_COMMAND} in a server to see its info, or ${PEOPLE_COMMAND} for which friends, blocked and ignored users are in it. Nobody else sees these messages`,
    authors: ["n3k4a-Edu", "Ven", "Nuckyz"],
    vencord: "ServerInfo",
    // Discord's answer to which of the asked users are in the server
    dispatches: ["GUILD_MEMBERS_CHUNK"],
    requests: SENT_MESSAGES,

    onRequest(request, context) {
        const run = isCommand(request, INFO_COMMAND) ? showInfo : isCommand(request, PEOPLE_COMMAND) ? findPeople : null;
        if (!run) return;
        const channelId = request.route.split("/")[2];
        context.after(0, () => run(context, channelId));
        return answerPrivately(request, "The answer comes as a notification.");
    },

    onDispatch({ d }, context) {
        const account = accounts(context);
        const { search } = account;
        if (!search?.unanswered || d?.nonce !== search.nonce) return;
        for (const member of Array.isArray(d.members) ? d.members : []) {
            if (member?.user?.id != null) search.here.add(String(member.user.id));
        }
        if (--search.unanswered) return;
        account.search = null;
        showPeople(context, search);
    }
});
