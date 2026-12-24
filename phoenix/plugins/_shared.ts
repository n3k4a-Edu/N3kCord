/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { privateMessages } from "../engine/commands.ts";
import type { Context, RestReply, RestRequest } from "../engine/types.ts";

export { SENT_MESSAGES, splitText } from "../engine/commands.ts";

const DISCORD_EPOCH = 1_420_070_400_000;

/** What a plugin remembers for each account. It outlives a reconnect, as the context does. */
export function perAccount<T>(create: () => T) {
    const states = new WeakMap<object, T>();
    return (context: object) => {
        let state = states.get(context);
        if (!state) states.set(context, state = create());
        return state;
    };
}

/** When a Discord id was made, in milliseconds. */
export const idToTime = (id: string) => Number(BigInt(id) >> 22n) + DISCORD_EPOCH;

/** Whether the user sent exactly this text. For new plugins, `commands` does this and more. */
export const isCommand = ({ body }: RestRequest, command: string) =>
    typeof body?.content === "string" && body.content.trim() === command;

/** Answers a sent message with one that only the user sees. Discord never gets theirs. */
export const answerPrivately = ({ route, body }: RestRequest, content: string): RestReply =>
    ({ status: 200, body: { ...privateMessages(route.split("/")[2], content)[0], nonce: body.nonce } });

/** The body of an answer to a GET, or null when Discord refused or cannot be reached. */
export async function get(context: Context<any>, route: string): Promise<any> {
    try {
        const { status, body } = await context.rest("GET", route);
        return status === 200 ? body : null;
    } catch {
        return null;
    }
}

/** Says why Discord refused a call, or null when it did not. */
export function refusalOf({ status, body }: RestReply) {
    if (status < 400) return null;
    if (status === 429) return `Discord asks you to wait${body?.retry_after ? ` ${Math.ceil(body.retry_after)} seconds` : ""} before you try this again.`;
    return `Discord refused this: ${body?.message ?? `error ${status}`}`;
}

/** The id in a mention of a user, role or channel, or an id that was typed as it is. */
export const idIn = (word = "") => /^(?:<(?:@[!&]?|#)(\d{15,20})>|(\d{15,20}))$/.exec(word)?.slice(1).find(Boolean) ?? null;

/** The server of a channel. Null in a direct message, and undefined when Discord does not say. Needs `needsCache`. */
export async function guildIdOf(context: Context<any>, channelId: string): Promise<string | null | undefined> {
    const channel = context.cache.channels.get(channelId) ?? await get(context, `/channels/${channelId}`);
    return channel ? channel.guild_id ?? null : undefined;
}

/** A link with a text of its own, which does not get a preview. */
export const maskedLink = (text: string, url: string) => `[${text.replace(/[[\]]/g, "")}](<${url.replace(/[<>\s]/g, encodeURIComponent)}>)`;

/** A list with a link to each search engine. `engines` has their addresses, which end where the search text begins. */
export const searchLinks = (title: string, engines: Record<string, string>, query: string) => ({
    embeds: [{
        type: "rich", title,
        // A bracket would end the link
        description: Object.entries(engines).map(([name, address]) => maskedLink(name, address + encodeURIComponent(query).replace(/[()]/g, bracket => bracket === "(" ? "%28" : "%29"))).join("\n")
    }]
});

/** Text as it has to be in HTML and SVG. */
export const escapeText = (text: string) => text.toWellFormed().replace(/[\p{Cc}\uFFFE\uFFFF]/gu, " ").replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);

/** Waits, but never after the plugin or connection stopped. */
export const wait = (context: Context<any>, ms: number) => new Promise<void>(resolve => context.after(ms, resolve));
