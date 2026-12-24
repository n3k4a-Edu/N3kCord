/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { loadMessage, NOT_LOADED, withForwards } from "./shared/messages.ts";
import { system } from "./shared/system.ts";

/** Discord's own emojis, then those of Unicode, also when they were typed without their variation selector. */
const EMOJI = /<a?:\w+(?:~\d+)?:\d{15,20}>|\p{RGI_Emoji}|\p{Extended_Pictographic}/gv;

export default definePhoenixPlugin({
    name: "CopyEmojiMarkdown",
    description: "Send .emoji with emojis, or reply with .emoji to a message that has some, to copy them as text such as <:blobcatcozy:1026533070955872337>. Vencord does it from the emoji picker's menu. Default emojis are always copied as the character, not as :name:",
    authors: ["n3k4a-Edu", "Happy enderman", "Vishnya"],
    vencord: "CopyEmojiMarkdown",
    commands: [{
        name: "emoji",
        description: "Copies emojis as text, from your text or from the message you reply to",
        options: "[emojis]",
        async run(_args, context, { channelId, text, replyTo }) {
            let source = text;
            if (!text) {
                if (!replyTo) return false;
                const message = await loadMessage(context, channelId, replyTo);
                if (!message) return NOT_LOADED;
                source = withForwards(message).map(({ content }) => content).join(" ");
            }
            const emojis = new Set(source.match(EMOJI)?.map(emoji => emoji.replace(/~\d+(?=:)/, "")));
            if (!emojis.size) return "There are no emojis in it.";
            const markdown = [...emojis].join(" ");
            await system.copy(markdown);
            return `Copied:\n\`\`\`\n${markdown}\n\`\`\``;
        }
    }]
});
