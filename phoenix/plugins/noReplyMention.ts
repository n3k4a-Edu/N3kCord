/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { perAccount } from "./_shared.ts";
import { listedMessages, MESSAGE_LISTS, NEW_MESSAGE, outgoingMessage } from "./shared/messages.ts";
import { idList, remember } from "./shared/state.ts";

const FORWARD = 1;

interface Author { id: string; roles: string[]; }

const authorsOf = perAccount(() => new Map<string, Author>());

function learn(authors: Map<string, Author>, message: any) {
    const id = String(message.id);
    // The history of a channel has no members
    const roles = message.member?.roles?.map(String) ?? authors.get(id)?.roles ?? [];
    if (message.author) remember(authors, id, { id: String(message.author.id), roles }, 5000);
}

export default definePhoenixPlugin({
    name: "NoReplyMention",
    description: "Disables reply pings, except for the users and roles you choose",
    authors: ["DustyAngel47", "rae", "pylix", "outfoxxed"],
    vencord: "NoReplyMention",
    settings: {
        userList: { type: "string", description: "List of user ids to allow or exempt pings for (separated by commas or spaces)", default: "" },
        roleList: { type: "string", description: "List of role ids to allow or exempt pings for (separated by commas or spaces)", default: "" },
        shouldPingListed: {
            type: "select", description: "Behaviour", default: "only",
            options: [
                { label: "Do not ping the listed users / roles", value: "except" },
                { label: "Only ping the listed users / roles", value: "only" }
            ]
        }
    },
    needsCache: true,
    dispatches: ["MESSAGE_CREATE"],
    requests: NEW_MESSAGE,
    responses: MESSAGE_LISTS,

    onDispatch({ d }, context) {
        learn(authorsOf(context), d);
    },

    onResponse({ body }, context) {
        for (const message of listedMessages(body)) learn(authorsOf(context), message);
    },

    onRequest(request, context) {
        const message = outgoingMessage(request);
        const reference = message?.message_reference;
        if (!reference || reference.type === FORWARD) return;

        const { userList, roleList, shouldPingListed } = context.settings;
        const author = authorsOf(context).get(String(reference.message_id));
        const guildId = context.cache.channels.get(request.route.split("/")[2])?.guild_id;
        const authorRoles: string[] = author && guildId && context.cache.member(guildId, author.id)?.roles || author?.roles || [];
        const roles = idList(roleList);
        const isListed = !!author && (idList(userList).has(author.id) || authorRoles.some(role => roles.has(role)));
        if (isListed === (shouldPingListed === "only")) return;

        // Without a "parse" list Discord would stop every other mention in the message too.
        message.allowed_mentions = { ...message.allowed_mentions ?? { parse: ["users", "roles", "everyone"] }, replied_user: false };
    }
});
