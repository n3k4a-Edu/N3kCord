/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { Context, Frame, RestRequest } from "../../engine/types.ts";
import type { Seen } from "./members.ts";
import { can } from "./roles.ts";

/** Discord will only give out ids like these in 2084. The colour is the rest of the id. */
const FIRST = 9_200_000_000_000_000_000n;
const LAST = FIRST + 0xffffffn;

const MODERATION = ["KICK_MEMBERS", "BAN_MEMBERS", "MODERATE_MEMBERS", "MANAGE_NICKNAMES", "MANAGE_ROLES"] as const;

/** The id of the role that stands for a colour. It is the same in every server, and only this client knows it. */
export const colorRoleId = (color: number) => String(FIRST + BigInt(color));
export function isColorRole(id: unknown) {
    const text = String(id);
    return /^92\d{17}$/.test(text) && BigInt(text) >= FIRST && BigInt(text) <= LAST;
}

const createRole = (color: number, position: number, bigints: boolean) => ({
    id: bigints ? BigInt(colorRoleId(color)) : colorRoleId(color),
    name: "N3kCord", description: null, permissions: "0", position, color,
    colors: { primary_color: color, secondary_color: null, tertiary_color: null },
    hoist: false, managed: false, mentionable: false, icon: null, unicode_emoji: null, flags: 0
});

/** Events that bring the roles of servers. */
export const ROLE_EVENTS = ["READY", "GUILD_CREATE", "GUILD_UPDATE"];

/**
 * Adds a role for each colour to the servers in an event. They have no permissions. Below all others, one only colours
 * a member who has no coloured role. Above them it always does, but then the client believes that the member has a high role.
 */
export function addColorRoles({ t, d }: Frame, colors: number[], isAbove: (guildId: string) => boolean = () => false) {
    for (const guild of t === "READY" ? d.guilds ?? [] : [d]) {
        // A partial server only has what changed since the client's last start
        const roles = guild?.data_mode === "partial" && !guild.roles ? (guild.partial_updates ??= {}).roles ??= [] : guild?.roles;
        if (!Array.isArray(roles)) continue;
        const known = new Set(roles.map((role: any) => String(role.id)));
        const top = roles.reduce((max: number, role: any) => isColorRole(role.id) ? max : Math.max(max, role.position), 0);
        const position = isAbove(String(guild.id)) ? top + 1 : 0;
        for (const color of colors) if (!known.has(colorRoleId(color))) roles.push(createRole(color, position, typeof guild.id === "bigint"));
    }
}

/**
 * Whether roles that only give a colour may be above all others in a server. For a moderator they may not, as the client
 * would then believe that it cannot moderate the members who have one.
 */
export function mayOverrideRoles(context: Context<any>, guildId: string) {
    const { cache, selfId } = context;
    return !!cache.guilds.get(guildId)?.isComplete && !!cache.member(guildId, selfId!) && !MODERATION.some(permission => can(context, permission, guildId));
}

/** Adds the role of a colour that came later to every server. Needs `needsCache`. */
export function showColorRole(context: Context<any>, color: number, isAbove: (guildId: string) => boolean = () => false) {
    for (const { id, roles } of context.cache.guilds.values()) {
        const top = Math.max(0, ...[...roles.values()].map(role => role.position));
        context.dispatch("GUILD_ROLE_CREATE", { guild_id: id, role: createRole(color, isAbove(id) ? top + 1 : 0, false) });
    }
}

/** Gives someone from `peopleIn` a colour. The server has to have the role already. */
export function addColor({ user, member }: Seen, color: number) {
    if (!Array.isArray(member?.roles) || member.roles.some((id: unknown) => String(id) === colorRoleId(color))) return;
    const id = colorRoleId(color);
    member.roles.push(typeof (user?.id ?? member.user_id) === "bigint" ? BigInt(id) : id);
}

/** Requests that can have roles in them. */
export const ROLE_REQUESTS = /^(?:POST|PUT|PATCH) \/(?:guilds|channels)\//;

/** Takes the roles out of what the client sends, for example after the user changed the roles of a member. */
export function removeColorRoles({ body }: RestRequest) {
    const clean = (value: any) => {
        if (value === null || typeof value !== "object") return;
        if (Array.isArray(value)) {
            const kept = value.filter(item => !isColorRole(item?.id ?? item));
            if (kept.length !== value.length) value.splice(0, value.length, ...kept);
        }
        Object.values(value).forEach(clean);
    };
    clean(body);
}
