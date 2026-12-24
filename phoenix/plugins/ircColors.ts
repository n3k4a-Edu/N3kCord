/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { createHash } from "node:crypto";

import { type Context, definePhoenixPlugin } from "../engine/types.ts";
import { perAccount } from "./_shared.ts";
import { addColor, addColorRoles, colorRoleId, isColorRole, mayOverrideRoles, removeColorRoles, ROLE_EVENTS, ROLE_REQUESTS } from "./shared/colors.ts";
import { PEOPLE_EVENTS, PEOPLE_RESPONSES, peopleIn, type Seen } from "./shared/members.ts";
import { shownNames } from "./shared/names.ts";
import { can, colorRoleOf } from "./shared/roles.ts";

const HUES = 36;

const stateOf = perAccount(() => ({
    /** The colours whose roles the client got with its servers. Empty when the plugin was switched on after that. */
    colors: [] as number[],
    seed: "",
    onlyWithoutColor: true,
    /** Members with a colour in servers where the user may give out roles, as "server:user". */
    painted: new Set<string>()
}));

function toColor(hue: number, saturation: number, lightness: number) {
    const amount = saturation / 100 * Math.min(lightness / 100, 1 - lightness / 100);
    const channel = (n: number) => {
        const k = (n + hue / 30) % 12;
        return Math.round(255 * (lightness / 100 - amount * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
    };
    // For Discord, black means no colour
    return Math.max(channel(0) << 16 | channel(8) << 8 | channel(4), 1);
}

function paint(seen: Seen, context: Context<any>) {
    const { user, member, guildId } = seen, { colors, seed, onlyWithoutColor, painted } = stateOf(context);
    if (!colors.length || guildId === null || !Array.isArray(member?.roles)) return;
    // A colour from EditUsers wins
    if (member.roles.some(isColorRole)) return;
    const isAbove = !onlyWithoutColor && mayOverrideRoles(context, guildId), roles = context.cache.guilds.get(guildId)?.roles;
    if (!isAbove && roles && colorRoleOf(roles, member)) return;

    const userId = String(user.id), hash = createHash("sha256").update(userId + seed).digest().readUInt32BE();
    // This list can be the one in the cache
    member.roles = [...member.roles];
    addColor(seen, colors[hash % colors.length]);
    if (can(context, "MANAGE_ROLES", guildId)) painted.add(`${guildId}:${userId}`);
}

// It changes no names. This way the colours stay when another plugin shows a member again.
const names = shownNames((who, context) => paint(who, context));

export default definePhoenixPlugin({
    name: "IrcColors",
    description: "Makes username colors in servers unique, like in IRC clients. The colors are roles that only your client knows, so you see a role named N3kCord in profiles and role lists. Direct messages stay as they are. Restart Discord after switching it on or off, or changing its settings",
    authors: ["n3k4a-Edu", "Grzesiek11", "jamesbt365"],
    vencord: "IrcColors",
    settings: {
        lightness: { type: "number", description: "Lightness, in %. Change if the colors are too light or too dark", default: 70, min: 0, max: 100 },
        saturation: { type: "number", description: "Saturation, in %. Change if the colors are too vibrant or dull", default: 100, min: 0, max: 100 },
        seed: { type: "string", description: "Changing this will shuffle everyone's username color to a new color", default: "" },
        applyColorOnlyToUsersWithoutColor: {
            type: "boolean", default: true,
            description: "Apply colors only to users who don't have a predefined color. In servers where you are a moderator this is always so"
        }
    },
    needsCache: true,
    dispatches: [...new Set([...PEOPLE_EVENTS, ...ROLE_EVENTS])],
    responses: PEOPLE_RESPONSES,
    requests: ROLE_REQUESTS,
    onRequest: removeColorRoles,
    start: names.hooks.start,

    stop(context) {
        names.hooks.stop(context);
        const { colors, painted } = stateOf(context);
        // Elsewhere nothing that the client sends can have these roles in it
        for (const key of painted) names.refresh(context, ...key.split(":") as [string, string]);
        for (const guild_id of context.cache.guilds.keys()) {
            if (can(context, "MANAGE_ROLES", guild_id)) for (const color of colors) context.dispatch("GUILD_ROLE_DELETE", { guild_id, role_id: colorRoleId(color) });
        }
    },

    onDispatch(frame, context) {
        const state = stateOf(context);
        if (frame.t === "READY") {
            const { lightness, saturation, seed, applyColorOnlyToUsersWithoutColor } = context.settings;
            state.colors = [...new Set(Array.from({ length: HUES }, (_, i) => toColor(i * 360 / HUES, saturation, lightness)))];
            state.seed = seed;
            state.onlyWithoutColor = applyColorOnlyToUsersWithoutColor;
        }
        if (ROLE_EVENTS.includes(frame.t!)) addColorRoles(frame, state.colors, guildId => !state.onlyWithoutColor && mayOverrideRoles(context, guildId));
        for (const seen of peopleIn(frame, context)) paint(seen, context);
    },

    onResponse(response, context) {
        for (const seen of peopleIn(response, context)) paint(seen, context);
    }
});
