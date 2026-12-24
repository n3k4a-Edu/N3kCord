/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { get, idIn } from "./_shared.ts";

export default definePhoenixPlugin({
    name: "BiggerStreamPreview",
    description: "Send .streampreview @user to see the preview of their stream as a big picture, without joining it. A command instead of an entry in the menu of a user or stream",
    authors: ["n3k4a-Edu", "phil"],
    vencord: "BiggerStreamPreview",
    needsCache: true,

    commands: [{
        name: "streampreview",
        description: "Shows the preview of someone's stream",
        options: "<@user>",
        async run([word], context) {
            const userId = idIn(word);
            if (!userId) return false;
            const state = context.cache.voiceStates.get(userId);
            if (!state?.self_stream) return `You cannot see a stream of <@${userId}> now.`;
            const key = state.guild_id ? `guild:${state.guild_id}:${state.channel_id}:${userId}` : `call:${state.channel_id}:${userId}`;
            const url = (await get(context, `/streams/${key}/preview`))?.url;
            if (!url) return "Discord has no preview of this stream. It takes a moment after a stream starts.";
            return { embeds: [{ type: "rich", title: "Stream preview", url, description: `<@${userId}> in <#${state.channel_id}>`, image: { url, proxy_url: url, width: 1280, height: 720 } }] };
        }
    }]
});
