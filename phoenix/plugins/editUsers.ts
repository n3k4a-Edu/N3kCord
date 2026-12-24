/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Answer, type Context, definePhoenixPlugin, type Settings } from "../engine/types.ts";
import { idIn, perAccount } from "./_shared.ts";
import { addColor, addColorRoles, colorRoleId, mayOverrideRoles, removeColorRoles, ROLE_EVENTS, ROLE_REQUESTS, showColorRole } from "./shared/colors.ts";
import { shownNames } from "./shared/names.ts";
import { PROFILE } from "./shared/profiles.ts";
import { hexOf } from "./shared/roles.ts";

interface Override { name?: string; color?: number; pronouns?: string; bio?: string; }
type Overrides = Record<string, Override>;

const settings = {
    serverNicknames: {
        type: "select", description: "What to show in servers where someone has a nickname", default: "replace",
        options: [{ label: "Your name for them", value: "replace" }, { label: "Their server nickname", value: "prefer" }]
    },
    overrideRoleColor: {
        type: "boolean", default: false,
        description: "Show your colors also for people whose role has a color. Not in servers where you are a moderator. Restart Discord after changing this"
    }
} satisfies Settings;

const STORED = "users";

const overridesOf = perAccount(() => ({ users: {} as Overrides }));
const colorsIn = (users: Overrides) => [...new Set(Object.values(users).flatMap(({ color }) => color ?? []))];

const isAbove = (context: Context<any>) => (guildId: string) => context.settings.overrideRoleColor === true && mayOverrideRoles(context, guildId);

const names = shownNames((who, context) => {
    const { userId, guildId, user, member, name } = who, own = overridesOf(context).users[userId], known = context.cache.users.get(userId);
    if (!own) return;
    if (guildId !== null) {
        if (own.color !== undefined && Array.isArray(member.roles)) {
            // This list can be the one in the cache
            member.roles = [...member.roles];
            addColor(who, own.color);
        }
        // The client has one global name for all places, so it is changed wherever Discord sends it
        if (own.name && user !== known) user.global_name = own.name;
        const hasNickname = name !== (known?.global_name ?? known?.username);
        if (hasNickname && context.settings.serverNicknames === "prefer") return;
    }
    return own.name;
}, { replaces: true });

/** Shows someone again in every server where the client knows them. */
function refresh(context: Context<any>, userId: string) {
    for (const guildId of context.cache.guilds.keys()) names.refresh(context, guildId, userId);
}

/** Reads fields like `name=Some Name color=#ff0000`. Null when there is anything else. */
function readFields(text: string) {
    const fields: Record<string, string> = {};
    const rest = text.replace(/\b(name|color|pronouns|bio)=(?:"([^"]*)"|([^]*?))\s*,?\s*(?=\b(?:name|color|pronouns|bio)=|$)/gi, (_, key: string, quoted?: string, plain?: string) => {
        fields[key.toLowerCase()] = quoted ?? plain!;
        return "";
    });
    return rest.trim() || !Object.keys(fields).length ? null : fields;
}

const describe = (userId: string, { name, color, pronouns, bio }: Override) => [
    `Only you see <@${userId}> with:`, name && `Name: ${name}`, color !== undefined && `Color: ${hexOf(color)}`, pronouns && `Pronouns: ${pronouns}`, bio && `About Me: ${bio}`
].filter(Boolean).join("\n");

function edit([who]: string[], context: Context<any>, text: string): Answer {
    const userId = idIn(who), state = overridesOf(context);
    if (!userId) return false;
    if (userId === context.selfId) return "This only changes other people. Your own profile would otherwise be saved with it.";
    const rest = text.slice(who.length).trim(), before = state.users[userId] ?? {};
    if (!rest) return Object.keys(before).length ? describe(userId, before) : `You did not change <@${userId}>.`;

    const next: Override = rest === "reset" ? {} : { ...before }, fields = rest === "reset" ? {} : readFields(rest);
    if (!fields) return false;
    for (const key of ["name", "pronouns", "bio"] as const) if (fields[key] !== undefined) next[key] = fields[key] || undefined;
    if (fields.color !== undefined) {
        const [, hex] = /^#?([\da-f]{6})$/i.exec(fields.color) ?? [];
        if (fields.color && !hex) return "The color has to look like `#ff8800`.";
        // For Discord, black means no colour
        next.color = hex ? Math.max(parseInt(hex, 16), 1) : undefined;
    }

    // Another account may have changed the others
    const users: Overrides = { ...context.store.get(STORED) }, isEmpty = Object.values(next).every(value => value === undefined);
    if (next.color !== undefined && !colorsIn(state.users).includes(next.color)) showColorRole(context, next.color, isAbove(context));
    if (isEmpty) delete users[userId];
    else users[userId] = JSON.parse(JSON.stringify(next));
    context.store.set(STORED, users);
    state.users = users;
    refresh(context, userId);
    return isEmpty ? `<@${userId}> looks like everyone else sees them again.` : `${describe(userId, next)}\nMessages in direct chats follow when Discord loads them again.`;
}

export default definePhoenixPlugin({
    name: "EditUsers",
    description: "Customize how users appear in your Discord client: their name, name color in servers, pronouns and About Me. You do it with the command .edituser instead of a menu. Avatars, banners, tags and decorations cannot be changed here",
    authors: ["n3k4a-Edu", "V"],
    vencord: "EditUsers",
    settings,
    needsCache: true,
    commands: [{
        name: "edituser",
        description: "Changes how someone looks to you, for example `.edituser @user name=Bob color=#ff8800`. An empty value like `name=` takes one change back, `reset` takes all of them back, and nothing shows what you changed",
        options: "<@user> [name=...] [color=#...] [pronouns=...] [bio=...] | reset",
        run: (args, context, { text }) => edit(args, context, text)
    }],
    ...names.hooks,
    dispatches: [...new Set([...names.hooks.dispatches, ...ROLE_EVENTS])],
    requests: ROLE_REQUESTS,

    start(context) {
        overridesOf(context).users = context.store.get(STORED) ?? {};
        names.hooks.start(context);
    },

    stop(context) {
        names.hooks.stop(context);
        const { users } = overridesOf(context);
        for (const userId of Object.keys(users)) refresh(context, userId);
        for (const guild_id of context.cache.guilds.keys()) for (const color of colorsIn(users)) context.dispatch("GUILD_ROLE_DELETE", { guild_id, role_id: colorRoleId(color) });
    },

    onSettingsChange(context) {
        for (const userId of Object.keys(overridesOf(context).users)) refresh(context, userId);
    },

    onDispatch(frame, context) {
        if (ROLE_EVENTS.includes(frame.t!)) addColorRoles(frame, colorsIn(overridesOf(context).users), isAbove(context));
        names.hooks.onDispatch(frame, context);
    },

    onRequest(request, context) {
        removeColorRoles(request);
        if (names.hooks.requests.test(`${request.method} ${request.route}`)) names.hooks.onRequest(request, context);
    },

    onResponse(response, context) {
        names.hooks.onResponse(response, context);
        const { method, route, status, body } = response, userId = route.split("/")[2], own = overridesOf(context).users[userId];
        if (!own || status !== 200 || userId === context.selfId || !PROFILE.test(`${method} ${route}`)) return;
        for (const key of ["pronouns", "bio"] as const) {
            if (own[key] === undefined) continue;
            if (body?.user_profile) body.user_profile[key] = own[key];
            // An empty one means that the other is shown
            if (body?.guild_member_profile?.[key]) body.guild_member_profile[key] = own[key];
        }
    }
});
