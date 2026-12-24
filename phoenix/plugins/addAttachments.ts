/*
 * Vencord, a Discord client mod
 * Copyright (c) 2025 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { refusalOf } from "./_shared.ts";
import { loadMessage, NOT_LOADED } from "./shared/messages.ts";

const DEFAULT = 0;
const REPLY = 19;
const IS_VOICE_MESSAGE = 1 << 13;
const MAX_FILES = 10;

/** A file with the name that AnonymiseFileNames gave it when it was uploaded, as that does not see what a command sends. */
function anonymous({ title, ...file }: any) {
    const spoiler = "SPOILER_", name = file.uploaded_filename.split("/").pop().replace(spoiler, "");
    return { ...file, filename: (file.filename?.startsWith(spoiler) ? spoiler : "") + name };
}

export default definePhoenixPlugin({
    name: "AddAttachments",
    description: "Reply to your own message with .attach and new files to add them to it. The reply itself is not sent. Vencord has a button for this while you edit",
    authors: ["n3k4a-Edu", "Lumap"],
    vencord: "AddAttachments",
    commands: [{
        name: "attach",
        description: "Adds the files you send with it to your own message",
        needsReply: true,
        async run(_args, context, { channelId, replyTo, body }) {
            const files = body.attachments?.filter((file: any) => file.uploaded_filename) ?? [];
            if (!files.length) return "Add the files to the same message as `.attach`.";
            const message = await loadMessage(context, channelId, replyTo!);
            if (!message) return NOT_LOADED;
            if (String(message.author.id) !== context.selfId) return "You can only add files to your own messages.";
            if (![DEFAULT, REPLY].includes(message.type) || message.flags & IS_VOICE_MESSAGE) return "This kind of message cannot get more files.";

            const room = MAX_FILES - message.attachments.length;
            if (files.length > room) return room > 0 ? `This message only has room for ${room} more file${room > 1 ? "s" : ""}.` : "This message is full.";
            const isAnonymous = context.engine.plugins().some(({ name, running }) => name === "AnonymiseFileNames" && running);
            const reply = await context.rest("PATCH", `/channels/${channelId}/messages/${replyTo}`, { attachments: [...message.attachments, ...isAnonymous ? files.map(anonymous) : files] });
            return refusalOf(reply) ?? `Added ${files.length} file${files.length > 1 ? "s" : ""}.`;
        }
    }]
});
