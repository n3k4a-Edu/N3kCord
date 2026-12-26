/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin } from "../engine/types.ts";
import { perAccount } from "./_shared.ts";
import { coverAgain, listedMessages, MESSAGE_LISTS, originalOf, withBigintIds } from "./shared/messages.ts";
import { idList, remember } from "./shared/state.ts";

const EPHEMERAL = 1 << 6;
const LIMIT = 3000;

/**
 * `message` is as the other plugins made it, and `content` and `attachments` are as Discord sent them. Message text stays in
 * memory and is forgotten when the plugin stops.
 */
interface Entry { message: any; content?: string; attachments?: any[]; history: string[]; }

function entryOf(message: any): Entry {
    const { content, attachments } = originalOf(message);
    return { message: { ...message }, content, attachments, history: [] };
}

/** The category of a channel or the channel of a thread. Ids are the same for every account. */
const parents = new Map<string, string>();

function learnParents(channels: any) {
    if (!Array.isArray(channels)) return;
    for (const { id, parent_id } of channels) {
        if (parent_id != null) parents.set(String(id), String(parent_id));
        else parents.delete(String(id));
    }
}

const logOf = perAccount(() => new Map<string, Entry>());

// A code block cannot be small, and one that is cut open would swallow the text below it.
const small = (text: string, note: string) => text.replaceAll("```", "").split("\n").filter(line => line.trim()).map(line => `-# ${line}`).join("\n") + ` (${note})`;

export default definePhoenixPlugin({
    name: "MessageLogger",
    description: "Temporarily logs deleted and edited messages, out of the newest 3000 it saw. Deleted messages stay with a note below them",
    authors: ["rushii", "V", "AutumnVN", "Nickyux", "Kyuuhachi", "sadan", "f3tch"],
    vencord: "MessageLogger",
    settings: {
        logDeletes: { type: "boolean", description: "Whether to log deleted messages", default: true },
        logEdits: { type: "boolean", description: "Whether to log edited messages. Your own only show it once they are deleted", default: true },
        logDeletedAttachments: { type: "boolean", description: "Whether to log deleted attachments", default: true },
        ignoreBots: { type: "boolean", description: "Whether to ignore messages by bots", default: true },
        ignoreSelf: { type: "boolean", description: "Whether to ignore messages by yourself", default: false },
        ignoreUsers: { type: "string", description: "Comma-separated list of user IDs to ignore", default: "" },
        ignoreChannels: { type: "string", description: "Comma-separated list of channel IDs to ignore. A category or the channel of a thread works too", default: "" },
        ignoreGuilds: { type: "string", description: "Comma-separated list of guild IDs to ignore", default: "" }
    },
    dispatches: [
        "MESSAGE_CREATE", "MESSAGE_UPDATE", "MESSAGE_DELETE", "MESSAGE_DELETE_BULK",
        // Which category or channel a channel is in
        "READY", "GUILD_CREATE", "CHANNEL_CREATE", "CHANNEL_UPDATE", "THREAD_CREATE", "THREAD_LIST_SYNC"
    ],
    responses: MESSAGE_LISTS,

    onDispatch(frame, context) {
        const log = logOf(context), { t, d } = frame;
        switch (t) {
            case "READY":
            case "GUILD_CREATE":
            case "THREAD_LIST_SYNC":
                for (const guild of t === "READY" ? d.guilds ?? [] : [d]) {
                    learnParents(guild.channels);
                    learnParents(guild.threads);
                }
                break;
            case "CHANNEL_CREATE":
            case "CHANNEL_UPDATE":
            case "THREAD_CREATE":
                learnParents([d]);
                break;
            case "MESSAGE_CREATE": {
                // A new message with the nonce of an older one takes its place, which would hide it without deleting it.
                const replaced = d.nonce && log.get(String(d.nonce));
                if (replaced && String(d.author.id) !== context.selfId) delete d.nonce;
                remember(log, String(d.id), entryOf(d), LIMIT);
                break;
            }
            case "MESSAGE_UPDATE":
                update(log, d, context);
                break;
            case "MESSAGE_DELETE": {
                const kept = keep(log, d.id, d, context);
                if (!kept) break;
                frame.t = "MESSAGE_UPDATE";
                frame.d = kept;
                break;
            }
            case "MESSAGE_DELETE_BULK": {
                d.ids = d.ids.filter((id: unknown) => {
                    const kept = keep(log, id, d, context);
                    if (kept) context.dispatch("MESSAGE_UPDATE", kept);
                    return !kept;
                });
                if (!d.ids.length) return false;
            }
        }
    },

    onResponse({ body }, context) {
        const log = logOf(context);
        for (const message of listedMessages(body)) update(log, message, context);
    },

    stop(context) {
        logOf(context).clear();
    }
});

type Options = Context<any>;

function isIgnored(message: any, guild: unknown, context: Options) {
    const { ignoreBots, ignoreSelf, ignoreUsers, ignoreChannels, ignoreGuilds } = context.settings as any;
    const author = String(message.author?.id), channel = String(message.channel_id), channels = idList(ignoreChannels);
    return ignoreBots && message.author?.bot
        || ignoreSelf && author === context.selfId
        || idList(ignoreUsers).has(author)
        || channels.has(channel) || channels.has(parents.get(channel)!)
        || idList(ignoreGuilds).has(String(guild));
}

/** Takes in a new version of a message and adds the earlier ones to what the client will show. */
function update(log: Map<string, Entry>, next: any, context: Options) {
    const id = String(next.id), entry = log.get(id);
    if (!entry) {
        if (next.author) remember(log, id, entryOf(next), LIMIT);
        return;
    }

    const { message, history } = entry, options = context.settings as any;
    const original = { ...message, ...next }, before = { ...entry }, sent = originalOf(next);
    entry.content = sent.content ?? before.content;
    entry.attachments = sent.attachments ?? before.attachments;
    if (original.flags & EPHEMERAL || isIgnored(original, original.guild_id, context)) {
        entry.message = original;
        return;
    }

    // The client edits your own messages from what it shows, so nothing may be added to them until they are deleted
    const isOwn = String(original.author?.id) === context.selfId;
    if (options.logEdits && before.content && entry.content !== before.content) history.push(before.content);
    if (options.logEdits && options.logDeletedAttachments && next.attachments) {
        const files = entry.attachments ?? [], missing = before.attachments?.filter(old => !files.some(file => String(file.id) === String(old.id))) ?? [];
        if (missing.length) {
            entry.attachments = [...files, ...missing];
            original.attachments = [...next.attachments, ...missing];
            if (!isOwn) next.attachments = original.attachments;
        }
    }
    entry.message = original;

    if (history.length && typeof next.content === "string" && !isOwn) next.content = withHistory(history, next.content);
}

const withHistory = (history: string[], content: string) => [...history.map(text => small(text, "edited")), content].join("\n");

/** The update that marks a message as deleted, or undefined when it should disappear. */
function keep(log: Map<string, Entry>, id: unknown, event: any, context: Options) {
    const entry = log.get(String(id));
    if (!entry || !(context.settings as any).logDeletes) return;
    const { message, history } = entry;
    if (message.flags & EPHEMERAL || isIgnored(message, event.guild_id, context)) return;

    const content = [withHistory(history, message.content ?? ""), "-# (deleted)"].filter(Boolean).join("\n");
    const kept = { ...message, content, ...event.guild_id && { guild_id: event.guild_id } };
    // It may have been hidden after it was logged
    coverAgain(context, kept);
    return typeof id === "bigint" ? withBigintIds(kept) : kept;
}
