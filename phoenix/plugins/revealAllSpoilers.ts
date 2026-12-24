/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { copyTerm } from "../engine/etf.ts";
import { definePhoenixPlugin } from "../engine/types.ts";
import { isOwn, loadMessage, NOT_LOADED, recentMessages } from "./shared/messages.ts";

const IS_SPOILER = 1 << 3;
const TEXTS = ["content", "description", "value"];

const recent = recentMessages(100);

const revealText = (text: string) => text.replace(/```[^]*?```|`[^`\n]+`|\|\|([^]+?)\|\|/g, (all, hidden?: string) => hidden ?? all);

/** Uncovers a message with its embeds, its components and what it forwards. Returns whether anything was covered. */
function reveal(value: any): boolean {
    if (value === null || typeof value !== "object" || ArrayBuffer.isView(value)) return false;
    let isChanged = false;
    function set(key: string, next: unknown) {
        if (value[key] === next) return;
        value[key] = next;
        isChanged = true;
    }
    for (const [key, item] of Object.entries(value)) {
        // It can be the user's own
        if (key === "referenced_message") continue;
        if (typeof item === "string" && TEXTS.includes(key)) set(key, revealText(item));
        else if (reveal(item)) isChanged = true;
    }
    if (value.spoiler === true) set("spoiler", false);
    if (typeof value.filename === "string") {
        set("filename", value.filename.replace(/^SPOILER_/, ""));
        if (value.flags) set("flags", value.flags & ~IS_SPOILER);
    }
    return isChanged;
}

export default definePhoenixPlugin({
    name: "RevealAllSpoilers",
    description: "Reply with .reveal to reveal all spoilers in a message, or send .revealall for the newest 100 messages you loaded in this channel. They are covered again when the channel is loaded again. In Vencord you Ctrl-click a spoiler",
    authors: ["n3k4a-Edu", "whqwert"],
    vencord: "RevealAllSpoilers",
    dispatches: recent.dispatches,
    responses: recent.responses,
    onDispatch: recent.onDispatch,
    onResponse: recent.onResponse,
    commands: [
        {
            name: "reveal",
            description: "Reveals all spoilers in a message",
            needsReply: true,
            async run(_args, context, { channelId, replyTo }) {
                const message = recent.get(context, channelId, replyTo!) ?? await loadMessage(context, channelId, replyTo!);
                if (!message) return NOT_LOADED;
                const copy = copyTerm(message);
                if (!reveal(copy)) return "This message has no spoilers.";
                // Editing starts from what is shown, which would take the spoilers out for everybody
                if (isOwn(message, context)) return copy.content || "Your own files stay covered. Click them to see them.";
                context.dispatch("MESSAGE_UPDATE", copy);
                return "Its spoilers are revealed.";
            }
        },
        {
            name: "revealall",
            description: "Reveals all spoilers in this channel, except in your own messages",
            run(_args, context, { channelId }) {
                const changed = recent.in(context, channelId).filter(message => !isOwn(message, context)).map(copyTerm).filter(reveal);
                for (const message of changed) context.dispatch("MESSAGE_UPDATE", message);
                return changed.length ? `Revealed the spoilers in ${changed.length} message${changed.length > 1 ? "s" : ""}.` : "There are no spoilers in the messages you loaded.";
            }
        }
    ]
});
