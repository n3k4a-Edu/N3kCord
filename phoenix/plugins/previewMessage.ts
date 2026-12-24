/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { Item } from "../engine/cache.ts";
import { definePhoenixPlugin } from "../engine/types.ts";
import { loadMessage } from "./shared/messages.ts";
import { system } from "./shared/system.ts";

const REPLY = 19;

/** The user as others see them, without their email address and phone number. */
const publicUser = ({ id, username, global_name, discriminator, avatar, avatar_decoration_data, public_flags, primary_guild }: Item) =>
    ({ id, username, global_name, discriminator, avatar, avatar_decoration_data, public_flags, primary_guild });

export default definePhoenixPlugin({
    name: "PreviewMessage",
    description: "Put .preview before your message to see how it looks. Only you see it, and you have to send it again without .preview. Files are only listed by their names, as they cannot be shown before they are sent. Vencord has a button for this",
    authors: ["n3k4a-Edu", "Syncxv"],
    vencord: "PreviewMessage",
    settings: {
        copyText: { type: "boolean", description: "Also copy the text, so that you can paste it again to send it", default: true }
    },
    needsCache: true,
    commands: [{
        name: "preview",
        description: "Shows your message only to you",
        options: "<text>",
        async run(_args, context, { channelId, text, replyTo, body }) {
            const names = body.attachments?.map(({ filename }: any) => `\`${filename}\``) ?? [];
            if (!text && !names.length || !context.cache.me) return false;
            const isCopied = text && context.settings.copyText;
            if (isCopied) await system.copy(text);
            const notes = [names.length && `Files: ${names.join(", ")}`, `This is only a preview.${isCopied ? " The text is copied." : ""}`].filter(Boolean);
            return {
                content: [text, ...notes.map(note => `-# ${note}`)].filter(Boolean).join("\n"),
                author: publicUser(context.cache.me),
                ...replyTo && { type: REPLY, message_reference: body.message_reference, referenced_message: await loadMessage(context, channelId, replyTo) ?? undefined }
            };
        }
    }]
});
