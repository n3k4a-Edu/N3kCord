/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// The idea is from Vencord Arabic, https://github.com/viciouscal/Vencord
import { type Context, definePhoenixPlugin, type OverlayItem } from "../engine/types.ts";
import { perAccount } from "./_shared.ts";
import { openedChannel } from "./shared/opened.ts";

/** Discord sends the event again while someone goes on typing. */
const TYPING_MS = 10_000;
const BLOCKED = 2;
const MAX_SHOWN = 3;

/** Who types, by channel and user, with a function that cancels their time. */
const typingOf = perAccount(() => new Map<string, { channelId: string; name: string; cancel(): void; }>());
const opened = openedChannel((_, context) => draw(context));

function draw(context: Context<any>) {
    const current = opened.current(context)?.channelId;
    const names = [...typingOf(context).values()].filter(({ channelId }) => channelId !== current).map(({ name }) => name);
    if (!names.length) return context.overlay.hide("typing");
    const more = names.length - MAX_SHOWN, lines = names.slice(0, MAX_SHOWN).map(name => `${name} is typing to you`);
    context.overlay.show({ id: "typing", place: context.settings.corner as OverlayItem["place"], text: [...lines, ...more > 0 ? [`and ${more} more`] : []].join("\n") });
}

function stopTyping(key: string, context: Context<any>) {
    const typing = typingOf(context);
    typing.get(key)?.cancel();
    if (typing.delete(key)) draw(context);
}

export default definePhoenixPlugin({
    name: "HomeTyping",
    description: "Shows who is typing in your direct messages, in a corner above Phoenix instead of on the home button. The chat that you opened last is left out",
    authors: ["n3k4a-Edu", "Samwich", "viciouscal"],
    vencord: "HomeTyping",
    settings: {
        corner: {
            type: "select", description: "Where it is shown", default: "top-right",
            options: ["top-left", "top-right", "bottom-left", "bottom-right"].map(value => ({ label: value.replace("-", " "), value }))
        }
    },
    needsCache: true,
    dispatches: ["TYPING_START", "MESSAGE_CREATE"],
    sends: opened.hooks.sends,
    requests: opened.hooks.requests,

    stop(context) {
        typingOf(context).clear();
        context.overlay.hide("typing");
    },
    onSettingsChange: draw,
    onSend: opened.hooks.onSend,
    onRequest: opened.hooks.onRequest,

    onDispatch({ t, d }, context) {
        const { cache } = context, channelId = String(d.channel_id), userId = String(t === "TYPING_START" ? d.user_id : d.author?.id), key = `${channelId}-${userId}`;
        if (t === "MESSAGE_CREATE") return stopTyping(key, context);

        const relationship = cache.relationships.get(userId), user = cache.users.get(userId);
        const channel = cache.channels.get(channelId), isRequest = channel?.is_message_request || channel?.is_spam;
        if (channel?.guild_id !== null || isRequest || !user || userId === context.selfId || relationship?.type === BLOCKED || relationship?.user_ignored) return;
        const typing = typingOf(context);
        typing.get(key)?.cancel();
        typing.set(key, { channelId, name: relationship?.nickname || user.global_name || user.username, cancel: context.after(TYPING_MS, () => stopTyping(key, context)) });
        draw(context);
    }
});
