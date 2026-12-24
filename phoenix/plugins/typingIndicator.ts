/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin } from "../engine/types.ts";
import { perAccount } from "./_shared.ts";
import { notificationSettings } from "./shared/notifications.ts";
import { openedChannel } from "./shared/opened.ts";

/** Discord sends the event again while someone goes on typing. */
const TYPING_MS = 10_000;
const BLOCKED = 2;
const THREADS = [10, 11, 12];
const MARK = " ✏️";
const EDITED_CHANNEL = /^PATCH \/channels\/\d+$/;
const NEW_CHANNEL = /^POST \/guilds\/\d+\/channels$/;
/** In most channels a space becomes a hyphen. */
const MARKS = /[\s-]*✏\uFE0F?/gu, LAST_MARK = /[\s-]*✏\uFE0F?$/u;

const accounts = perAccount(() => ({
    /** Who types, by channel, with a function that cancels their time. */
    typing: new Map<string, Map<string, () => void>>(),
    /** Channels that have the mark now. */
    marked: new Set<string>(),
    /** The newest message of each channel, as the channel in the cache only has the one from the sign-in. */
    lastMessages: new Map<string, string>(),
    usesBigints: false
}));

const notifications = notificationSettings();
const opened = openedChannel((_, context) => update(context));

function isShown(channelId: string, context: Context<any>) {
    const { settings, cache } = context, guildId = cache.channels.get(channelId)?.guild_id;
    if (!guildId || !settings.includeMutedChannels && notifications.isChannelMuted(context, guildId, channelId)) return false;
    if (!settings.includeCurrentChannel && opened.current(context)?.channelId === channelId) return false;
    return [...accounts(context).typing.get(channelId)?.keys() ?? []].some(userId => {
        const relationship = cache.relationships.get(userId);
        return (settings.includeBlockedUsers || relationship?.type !== BLOCKED) && (settings.includeIgnoredUsers || !relationship?.user_ignored);
    });
}

/** Gives every channel the name it should have now. */
function update(context: Context<any>, isOn = true) {
    const { typing, marked, lastMessages, usesBigints } = accounts(context);
    for (const channelId of new Set([...typing.keys(), ...marked])) {
        const channel = context.cache.channels.get(channelId), isMarked = isOn && isShown(channelId, context);
        if (!channel || isMarked === marked.has(channelId)) continue;
        if (isMarked) marked.add(channelId);
        else marked.delete(channelId);
        context.dispatch(THREADS.includes(channel.type) ? "THREAD_UPDATE" : "CHANNEL_UPDATE", {
            ...channel,
            name: channel.name + (isMarked ? MARK : ""),
            last_message_id: lastMessages.get(channelId) ?? channel.last_message_id ?? null,
            // The only ids that do not get their form from the engine
            ...channel.applied_tags && usesBigints && { applied_tags: channel.applied_tags.map(BigInt) }
        });
    }
}

function stopTyping(channelId: string, userId: string, context: Context<any>) {
    const { typing } = accounts(context), users = typing.get(channelId), cancel = users?.get(userId);
    if (!cancel) return;
    cancel();
    users!.delete(userId);
    if (!users!.size) typing.delete(channelId);
    update(context);
}

export default definePhoenixPlugin({
    name: "TypingIndicator",
    description: "Adds an indicator if someone is typing on a channel. It is a pencil behind the channel's name instead of dots and avatars, and it does not say who is typing. Discord only tells this for servers that you opened",
    authors: ["n3k4a-Edu", "Nuckyz", "fawn", "Sqaaakoi"],
    vencord: "TypingIndicator",
    settings: {
        includeCurrentChannel: { type: "boolean", description: "Whether to show the typing indicator for the currently selected channel", default: true },
        includeMutedChannels: { type: "boolean", description: "Whether to show the typing indicator for muted channels.", default: false },
        includeIgnoredUsers: { type: "boolean", description: "Whether to show the typing indicator for ignored users.", default: false },
        includeBlockedUsers: { type: "boolean", description: "Whether to show the typing indicator for blocked users.", default: false }
    },
    needsCache: true,
    dispatches: [...notifications.dispatches, "TYPING_START", "MESSAGE_CREATE", "PASSIVE_UPDATE_V2", "CHANNEL_UPDATE", "THREAD_UPDATE", "CHANNEL_DELETE", "THREAD_DELETE"],
    sends: opened.hooks.sends,
    requests: new RegExp(`${opened.hooks.requests.source}|${EDITED_CHANNEL.source}|${NEW_CHANNEL.source}`),

    stop: context => update(context, false),
    onSettingsChange: context => update(context),
    onSend: opened.hooks.onSend,

    onRequest(request, context) {
        const { method, route, body } = request, call = `${method} ${route}`, { channels } = context.cache, id = route.split("/")[2];
        const isNew = NEW_CHANNEL.test(call);
        if (!isNew && !EDITED_CHANNEL.test(call)) return opened.hooks.onRequest(request, context);
        if (typeof body?.name !== "string") return;
        const name = body.name.replace(LAST_MARK, ""), count = (text = "") => text.split("✏").length;
        // A copy of a channel and a channel's settings begin with the name that was shown
        if (isNew) {
            if ([...channels.values()].some(channel => channel.guild_id === id && channel.name === name)) body.name = name;
            return;
        }
        const own = channels.get(id)?.name;
        if (!own?.includes("✏")) body.name = body.name.replace(MARKS, "");
        else if (count(body.name) > count(own)) body.name = name;
    },

    onDispatch(frame, context) {
        const { t, d } = frame, account = accounts(context), { typing, marked, lastMessages } = account;
        notifications.onDispatch(frame, context);
        switch (t) {
            case "TYPING_START": {
                const channelId = String(d.channel_id), userId = String(d.user_id), users = typing.get(channelId) ?? new Map<string, () => void>();
                if (userId === context.selfId || !context.cache.channels.get(channelId)?.guild_id) return;
                account.usesBigints = typeof d.channel_id === "bigint";
                users.get(userId)?.();
                typing.set(channelId, users.set(userId, context.after(TYPING_MS, () => stopTyping(channelId, userId, context))));
                return void update(context);
            }
            case "MESSAGE_CREATE":
                lastMessages.set(String(d.channel_id), String(d.id));
                return void stopTyping(String(d.channel_id), String(d.author?.id), context);
            case "PASSIVE_UPDATE_V2":
                for (const { id, last_message_id } of d.updated_channels ?? []) if (last_message_id) lastMessages.set(String(id), String(last_message_id));
                break;
            case "CHANNEL_UPDATE":
            case "THREAD_UPDATE":
                if (marked.has(String(d.id)) && typeof d.name === "string") d.name += MARK;
                break;
            case "CHANNEL_DELETE":
            case "THREAD_DELETE":
                typing.get(String(d.id))?.forEach(cancel => cancel());
                typing.delete(String(d.id));
                marked.delete(String(d.id));
                break;
            case "USER_GUILD_SETTINGS_UPDATE": update(context);
        }
    }
});
