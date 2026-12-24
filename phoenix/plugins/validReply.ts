/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { withStringIds } from "../engine/etf.ts";
import { definePhoenixPlugin } from "../engine/types.ts";
import { lookups } from "./shared/lookups.ts";
import { lateMessages, listedMessages, withBigintIds } from "./shared/messages.ts";

const REPLY = 19;

/** Messages by "channel/id". Null means that Discord deleted it. */
const originals = lookups<any>(async (key, context, refused) => {
    const [channel, id] = key.split("/");
    const reply = await context.rest("GET", `/channels/${channel}/messages?limit=1&around=${id}`);
    // Says nothing about the message, so it is tried again when a reply to it is shown next
    if (reply.status !== 200 || !Array.isArray(reply.body)) return refused(reply);
    const found = reply.body.find((message: any) => String(message.id) === id);
    return found ? original(found) : null;
}, { limit: 500 });

/** As Discord puts it into a reply, which does not have the one before it. */
function original({ referenced_message, ...message }: any) {
    return withStringIds(message);
}

const late = lateMessages((message, context) => {
    const { channel_id, message_id } = message.message_reference ?? {};
    // It is null for a deleted one
    if (message.type !== REPLY || message.referenced_message !== undefined || message_id == null) return;
    const key = `${channel_id ?? message.channel_id}/${message_id}`, known = originals.known(key, context);
    if (known === undefined) return originals.find(key, context).then(() => originals.known(key, context) !== undefined);
    message.referenced_message = typeof message.id === "bigint" ? withBigintIds(known) : known;
});

export default definePhoenixPlugin({
    name: "ValidReply",
    description: "Loads the message of a reply that says \"Message could not be loaded\". It happens by itself instead of when you hover over it, and for up to 10 in a minute",
    authors: ["n3k4a-Edu", "newwares"],
    vencord: "ValidReply",
    automatic: "Loads missing originals of replies in channels you open",
    dispatches: ["READY", "MESSAGE_CREATE", "MESSAGE_UPDATE", "MESSAGE_DELETE"],
    responses: /^GET \/channels\/\d+\/messages$/,

    onDispatch(frame, context) {
        const { t, d } = frame, key = `${d.channel_id}/${d.id}`, known = originals.known(key, context);
        if (known && t === "MESSAGE_DELETE") originals.add(key, null, context);
        if (known && t === "MESSAGE_UPDATE") originals.add(key, { ...known, ...original(d) }, context);
        late.onDispatch(frame, context);
    },
    onResponse(response, context) {
        // Most originals are further up in the same list
        if (response.status === 200) for (const message of listedMessages(response.body)) originals.add(`${message.channel_id}/${message.id}`, original(message), context);
        late.onResponse(response, context);
    }
});
