/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin } from "../engine/types.ts";
import { get, idToTime, perAccount } from "./_shared.ts";
import { memberSearch } from "./shared/members.ts";

/** More would push the other lists out of the notification. */
const MAX_NAMES = 5;
const ANSWER = "The answer comes as a notification.";

const FRIEND = 1;
const BLOCKED = 2;

interface Person {
    id: string;
    name: string;
    isFriend: boolean;
    isBlocked: boolean;
    isIgnored: boolean;
}

const search = memberSearch();
/** Gives up the question before a new one. */
const accounts = perAccount(() => ({ cancel: () => { } }));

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

function showPeople(context: Context, present: Person[]) {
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
    let isCancelled = false;
    account.cancel();
    account.cancel = () => { isCancelled = true; };
    const guildId = await getGuildId(context, channelId);
    if (!guildId) return;
    const relationships = await get(context, "/users/@me/relationships");
    if (!Array.isArray(relationships)) return context.notify("ServerInfo", "Discord did not give your friend list. Try again in a few seconds.");
    if (isCancelled) return;

    const people: Person[] = relationships
        .filter(relationship => relationship?.id != null)
        .map(({ id, type, user, user_ignored }) => ({
            id: String(id),
            name: getName(user) ?? String(id),
            isFriend: type === FRIEND,
            isBlocked: type === BLOCKED,
            isIgnored: user_ignored === true
        }))
        .filter(person => person.isFriend || person.isBlocked || person.isIgnored);
    if (!people.length) return showPeople(context, []);

    account.cancel = search.ask(context, [guildId], people.map(({ id }) => id), members => {
        if (!members) return context.notify("ServerInfo", "Discord did not say who is in this server. Try again later.");
        const here = new Set(members.map(({ user }) => user.id));
        showPeople(context, people.filter(({ id }) => here.has(id)));
    });
}

// Vencord adds a window with tabs. Here there is nowhere to add one, so the info tab and the friends, blocked and
// ignored tabs are two commands that answer with a notification.
export default definePhoenixPlugin({
    name: "ServerInfo",
    description: "Send .serverinfo in a server to see its info, or .serverpeople for which friends, blocked and ignored users are in it. Nobody else sees these messages",
    authors: ["n3k4a-Edu", "Ven", "Nuckyz"],
    vencord: "ServerInfo",
    dispatches: search.dispatches,
    onDispatch: search.onDispatch,

    commands: [
        {
            name: "serverinfo",
            description: "Shows the info of this server",
            run(_args, context, { channelId }) {
                context.after(0, () => showInfo(context, channelId));
                return ANSWER;
            }
        },
        {
            name: "serverpeople",
            description: "Shows which friends, blocked and ignored users are in this server",
            run(_args, context, { channelId }) {
                context.after(0, () => findPeople(context, channelId));
                return ANSWER;
            }
        }
    ]
});
