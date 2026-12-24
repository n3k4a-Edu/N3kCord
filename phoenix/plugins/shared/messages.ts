/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { copyTerm, withBigintIds } from "../../engine/etf.ts";
import type { Context, Frame, RestRequest, RestResponse } from "../../engine/types.ts";
import { get, perAccount } from "../_shared.ts";
import { remember } from "./state.ts";

/** Requests that send a new message, including the first one of a forum post. */
export const NEW_MESSAGE = /^POST \/channels\/\d+\/(?:messages|threads)$/;
/** Requests that send or edit a message. */
export const NEW_OR_EDITED_MESSAGE = /^(?:POST \/channels\/\d+\/(?:messages|threads)|PATCH \/channels\/\d+\/messages\/\d+)$/;
/** Responses that contain messages for the client to show. */
export const MESSAGE_LISTS = /^GET \/(?:channels\/\d+\/(?:pins|messages(?:\/pins|\/search|\/\d+)?)|guilds\/\d+\/messages\/search|users\/@me\/mentions)$/;
const CHANNEL_HISTORY = /^\/channels\/(\d+)\/messages$/;

/** The message inside a request that matches one of the patterns above, or null when it is not JSON. */
export function outgoingMessage({ route, body }: RestRequest): any {
    const message = route.endsWith("/threads") ? body?.message : body;
    return message && typeof message === "object" && !ArrayBuffer.isView(message) ? message : null;
}

/** Changes the text of a message that is about to be sent. */
export function changeText(request: RestRequest, change: (text: string) => string) {
    const message = outgoingMessage(request);
    if (typeof message?.content === "string" && message.content) message.content = change(message.content);
}

/** The messages in a response, without the ones they reply to. */
export function listedMessages(body: any): any[] {
    if (Array.isArray(body)) return body.filter(message => message?.id);
    if (Array.isArray(body?.messages)) return body.messages.flat();
    if (Array.isArray(body?.items)) return body.items.map((item: any) => item.message).filter(Boolean);
    return body?.id ? [body] : [];
}

/** What a message forwards. */
const forwardsIn = (message: any): any[] => message.message_snapshots?.map((snapshot: any) => snapshot.message) ?? [];

/** A message and what it forwards. */
export const withForwards = (message: any): any[] => [message, ...forwardsIn(message)];

/** Everything in a message that is drawn like one: itself, the message it replies to and the ones it forwards. */
export const drawnParts = (message: any): any[] => [message, message.referenced_message, ...forwardsIn(message)].filter(Boolean);

export { withBigintIds };

/** Calls `change` for every message that the client is about to show, with the ones it replies to or forwards inside. */
export const shownMessages = (change: (message: any, context: Context<any>) => void) => ({
    dispatches: ["MESSAGE_CREATE", "MESSAGE_UPDATE"],
    responses: MESSAGE_LISTS,
    onDispatch: ({ d }: Frame, context: Context<any>) => change(d, context),
    onResponse({ body }: RestResponse, context: Context<any>) {
        for (const message of listedMessages(body)) change(message, context);
    }
});

/**
 * Whether a message is the user's own. The client edits those from what it shows, so neither their text nor their
 * attachments may be changed. An update without an author counts as own, because it does not say, and so does every
 * message before the account is known.
 */
export const isOwn = (message: any, { selfId }: Context<any>) => selfId === null || message.author?.id == null || String(message.author.id) === selfId;

interface Original { content?: string; attachments?: any[]; }
const originals = new WeakMap<object, Original>();

/** Has to run before a plugin changes the text of a message or takes files out of it, so that MessageLogger does not take that for an edit. */
export function keepOriginal(message: any) {
    if (!originals.has(message)) originals.set(message, { content: message.content, attachments: message.attachments });
}
/** The text and files of a message as Discord sent them. */
export const originalOf = (message: any): Original => originals.get(message) ?? message;

/** A message and what it forwards, without the user's own, as editing sends its attachments back. */
export const changeableParts = (message: any, context: Context<any>): any[] => isOwn(message, context) ? forwardsIn(message) : withForwards(message);

/** Adds small text below a message that is shown. */
export function addNote(message: any, note: string) {
    keepOriginal(message);
    const text: string = message.content ?? "";
    // One in an open code block would be code
    const isOpen = (text.match(/```/g)?.length ?? 0) % 2;
    message.content = [text + (isOpen ? "\n```" : ""), ...note.split("\n").map(line => `-# ${line}`)].filter(Boolean).join("\n");
}

/** For a command, when `loadMessage` gives null. */
export const NOT_LOADED = "That message could not be loaded. Try again in a few seconds.";

/** One message as Discord has it now, with fresh links to its files. Null when it is gone or cannot be read. */
export async function loadMessage(context: Context<any>, channelId: string, id: string): Promise<any> {
    // Only bots may ask for a single one
    const found = await get(context, `/channels/${channelId}/messages?limit=1&around=${id}`);
    return Array.isArray(found) ? found.find(message => String(message.id) === id) ?? null : null;
}

/** What `coverAgain` does to a message, by the plugin that needs it. For covers, which must not go when a message is shown again. */
export const covers = new Map<Context<any>, (message: any) => void>();

/** Covers what has to stay covered in a message that a plugin shows again. */
export function coverAgain(context: Context<any>, message: any) {
    // Not with those of another engine, of which tests have several
    for (const [other, cover] of covers) if (other.engine.about === context.engine.about) cover(message);
}

/** Shows a message from `loadMessage`, which no other plugin has seen. */
export function showLoaded(context: Context<any>, message: any) {
    coverAgain(context, message);
    context.dispatch("MESSAGE_UPDATE", message);
}

/** Remembers the newest messages of every channel that the client opened, as the plugin saw them. They stay in memory only. */
export function recentMessages(limit = 50) {
    const channelsOf = perAccount(() => new Map<string, Map<string, any>>());
    const add = (messages: Map<string, any>, message: any) => {
        messages.set(String(message.id), copyTerm(message));
        while (messages.size > limit) {
            const oldest = [...messages.keys()].reduce((a, b) => BigInt(a) < BigInt(b) ? a : b);
            messages.delete(oldest);
        }
    };
    return {
        dispatches: ["MESSAGE_CREATE", "MESSAGE_UPDATE", "MESSAGE_DELETE", "MESSAGE_DELETE_BULK"],
        responses: /^GET \/channels\/\d+\/messages$/,
        onDispatch({ t, d }: Frame, context: Context<any>) {
            const messages = channelsOf(context).get(String(d?.channel_id));
            if (!messages) return;
            const known = messages.get(String(d.id));
            if (t === "MESSAGE_CREATE") add(messages, d);
            else if (t === "MESSAGE_UPDATE" && known) messages.set(String(d.id), { ...known, ...copyTerm(d) });
            else if (t === "MESSAGE_DELETE") messages.delete(String(d.id));
            else if (t === "MESSAGE_DELETE_BULK") for (const id of d.ids) messages.delete(String(id));
        },
        onResponse({ route, body, status }: RestResponse, context: Context<any>) {
            const channel = CHANNEL_HISTORY.exec(route)?.[1];
            if (!channel || status !== 200) return;
            const channels = channelsOf(context), messages = channels.get(channel) ?? new Map<string, any>();
            remember(channels, channel, messages, 50);
            for (const message of listedMessages(body)) add(messages, message);
        },
        /** Oldest first. Empty when the client did not open the channel. */
        in: (context: Context<any>, channelId: string): any[] =>
            [...channelsOf(context).get(channelId)?.values() ?? []].sort((a, b) => BigInt(a.id) < BigInt(b.id) ? -1 : 1),
        get: (context: Context<any>, channelId: string, id: string): any => channelsOf(context).get(channelId)?.get(id),
        /** Every channel that messages are remembered of. */
        channels: (context: Context<any>) => [...channelsOf(context).keys()]
    };
}

/** How many of the channels that were opened last get live messages changed. */
const MAX_OPENED = 5;

interface Late { opened: Map<string, true>; waiting: Map<string, any>; bigints: boolean; }

/**
 * For plugins that look something up before they can change a message. Only messages in the channels that the client opened
 * last are looked at, since a lookup for every message of every server would be far more than Vencord does.
 *
 * `handle` changes the message at once from what it knows. If something is missing it returns a promise that says whether
 * the lookup found anything, and is called again then. `isLive` is for messages that others sent just now, and not for those
 * that the user opened.
 */
export function lateMessages(handle: (message: any, context: Context<any>, isLive: boolean) => Promise<boolean> | void) {
    const stateOf = perAccount<Late>(() => ({ opened: new Map(), waiting: new Map(), bigints: false }));

    function look(message: any, context: Context<any>, fromRest: boolean) {
        const state = stateOf(context), id = String(message.id);
        // A newer version replaces the one a running lookup would otherwise bring back.
        if (state.waiting.has(id)) state.waiting.set(id, message);
        const running = handle(message, context, !fromRest);
        if (!running) return;
        remember(state.waiting, id, message, 200);
        running.then(changed => {
            const latest = state.waiting.get(id);
            state.waiting.delete(id);
            if (!changed || !latest) return;
            // The answer is cached by now, so this applies it at once.
            handle(latest, context, !fromRest)?.catch(() => { });
            context.dispatch("MESSAGE_UPDATE", fromRest && state.bigints ? withBigintIds(latest) : latest);
        }, () => state.waiting.delete(id));
    }

    return {
        onDispatch({ t, d }: Frame, context: Context<any>) {
            const state = stateOf(context);
            if (t === "READY") return void (state.bigints = typeof d.user.id === "bigint");
            if (t === "MESSAGE_DELETE") return void state.waiting.delete(String(d.id));
            state.bigints = typeof d.id === "bigint";
            if (state.opened.has(String(d.channel_id)) && d.author) look(d, context, false);
        },
        onResponse({ route, body, status }: RestResponse, context: Context<any>) {
            const channel = CHANNEL_HISTORY.exec(route)?.[1];
            if (!channel || status !== 200) return;
            remember(stateOf(context).opened, channel, true, MAX_OPENED);
            for (const message of listedMessages(body)) look(message, context, true);
        }
    };
}
