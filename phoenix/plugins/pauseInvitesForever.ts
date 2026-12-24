/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Command, definePhoenixPlugin } from "../engine/types.ts";
import { get, guildIdOf, refusalOf } from "./_shared.ts";

const PAUSED = "INVITES_DISABLED";

const command = (name: string, description: string, shouldPause: boolean, warning: string, done: string, already: string): Command => ({
    name,
    description,
    options: "[confirm]",
    async run([word, ...rest], context, { channelId }) {
        if (word !== undefined && word !== "confirm" || rest.length) return false;
        const guildId = await guildIdOf(context, channelId);
        if (!guildId) return "This works in the channels of a server.";
        if (!word) return `${warning} Send \`.${name} confirm\` to do it.`;
        // Discord takes the whole list, so an old one would switch off what was added since then
        const features: unknown = (await get(context, `/guilds/${guildId}`))?.features;
        if (!Array.isArray(features)) return "Discord did not give this server's settings, so nothing was changed. Try again in a few seconds.";
        if (features.includes(PAUSED) === shouldPause) return already;
        const next = shouldPause ? [...features, PAUSED] : features.filter(feature => feature !== PAUSED);
        return refusalOf(await context.rest("PATCH", `/guilds/${guildId}`, { features: next })) ?? done;
    }
});

export default definePhoenixPlugin({
    name: "PauseInvitesForever",
    description: "Brings back pausing a server's invites with no end: send .pauseinvites, and .resumeinvites to open them again. You need the permission to manage the server. Commands instead of a button in the Security Actions window",
    authors: ["n3k4a-Edu", "Dolfies", "amia"],
    vencord: "PauseInvitesForever",
    needsCache: true,

    commands: [
        command("pauseinvites", "Pauses the invites of this server until you resume them", true,
            "Nobody can join this server with an invite until you send `.resumeinvites`.", "Invites are paused until you send `.resumeinvites`.", "The invites of this server are already paused."),
        command("resumeinvites", "Opens the invites of this server again", false,
            "Everyone who has an invite can join this server again.", "Invites work again.", "The invites of this server are not paused with this.")
    ]
});
