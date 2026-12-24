/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { Context, Frame, RestRequest, RestResponse } from "../../engine/types.ts";
import { perAccount } from "../_shared.ts";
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

/** Everything in a message that is drawn like one: itself, the message it replies to and the ones it forwards. */
export function drawnParts(message: any): any[] {
    return [message, message.referenced_message, ...message.message_snapshots?.map((snapshot: any) => snapshot.message) ?? []].filter(Boolean);
}

/** Ids are bigints on an ETF connection and strings in REST. This converts a REST message for such a connection. */
export function withBigintIds(value: any, key = ""): any {
    if (typeof value === "string") return /(?:^|(?<!^custom)_)id$|^(?:mention_)?roles$/.test(key) && /^\d{15,20}$/.test(value) ? BigInt(value) : value;
    if (Array.isArray(value)) return value.map(item => withBigintIds(item, key));
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, withBigintIds(item, name)]));
    return value;
}

interface Late { opened: Set<string>; waiting: Map<string, any>; bigints: boolean; }

/**
 * For plugins that look something up before they can change a message. Only messages in channels that the client opened
 * are looked at, since a lookup for every message of every server would be far more than Vencord does.
 *
 * `handle` changes the message at once from what it knows. If something is missing it returns a promise that says whether
 * the lookup found anything, and is called again then.
 */
export function lateMessages(handle: (message: any, context: Context<any>) => Promise<boolean> | void) {
    const stateOf = perAccount<Late>(() => ({ opened: new Set(), waiting: new Map(), bigints: false }));

    function look(message: any, context: Context<any>, fromRest: boolean) {
        const state = stateOf(context), id = String(message.id);
        // A newer version replaces the one a running lookup would otherwise bring back.
        if (state.waiting.has(id)) state.waiting.set(id, message);
        const running = handle(message, context);
        if (!running) return;
        remember(state.waiting, id, message, 200);
        running.then(changed => {
            const latest = state.waiting.get(id);
            state.waiting.delete(id);
            if (!changed || !latest) return;
            // The answer is cached by now, so this applies it at once.
            handle(latest, context)?.catch(() => { });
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
            stateOf(context).opened.add(channel);
            for (const message of listedMessages(body)) look(message, context, true);
        }
    };
}
