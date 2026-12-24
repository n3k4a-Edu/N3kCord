/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { can } from "./shared/roles.ts";

// The client moves itself, to the channel that the server has for this. So it is told that there is none.
export default definePhoenixPlugin({
    name: "DisableCallIdle",
    description: "Stops Discord from moving you to a server's AFK voice channel. Servers that you may manage are left alone, as their settings would look wrong. Unlike in Vencord, Discord still ends a direct call in which you are alone. Restart Discord after switching it on or off",
    authors: ["n3k4a-Edu", "Nuckyz"],
    vencord: "DisableCallIdle",
    needsCache: true,
    dispatches: ["READY", "GUILD_CREATE", "GUILD_UPDATE"],

    onDispatch({ t, d }, context) {
        const { cache, selfId } = context;
        for (const guild of t === "READY" ? d.guilds ?? [] : [d]) {
            const id = String(guild.id);
            // Without these it is not known what the user may do
            if (!cache.guilds.get(id)?.isComplete || !cache.member(id, selfId!) || can(context, "MANAGE_GUILD", id)) continue;
            for (const part of [guild, guild.properties]) if (part?.afk_channel_id != null) part.afk_channel_id = null;
        }
    }
});
