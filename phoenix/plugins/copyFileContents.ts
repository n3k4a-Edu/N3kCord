/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { countOf, filesIn } from "./shared/files.ts";
import { loadMessage, NOT_LOADED } from "./shared/messages.ts";
import { loadFile, system } from "./shared/system.ts";

const MAX_BYTES = 1_000_000;

/** Null when it is not text. */
function decode(data: Buffer, contentType = "") {
    try {
        const text = new TextDecoder(/charset=([\w-]+)/i.exec(contentType)?.[1] ?? "utf-8", { fatal: true }).decode(data);
        return text.includes("\0") ? null : text;
    } catch {
        return null;
    }
}

export default definePhoenixPlugin({
    name: "CopyFileContents",
    description: "Reply to a message with .copyfile to copy the contents of its text file, up to 1 MB. With several files, use .copyfile 2. Vencord adds a button to the file instead",
    authors: ["n3k4a-Edu", "Obsidian", "Nuckyz"],
    vencord: "CopyFileContents",
    commands: [{
        name: "copyfile",
        description: "Copies the contents of a text file",
        options: "[number]",
        needsReply: true,
        async run([which], context, { channelId, replyTo }) {
            const message = await loadMessage(context, channelId, replyTo!);
            if (!message) return NOT_LOADED;
            const files = filesIn(message);
            const file = which ? files[Number(which) - 1] : files.find(({ content_type }) => !/^(?:image|video|audio)\//.test(content_type));
            if (!file) return which && files.length ? countOf(files) : "This message has no text file.";
            if (file.size > MAX_BYTES) return `\`${file.filename}\` is too big to copy.`;
            const text = decode(await loadFile(file.url, MAX_BYTES), file.content_type);
            if (text === null) return `\`${file.filename}\` is not a text file.`;
            await system.copy(text);
            return `Copied \`${file.filename}\` (${Math.ceil(file.size / 1000)} KB).`;
        }
    }]
});
