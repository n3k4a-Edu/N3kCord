/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 rini
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { perAccount } from "./_shared.ts";
import { shownNames } from "./shared/names.ts";
import { remember } from "./shared/state.ts";

/** Members with a changed name, to change it again with new settings. */
const seenOf = perAccount(() => new Map<string, [guildId: string, userId: string]>());

const names = shownNames(({ user, userId, guildId, name }, context) => {
    const { mode, friendNicknames, displayNames } = context.settings, friendNickname = context.cache.relationships.get(userId)?.nickname;
    // In direct messages the client shows this one, and not the name that is changed here
    if (guildId === null && friendNickname) return;
    const real = context.cache.users.get(userId) ?? user, username: string = displayNames && real.global_name || real.username;
    const hasNickname = name !== (real.global_name ?? real.username);
    const nick = guildId !== null && friendNickname && (friendNicknames === "always" || friendNicknames === "fallback" && !hasNickname) ? friendNickname : name;

    if (guildId !== null) remember(seenOf(context), `${guildId}:${userId}`, [guildId, userId], 500);
    if (mode === "user") return username;
    if (mode === "nick" || username.toLowerCase() === nick.toLowerCase()) return nick;
    return mode === "user-nick" ? `${username} (${nick})` : `${nick} (${username})`;
}, { replaces: true });

export default definePhoenixPlugin({
    name: "ShowMeYourName",
    description: "Display usernames next to nicks, or no nicks at all. The names also change in reply previews, member lists and direct messages, because Discord has one name for all of them. Your own name stays as it is, and so do friends in direct messages whom you gave a nickname",
    authors: ["n3k4a-Edu", "rini", "TheKodeToad", "rae"],
    vencord: "ShowMeYourName",
    settings: {
        mode: {
            type: "select", description: "How to display usernames and nicks", default: "user-nick",
            options: [
                { label: "Username then nickname", value: "user-nick" },
                { label: "Nickname then username", value: "nick-user" },
                { label: "Username only", value: "user" },
                { label: "Nickname only", value: "nick" }
            ]
        },
        friendNicknames: {
            type: "select", description: "How to prioritise friend nicknames over server nicknames", default: "dms",
            options: [
                { label: "Show friend nicknames only in direct messages", value: "dms" },
                { label: "Prefer friend nicknames over server nicknames", value: "always" },
                { label: "Prefer server nicknames over friend nicknames", value: "fallback" }
            ]
        },
        displayNames: { type: "boolean", description: "Use display names in place of usernames", default: false }
    },
    needsCache: true,
    ...names.hooks,

    onSettingsChange(context) {
        for (const [guildId, userId] of [...seenOf(context).values()]) names.refresh(context, guildId, userId);
    }
});
