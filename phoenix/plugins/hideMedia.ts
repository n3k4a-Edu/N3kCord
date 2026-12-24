/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin } from "../engine/types.ts";
import { addNote, covers, isOwn, keepOriginal, loadMessage, MESSAGE_LISTS, NOT_LOADED, showLoaded, shownMessages, withForwards } from "./shared/messages.ts";

const MEDIA = ["attachments", "embeds", "sticker_items", "components"];
const HAS_ONLY_COMPONENTS = 1 << 15;
const NOTE = "Media hidden";
const LIMIT = 500;

const hasMedia = (part: any) => MEDIA.some(key => part[key]?.length);
const hiddenIn = ({ store }: Context<any>): string[] => store.get("hidden") ?? [];

function hide(message: any, context: Context<any>) {
    for (const part of withForwards(message)) {
        if (!hasMedia(part)) continue;
        keepOriginal(part);
        for (const key of MEDIA) if (part[key]) part[key] = [];
        // Its text would not be shown
        if (part.flags) part.flags &= ~HAS_ONLY_COMPONENTS;
        // Editing starts from the text that is shown, so the user's own messages only say it when they have none
        if (typeof part.content === "string" && (part !== message || !part.content || !isOwn(message, context))) addNote(part, NOTE);
    }
}

function hideKnown(message: any, context: Context<any>) {
    if (hiddenIn(context).includes(String(message.id))) hide(message, context);
}

export default definePhoenixPlugin({
    name: "HideMedia",
    description: "Reply to a message with .hidemedia to hide its attachments, embeds and stickers, and again to show them. The newest 500 stay hidden after a restart. Vencord has a button for this on each message",
    authors: ["n3k4a-Edu", "V", "c0nnorgg"],
    vencord: "HideMedia",
    ...shownMessages(hideKnown),
    start: context => void covers.set(context, message => hideKnown(message, context)),
    stop: context => void covers.delete(context),
    // Also what the client gets back when it edits one
    responses: new RegExp(`${MESSAGE_LISTS.source}|^PATCH /channels/\\d+/messages/\\d+$`),
    requests: /^PATCH \/channels\/\d+\/messages\/\d+$/,

    onRequest({ route, body }, context) {
        if (!body || !hiddenIn(context).includes(route.split("/")[4])) return;
        // The client believes that there are none, and Discord would delete them
        delete body.attachments;
        if (typeof body.content === "string") body.content = body.content.split("\n").filter((line: string) => line !== `-# ${NOTE}`).join("\n");
    },

    commands: [{
        name: "hidemedia",
        description: "Hides the attachments, embeds and stickers of a message, or shows them again",
        needsReply: true,
        async run(_args, context, { channelId, replyTo }) {
            const id = replyTo!, message = await loadMessage(context, channelId, id);
            if (!message) return NOT_LOADED;
            const hidden = hiddenIn(context), isHidden = hidden.includes(id);
            if (!isHidden && !withForwards(message).some(hasMedia)) return "This message has no media.";
            context.store.set("hidden", isHidden ? hidden.filter(other => other !== id) : [...hidden, id].slice(-LIMIT));
            showLoaded(context, message);
            return isHidden ? "The media is shown again." : "The media is hidden. Use `.hidemedia` on the message again to show it.";
        }
    }]
});
