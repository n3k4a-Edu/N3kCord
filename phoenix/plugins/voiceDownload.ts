/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { filesIn, isVoiceMessage, save } from "./shared/files.ts";
import { loadMessage, NOT_LOADED } from "./shared/messages.ts";

export default definePhoenixPlugin({
    name: "VoiceDownload",
    description: "Reply to a voice message with .download to save it into your Downloads folder. Vencord adds a button to the player instead. DirectFileDownload can do this too, along with all other files",
    authors: ["n3k4a-Edu", "puv"],
    vencord: "VoiceDownload",
    commands: [{
        name: "download",
        description: "Saves a voice message into your Downloads folder",
        needsReply: true,
        async run(_args, context, { channelId, replyTo }) {
            const message = await loadMessage(context, channelId, replyTo!);
            if (!message) return NOT_LOADED;
            const voice = filesIn(message).find(isVoiceMessage);
            if (!voice) return "This is not a voice message. Turn on DirectFileDownload for other files.";
            return `Saved in your Downloads folder: \`${await save(voice, replyTo!)}\``;
        }
    }]
});
