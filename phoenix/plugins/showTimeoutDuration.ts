/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin } from "../engine/types.ts";
import { perAccount } from "./_shared.ts";
import { addNote, isOwn, listedMessages, MESSAGE_LISTS, recentMessages } from "./shared/messages.ts";
import { can } from "./shared/roles.ts";

/** How many shown messages of someone change when their timeout does. */
const LIMIT = 10;

const recent = recentMessages();
/** Shown timeouts by "server/user": when each ends, and what stops the wait for it. */
const timeoutsOf = perAccount(() => new Map<string, { end: number; cancel(): void; }>());

function endOf(context: Context<any>, guildId: string, userId: string) {
    // Discord shows timeouts only to those who can give them
    const until = can(context, "MODERATE_MEMBERS", guildId) && context.cache.member(guildId, userId)?.communication_disabled_until;
    const end = until ? Date.parse(until) : 0;
    return end > Date.now() ? end : null;
}

/** Follows the end of a timeout. Returns whether it is another one than before. */
function follow(context: Context<any>, guildId: string, userId: string, end: number | null) {
    const timeouts = timeoutsOf(context), key = `${guildId}/${userId}`, known = timeouts.get(key);
    if ((known?.end ?? null) === end) return false;
    known?.cancel();
    timeouts.delete(key);
    if (end !== null) timeouts.set(key, {
        end,
        cancel: context.after(end - Date.now(), () => {
            timeouts.delete(key);
            refresh(context, guildId, userId);
        })
    });
    return true;
}

function mark(message: any, context: Context<any>) {
    const guildId = message.guild_id ?? context.cache.channels.get(String(message.channel_id))?.guild_id;
    if (!guildId || message.webhook_id || typeof message.content !== "string" || isOwn(message, context)) return;
    const userId = String(message.author.id), end = endOf(context, String(guildId), userId);
    if (end === null) return;
    follow(context, String(guildId), userId, end);
    addNote(message, `timeout ends <t:${Math.floor(end / 1000)}:R>`);
}

/** Shows someone's messages again after their timeout began or ended. */
function refresh(context: Context<any>, guildId: string, userId: string) {
    const channels = recent.channels(context).filter(id => context.cache.channels.get(id)?.guild_id === guildId);
    for (const channel of channels) {
        for (const message of recent.in(context, channel).filter(({ author }) => String(author?.id) === userId).slice(-LIMIT)) {
            const copy = { ...message };
            mark(copy, context);
            context.dispatch("MESSAGE_UPDATE", copy);
        }
    }
}

export default definePhoenixPlugin({
    name: "ShowTimeoutDuration",
    description: "Shows how much longer a user's timeout will last, in small text below their messages. Like Discord's timeout icon, only in servers where you can time out members",
    authors: ["n3k4a-Edu", "V", "Sqaaakoi"],
    vencord: "ShowTimeoutDuration",
    needsCache: true,
    dispatches: [...recent.dispatches, "GUILD_MEMBER_UPDATE"],
    responses: MESSAGE_LISTS,

    onDispatch(frame, context) {
        const { t, d } = frame;
        if (t === "GUILD_MEMBER_UPDATE") {
            const guildId = String(d.guild_id), userId = String(d.user.id);
            if (userId !== context.selfId && follow(context, guildId, userId, endOf(context, guildId, userId))) refresh(context, guildId, userId);
            return;
        }
        // Before the note, so that it can be taken away
        recent.onDispatch(frame, context);
        if (t === "MESSAGE_CREATE" || t === "MESSAGE_UPDATE") mark(d, context);
    },

    onResponse(response, context) {
        recent.onResponse(response, context);
        for (const message of listedMessages(response.body)) mark(message, context);
    }
});
