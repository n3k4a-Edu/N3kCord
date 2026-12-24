/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { idToTime } from "./_shared.ts";
import { shownMessages } from "./shared/messages.ts";

/** For a message without text, where Discord would say to click it. */
const MEDIA = "*Click to see attachment*";

const secondsOf = (id: unknown) => Math.floor(idToTime(String(id)) / 1000);

export default definePhoenixPlugin({
    name: "ReplyTimestamp",
    description: "Shows a timestamp on replied-message previews",
    authors: ["n3k4a-Edu", "Kyuuhachi"],
    vencord: "ReplyTimestamp",
    ...shownMessages(message => {
        const original = message.referenced_message;
        if (!original?.id) return;
        const hasMedia = ["attachments", "embeds", "sticker_items"].some(key => original[key]?.length);
        // Someone who joined, for example
        if (!original.content && !hasMedia) return;
        const isSameDay = new Date(idToTime(String(original.id))).toDateString() === new Date(idToTime(String(message.id))).toDateString();
        message.referenced_message = { ...original, content: `<t:${secondsOf(original.id)}:${isSameDay ? "t" : "f"}> ${original.content || MEDIA}` };
    }),
    // In case the client edits one of the user's own from what it got with a reply
    requests: /^PATCH \/channels\/\d+\/messages\/\d+$/,
    onRequest({ route, body }) {
        if (typeof body?.content !== "string") return;
        const [time, ...words] = body.content.split(" ");
        if (time.startsWith(`<t:${secondsOf(route.split("/")[4])}:`)) body.content = words.join(" ").replace(MEDIA, "");
    }
});
