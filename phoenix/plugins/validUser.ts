/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { withStringIds } from "../engine/etf.ts";
import { definePhoenixPlugin } from "../engine/types.ts";
import { lookups } from "./shared/lookups.ts";
import { drawnParts, lateMessages, withBigintIds } from "./shared/messages.ts";

/** How many users are loaded for one message. */
const MAX_USERS = 5;
const MENTION = /```[^]*?```|`[^`\n]*`|<@!?(\d{15,20})>/g;

/** Null means that there is no such user. */
const users = lookups<any>(async (id, context, refused) => {
    const reply = await context.rest("GET", `/users/${id}`);
    return reply.status === 200 ? reply.body : reply.status === 404 ? null : refused(reply);
}, { perMinute: 5 });

function mentionedIn({ content, embeds = [] }: any): Set<string> {
    const texts = [content, ...embeds.flatMap(({ description, fields = [] }: any) => [description, ...fields.map(({ value }: any) => value)])];
    return new Set(texts.flatMap(text => typeof text === "string" ? [...text.matchAll(MENTION)].flatMap(([, id]) => id ?? []) : []));
}

const late = lateMessages((message, context, isLive) => {
    const missing: string[] = [], parts = drawnParts(message);
    // A mention of the user would look like a ping
    const unknownIn = (part: any) => [...mentionedIn(part)].filter(id => id !== context.selfId && !context.cache.users.has(id));
    // With the ones that were loaded, as this runs again after each lookup
    const first = [...new Set(parts.flatMap(unknownIn))].slice(0, MAX_USERS);
    for (const part of parts) {
        const listed = new Set((part.mentions ?? []).map(({ id }: any) => String(id)));
        // The client knows these by itself
        for (const user of [part.author, ...part.mentions ?? []]) if (user?.username && !part.webhook_id) users.add(String(user.id), withStringIds(user), context);
        for (const id of unknownIn(part)) {
            if (listed.has(id)) continue;
            const user = users.known(id, context);
            if (user === undefined && first.includes(id)) missing.push(id);
            else if (user) part.mentions = [...part.mentions ?? [], typeof message.id === "bigint" ? withBigintIds(user) : user];
        }
    }
    // Others could cause lookups on purpose with live ones
    if (missing.length && !isLive) return Promise.all(missing.map(id => users.find(id, context))).then(found => found.includes(true));
});

export default definePhoenixPlugin({
    name: "ValidUser",
    description: "Fixes mentions of unknown users showing up as '@unknown-user'. It happens by itself for the messages that are there when you open a channel, instead of when you hover over a mention, and for up to 5 users in a minute",
    authors: ["n3k4a-Edu", "V", "Dolfies"],
    vencord: "ValidUser",
    automatic: "Looks up unknown people mentioned in channels you open",
    needsCache: true,
    dispatches: ["READY", "MESSAGE_CREATE", "MESSAGE_UPDATE", "MESSAGE_DELETE"],
    responses: /^GET \/channels\/\d+\/messages$/,
    onDispatch: late.onDispatch,
    onResponse: late.onResponse
});
