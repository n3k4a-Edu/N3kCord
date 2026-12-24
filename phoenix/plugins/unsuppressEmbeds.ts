/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { refusalOf } from "./_shared.ts";
import { loadMessage, NOT_LOADED } from "./shared/messages.ts";

const EMBED_SUPPRESSED = 1 << 2;

export default definePhoenixPlugin({
    name: "UnsuppressEmbeds",
    description: "Reply to a message with .embeds to show its embeds again after they were removed, or to remove them. This changes it for everybody. You need the Manage Messages permission for messages of others",
    authors: ["n3k4a-Edu", "rad", "HypedDomi"],
    vencord: "UnsuppressEmbeds",
    commands: [{
        name: "embeds",
        description: "Shows the embeds of a message again, or removes them, for everybody",
        needsReply: true,
        async run(_args, context, { channelId, replyTo }) {
            const message = await loadMessage(context, channelId, replyTo!);
            if (!message) return NOT_LOADED;
            const isSuppressed = (message.flags & EMBED_SUPPRESSED) !== 0;
            if (!isSuppressed && !message.embeds.length && !message.message_snapshots?.some((snapshot: any) => snapshot.message.embeds?.length)) return "This message has no embeds.";
            const reply = await context.rest("PATCH", `/channels/${channelId}/messages/${replyTo}`, { flags: message.flags ^ EMBED_SUPPRESSED });
            return refusalOf(reply) ?? (isSuppressed ? "Everybody sees its embeds again." : "Its embeds are gone for everybody. Use `.embeds` on it again to bring them back.");
        }
    }]
});
