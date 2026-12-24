/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { drawnParts, listedMessages, MESSAGE_LISTS } from "./shared/messages.ts";

function altText(link: string) {
    try {
        link = decodeURI(link);
    } catch { }

    const name = link
        .slice(link.lastIndexOf("/") + 1)
        .replace(/\?.*$/, "")
        .replace(/\d/g, "") // strip numbers
        .replace(/\.gif$/, "") // strip extension
        .split(/[,\-_ ]+/g)
        .slice(0, 20)
        .join(" ")
        .trim();
    return name ? `GIF - ${name.length > 300 ? name.slice(0, 300) + "..." : name}` : "GIF";
}

function describe(media: any, link: string) {
    if (media && (!media.description || media.description === "GIF")) media.description = altText(link);
}

function change(message: any, self: string | null) {
    for (const part of drawnParts(message)) {
        for (const embed of part.embeds ?? []) {
            if (embed.type !== "gifv" || !embed.url) continue;
            describe(embed.video, embed.url);
            describe(embed.thumbnail, embed.url);
        }
        // Editing a message sends its attachments back, which would save this as your own description.
        if (String(part.author?.id) === self) continue;
        for (const file of part.attachments ?? [])
            if (file.content_type === "image/gif") describe(file, file.filename);
    }
}

export default definePhoenixPlugin({
    name: "BetterGifAltText",
    description: "Change GIF alt text from simply being 'GIF' to containing the gif tags / filename",
    authors: ["V"],
    vencord: "BetterGifAltText",
    dispatches: ["MESSAGE_CREATE", "MESSAGE_UPDATE"],
    responses: MESSAGE_LISTS,

    onDispatch({ d }, context) {
        change(d, context.selfId);
    },
    onResponse({ body }, context) {
        for (const message of listedMessages(body)) change(message, context.selfId);
    }
});
