/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { withStringIds } from "../engine/etf.ts";
import { definePhoenixPlugin } from "../engine/types.ts";
import { lookups } from "./shared/lookups.ts";
import { drawnParts, lateMessages, withBigintIds } from "./shared/messages.ts";

const MENTION = /```[^]*?```|`[^`\n]*`|<@!?(\d{15,20})>/g;

/** Null means that there is no such user. */
const users = lookups<any>(async (id, context) => {
    const { status, body } = await context.rest("GET", `/users/${id}`);
    return status === 200 ? body : status === 404 ? null : undefined;
});

function mentionedIn({ content, embeds = [] }: any): Set<string> {
    const texts = [content, ...embeds.flatMap(({ description, fields = [] }: any) => [description, ...fields.map(({ value }: any) => value)])];
    return new Set(texts.flatMap(text => typeof text === "string" ? [...text.matchAll(MENTION)].flatMap(([, id]) => id ?? []) : []));
}

const late = lateMessages((message, context) => {
    const missing: string[] = [];
    for (const part of drawnParts(message)) {
        const listed = new Set((part.mentions ?? []).map(({ id }: any) => String(id)));
        // The client knows these by itself
        for (const user of [part.author, ...part.mentions ?? []]) if (user?.username && !part.webhook_id) users.add(String(user.id), withStringIds(user), context);
        for (const id of mentionedIn(part)) {
            // A mention of the user would look like a ping
            if (id === context.selfId || listed.has(id) || context.cache.users.has(id)) continue;
            const user = users.known(id, context);
            if (user === undefined) missing.push(id);
            else if (user) part.mentions = [...part.mentions ?? [], typeof message.id === "bigint" ? withBigintIds(user) : user];
        }
    }
    if (missing.length) return Promise.all(missing.map(id => users.find(id, context))).then(found => found.includes(true));
});

export default definePhoenixPlugin({
    name: "ValidUser",
    description: "Fixes mentions of unknown users showing up as '@unknown-user'. It happens by itself in channels you open instead of when you hover over a mention, and for up to 10 users in a minute",
    authors: ["n3k4a-Edu", "V", "Dolfies"],
    vencord: "ValidUser",
    needsCache: true,
    dispatches: ["READY", "MESSAGE_CREATE", "MESSAGE_UPDATE", "MESSAGE_DELETE"],
    responses: /^GET \/channels\/\d+\/messages$/,
    onDispatch: late.onDispatch,
    onResponse: late.onResponse
});
