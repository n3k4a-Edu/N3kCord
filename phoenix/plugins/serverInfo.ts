/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Answer, type Command, type Context, definePhoenixPlugin } from "../engine/types.ts";
import { get, guildIdOf, idToTime } from "./_shared.ts";
import { memberSearch } from "./shared/members.ts";

/** So many of each kind fit into an embed. */
const MAX_NAMES = 50;

const FRIEND = 1;
const BLOCKED = 2;

const search = memberSearch();

async function showInfo(context: Context<any>, guildId: string): Promise<Answer> {
    const guild = await get(context, `/guilds/${guildId}?with_counts=true`);
    if (!guild) return "Discord did not give this server's info. Try again in a few seconds.";

    const [owner, member, channels] = await Promise.all([
        guild.owner_id ? get(context, `/users/${guild.owner_id}`) : null,
        get(context, `/guilds/${guildId}/members/${context.selfId}`),
        get(context, `/guilds/${guildId}/channels`)
    ]);
    const fields = {
        Owner: guild.owner_id ? `<@${guild.owner_id}>` : "?",
        Created: new Date(idToTime(guildId)).toISOString().slice(0, 10),
        Joined: member?.joined_at?.slice(0, 10) ?? "?",
        Members: guild.approximate_member_count ?? "?",
        Channels: channels?.length ?? "?",
        // Without @everyone
        Roles: Math.max((guild.roles?.length ?? 0) - 1, 0),
        Boosts: `${guild.premium_subscription_count ?? 0} (Level ${guild.premium_tier ?? 0})`,
        Verification: ["None", "Low", "Medium", "High", "Highest"][guild.verification_level] ?? "?",
        Vanity: guild.vanity_url_code ? `discord.gg/${guild.vanity_url_code}` : "-",
        Locale: guild.preferred_locale ?? "-"
    };
    return {
        embeds: [{
            type: "rich", title: guild.name ?? "Server info", description: guild.description ?? "",
            fields: Object.entries(fields).map(([name, value]) => ({ name, value: String(value), inline: true }))
        }],
        // So that the client knows the names
        mentions: owner ? [owner] : []
    };
}

async function showPeople(context: Context<any>, guildId: string): Promise<Answer> {
    const relationships = await get(context, "/users/@me/relationships");
    if (!Array.isArray(relationships)) return "Discord did not give your friend list. Try again in a few seconds.";
    const known = relationships.filter(person => person?.id != null && (person.type === FRIEND || person.type === BLOCKED || person.user_ignored === true));

    const { promise, resolve } = Promise.withResolvers<any[] | null>();
    if (known.length) search.ask(context, [guildId], known.map(({ id }) => String(id)), resolve);
    else resolve([]);
    const members = await promise;
    if (!members) return "Discord did not say who is in this server. Try again later.";

    const here = new Set(members.map(({ user }) => user.id)), present = known.filter(({ id }) => here.has(String(id)));
    const line = (label: string, list: any[]) => {
        const names = list.slice(0, MAX_NAMES).map(({ id }) => `<@${id}>`).join(" ");
        const rest = list.length > MAX_NAMES ? ` and ${list.length - MAX_NAMES} more` : "";
        return `**${label} (${list.length})**${names && `: ${names}`}${rest}`;
    };
    return {
        embeds: [{
            type: "rich", title: "People you know in this server",
            description: [
                line("Friends", present.filter(({ type }) => type === FRIEND)),
                line("Blocked", present.filter(({ type }) => type === BLOCKED)),
                line("Ignored", present.filter(({ user_ignored }) => user_ignored === true))
            ].join("\n")
        }],
        mentions: present.flatMap(({ user }) => user ?? [])
    };
}

/** Commands name a channel, not its server. */
const inServer = (show: typeof showInfo): Command["run"] => async (_args, context, { channelId }) => {
    const guildId = await guildIdOf(context, channelId);
    if (guildId) return show(context, guildId);
    return guildId === null ? "This is not a server." : "Discord did not say which server this is. Try again in a few seconds.";
};

// Vencord adds a window with tabs. Here there is nowhere to add one, so the info tab and the friends, blocked and
// ignored tabs are two commands.
export default definePhoenixPlugin({
    name: "ServerInfo",
    description: "Send .serverinfo in a server to see its info, or .serverpeople for which friends, blocked and ignored users are in it. The answers are messages that only you see, instead of a window",
    authors: ["n3k4a-Edu", "Ven", "Nuckyz"],
    vencord: "ServerInfo",
    needsCache: true,
    dispatches: search.dispatches,
    onDispatch: search.onDispatch,

    commands: [
        { name: "serverinfo", description: "Shows the info of this server", run: inServer(showInfo) },
        { name: "serverpeople", description: "Shows which friends, blocked and ignored users are in this server", run: inServer(showPeople) }
    ]
});
