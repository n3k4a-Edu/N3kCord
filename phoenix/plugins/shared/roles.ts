/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { Item } from "../../engine/cache.ts";
import type { Context } from "../../engine/types.ts";
import { get, idIn } from "../_shared.ts";

/** Discord's permissions in the order of their bits. */
const NAMES = [
    "CREATE_INSTANT_INVITE", "KICK_MEMBERS", "BAN_MEMBERS", "ADMINISTRATOR", "MANAGE_CHANNELS", "MANAGE_GUILD", "ADD_REACTIONS", "VIEW_AUDIT_LOG",
    "PRIORITY_SPEAKER", "STREAM", "VIEW_CHANNEL", "SEND_MESSAGES", "SEND_TTS_MESSAGES", "MANAGE_MESSAGES", "EMBED_LINKS", "ATTACH_FILES",
    "READ_MESSAGE_HISTORY", "MENTION_EVERYONE", "USE_EXTERNAL_EMOJIS", "VIEW_GUILD_ANALYTICS", "CONNECT", "SPEAK", "MUTE_MEMBERS", "DEAFEN_MEMBERS",
    "MOVE_MEMBERS", "USE_VAD", "CHANGE_NICKNAME", "MANAGE_NICKNAMES", "MANAGE_ROLES", "MANAGE_WEBHOOKS", "MANAGE_GUILD_EXPRESSIONS",
    "USE_APPLICATION_COMMANDS", "REQUEST_TO_SPEAK", "MANAGE_EVENTS", "MANAGE_THREADS", "CREATE_PUBLIC_THREADS", "CREATE_PRIVATE_THREADS",
    "USE_EXTERNAL_STICKERS", "SEND_MESSAGES_IN_THREADS", "USE_EMBEDDED_ACTIVITIES", "MODERATE_MEMBERS", "VIEW_CREATOR_MONETIZATION_ANALYTICS",
    "USE_SOUNDBOARD", "CREATE_GUILD_EXPRESSIONS", "CREATE_EVENTS", "USE_EXTERNAL_SOUNDS", "SEND_VOICE_MESSAGES", null, "SET_VOICE_CHANNEL_STATUS",
    "SEND_POLLS", "USE_EXTERNAL_APPS", "PIN_MESSAGES", "BYPASS_SLOWMODE"
] as const;
export type Permission = NonNullable<typeof NAMES[number]>;
export const PERMISSIONS = Object.fromEntries(NAMES.flatMap((name, i) => name ? [[name, 1n << BigInt(i)]] : [])) as Record<Permission, bigint>;
const ALL = (1n << 64n) - 1n;

/** The roles of a server by id, asked from Discord when they are not known. Null if it does not say. */
export async function rolesOf(context: Context<any>, guildId: string): Promise<ReadonlyMap<string, Item> | null> {
    const guild = context.cache.guilds.get(guildId);
    if (guild?.isComplete) return guild.roles;
    const roles = await get(context, `/guilds/${guildId}/roles`);
    return Array.isArray(roles) ? new Map(roles.map(role => [String(role.id), role])) : null;
}

/** A member with `nick` and `roles`, asked from Discord when they are not known. Null if they are not in the server. */
export const memberOf = async (context: Context<any>, guildId: string, userId: string): Promise<Item | null> =>
    context.cache.member(guildId, userId) ?? await get(context, `/guilds/${guildId}/members/${userId}`);

/** The role that gives a member their colour. */
export function colorRoleOf(roles: ReadonlyMap<string, Item>, member: Item): Item | null {
    const colored = member.roles.map((id: unknown) => roles.get(String(id))).filter((role: Item | undefined) => role?.color);
    return colored.sort((a: Item, b: Item) => b.position - a.position || (BigInt(a.id) < BigInt(b.id) ? -1 : 1))[0] ?? null;
}

/** A role by its mention, id or name. */
export function findRole(roles: ReadonlyMap<string, Item>, text: string): Item | null {
    const id = idIn(text), name = text.replace(/^@/, "").toLowerCase(), all = [...roles.values()];
    return (id === null ? undefined : roles.get(id)) ?? all.find(role => role.name.toLowerCase() === name) ?? all.find(role => role.name.toLowerCase().includes(name)) ?? null;
}

export const hexOf = (color: number) => `#${color.toString(16).padStart(6, "0")}`;

/** What someone may do in a server, or in one of its channels. `guild` needs `id`, `owner_id` and `roles` by id. */
export function permissionsOf(guild: { id: string; owner_id?: string; roles: ReadonlyMap<string, Item>; }, userId: string, roleIds: string[], channel?: Item) {
    if (guild.owner_id === userId) return ALL;
    const ids = [guild.id, ...roleIds];
    let allowed = ids.reduce((sum, id) => sum | BigInt(guild.roles.get(id)?.permissions ?? 0), 0n);
    if (allowed & PERMISSIONS.ADMINISTRATOR) return ALL;
    const overwrites: Item[] = channel?.permission_overwrites ?? [];
    // Those for everyone come first, then all roles together, then the one for the member
    for (const step of [[guild.id], roleIds, [userId]]) {
        const own = overwrites.filter(({ id }) => step.includes(id));
        for (const { deny } of own) allowed &= ~BigInt(deny);
        for (const { allow } of own) allowed |= BigInt(allow);
    }
    return allowed;
}

/** Whether the user may do something in a server, or in one of its channels. False when that is not known. */
export function can({ cache, selfId }: Context<any>, permission: Permission, guildId: string, channelId?: string) {
    const guild = cache.guilds.get(guildId), member = selfId && cache.member(guildId, selfId);
    if (!guild || !member) return false;
    let channel = channelId === undefined ? undefined : cache.channels.get(channelId);
    if (channelId !== undefined && !channel) return false;
    // A thread has the permissions of its channel
    if (channel && [10, 11, 12].includes(channel.type)) channel = cache.channels.get(channel.parent_id);
    return (permissionsOf(guild, selfId, member.roles ?? [], channel) & PERMISSIONS[permission]) !== 0n;
}
