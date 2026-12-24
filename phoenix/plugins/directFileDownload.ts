/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { countOf, filesIn, save } from "./shared/files.ts";
import { loadMessage, NOT_LOADED } from "./shared/messages.ts";

export default definePhoenixPlugin({
    name: "DirectFileDownload",
    description: "Reply to a message with .download to save its file into your Downloads folder without a browser. With several files, use .download 2 or .download all. Discord's own download button still opens the browser",
    authors: ["n3k4a-Edu", "I'm not playing in real life"],
    vencord: "DirectFileDownload",
    commands: [{
        name: "download",
        description: "Saves the file of a message into your Downloads folder",
        options: "[number | all]",
        needsReply: true,
        async run([which], context, { channelId, replyTo }) {
            const message = await loadMessage(context, channelId, replyTo!);
            if (!message) return NOT_LOADED;
            const files = filesIn(message);
            if (!files.length) return "This message has no files.";
            if (!which && files.length > 1)
                return `Which one? Use \`.download 1\` or \`.download all\`.\n${files.map(({ filename }, i) => `${i + 1}. \`${filename}\``).join("\n")}`;

            const wanted = which === "all" ? files : [files[Number(which ?? 1) - 1]];
            if (!wanted[0]) return countOf(files);
            const names: string[] = [];
            for (const file of wanted) names.push(await save(file, replyTo!));
            return `Saved in your Downloads folder: ${names.map(name => `\`${name}\``).join(", ")}`;
        }
    }]
});
