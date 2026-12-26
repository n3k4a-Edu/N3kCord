/*
 * Vencord, a Discord client mod
 * Copyright (c) 2025 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { refusalOf } from "./_shared.ts";

/** Each one is a request, and they go out a moment apart. */
const MAX_AT_ONCE = 5;
const EMOJI = /<a?:(\w+:\d+)>|\p{RGI_Emoji}|\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}]/v;
const emojisIn = (text: string) => [...text.matchAll(new RegExp(EMOJI, "gv"))].map(([emoji]) => emoji);

export default definePhoenixPlugin({
    name: "MoreQuickReactions",
    description: "Reply to a message with .react and up to 5 emojis to add them all at once, or with their numbers in your own list, like .react 1 3. Vencord shows more emojis in the menu over a message instead",
    authors: ["n3k4a-Edu", "iamme"],
    vencord: "MoreQuickReactions",
    settings: {
        reactions: { type: "string", description: "Your list. .react 1 adds the first one", default: "👍 ❤️ 😂 😮 😢 🎉 🔥 👀" }
    },
    commands: [{
        name: "react",
        description: "Adds reactions to the message you reply to, by emoji or by number in your list",
        options: "[emojis or numbers]",
        needsReply: true,
        async run(_args, { rest, settings }, { channelId, replyTo, text }) {
            const list = emojisIn(settings.reactions);
            if (!text.trim()) return list.length ? list.map((emoji, i) => `**${i + 1}** ${emoji}`).join("  ") : "Your list is empty. It is in the settings of MoreQuickReactions.";

            const chosen = new Set<string>();
            // An emoji first, as those of digits begin with one
            const left = text.replace(new RegExp(`${EMOJI.source}|\\d+`, "gv"), word => {
                const emoji = /^\d+$/.test(word) ? list[Number(word) - 1] : word;
                chosen.add(emoji ?? "");
                return "";
            });
            if (left.trim()) return false;
            if (chosen.has("")) return `Your list has ${list.length} emojis.`;
            if (chosen.size > MAX_AT_ONCE) return `That is more than ${MAX_AT_ONCE} at once.`;

            const added: string[] = [];
            for (const emoji of chosen) {
                const refusal = refusalOf(await rest("PUT", `/channels/${channelId}/messages/${replyTo}/reactions/${encodeURIComponent(EMOJI.exec(emoji)?.[1] ?? emoji)}/@me?type=0`));
                // Discord would refuse the others too
                if (refusal) return `${added.length ? `Added ${added.join(" ")}. ` : ""}${emoji} was not added. ${refusal}`;
                added.push(emoji);
            }
            return `Added ${added.join(" ")}`;
        }
    }]
});
