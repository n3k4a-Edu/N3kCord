/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { get, guildIdOf } from "./_shared.ts";

export default definePhoenixPlugin({
    name: "JumpToTop",
    description: "Send .top to get a link to the first message in a channel. A link to click instead of a button at the top of the channel",
    authors: ["n3k4a-Edu", "Kaerion"],
    vencord: "JumpToTop",
    needsCache: true,

    commands: [{
        name: "top",
        description: "Links to the first message in this channel",
        async run(_args, context, { channelId }) {
            const [messages, guildId] = await Promise.all([get(context, `/channels/${channelId}/messages?after=0&limit=1`), guildIdOf(context, channelId)]);
            if (!Array.isArray(messages) || guildId === undefined) return "Discord did not give the messages of this channel. Try again in a few seconds.";
            return messages.length ? `First message: https://discord.com/channels/${guildId ?? "@me"}/${channelId}/${messages[0].id}` : "There are no messages in this channel.";
        }
    }]
});
