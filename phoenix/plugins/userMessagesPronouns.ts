/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { perAccount } from "./_shared.ts";
import { markedNames } from "./shared/names.ts";
import { PROFILE } from "./shared/profiles.ts";
import { remember } from "./shared/state.ts";

/** What Discord allows. */
const MAX_LENGTH = 40;

/** By "server:user", with "@" for the ones in the main profile. */
const pronounsOf = perAccount(() => new Map<string, string>());

const names = markedNames((userId, guildId, context) => {
    const known = pronounsOf(context), pronouns = guildId !== null && known.get(`${guildId}:${userId}`) || known.get(`@:${userId}`);
    if (!pronouns || context.cache.users.get(userId)?.bot) return "";
    return `(${context.settings.pronounsFormat === "LOWERCASE" ? pronouns.toLowerCase() : pronouns})`;
}, { showsSelf: context => context.settings.showSelf === true });

export default definePhoenixPlugin({
    name: "UserMessagesPronouns",
    description: "Adds pronouns to chat user messages. They are part of the name, so member lists show them too, and only people whose profile you opened since Discord started have them",
    authors: ["n3k4a-Edu", "Tyman", "TheKodeToad", "V", "Elvyra"],
    vencord: "UserMessagesPronouns",
    settings: {
        pronounsFormat: {
            type: "select", description: "The format for pronouns to appear in chat", default: "LOWERCASE",
            options: [{ label: "Lowercase", value: "LOWERCASE" }, { label: "Capitalized", value: "CAPITALIZED" }]
        },
        showSelf: { type: "boolean", description: "Enable or disable showing pronouns for yourself, in servers", default: true }
    },
    needsCache: true,
    ...names.hooks,

    onResponse(response, context) {
        const { method, route, query, status, body } = response, userId = route.split("/")[2];
        const isProfile = status === 200 && PROFILE.test(`${method} ${route}`), guildId = isProfile ? body?.guild_member_profile?.guild_id ?? body?.guild_member?.guild_id ?? query.get("guild_id") : null;
        if (isProfile) {
            const learn = (key: string, text: unknown) => {
                const pronouns = typeof text === "string" ? text.trim().replace(/\s+/g, " ").slice(0, MAX_LENGTH) : "";
                remember(pronounsOf(context), `${key}:${userId}`, pronouns, 10_000);
            };
            learn("@", body?.user_profile?.pronouns);
            if (guildId) learn(String(guildId), body.guild_member_profile?.pronouns);
        }
        // Before the names in the profile itself, which count as shown
        if (isProfile) names.update(context, userId, guildId === null ? null : String(guildId));
        names.hooks.onResponse(response, context);
    },

    onSettingsChange(context) {
        for (const userId of names.seen(context)) names.update(context, userId);
    }
});
