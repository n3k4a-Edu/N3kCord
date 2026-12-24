/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin } from "../engine/types.ts";
import { shownRequests } from "./shared/requests.ts";

const INCOMING_REQUEST = 3;

const requests = shownRequests((request, { settings }) => {
    if (settings.hideFriendRequestsCount && request.type === INCOMING_REQUEST) request.is_spam_request = true;
});

/** For when what the client should think of its friend requests changed. */
function showAll(context: Context<any>) {
    for (const { id, type } of context.cache.relationships.values()) if (type === INCOMING_REQUEST) requests.show(context, id);
}

// The client counts what Discord sends. Friend requests that Discord takes for spam are the only ones it does not count.
export default definePhoenixPlugin({
    name: "NoPendingCount",
    description: "Removes the ping count of incoming friend requests and Nitro offers. Unlike in Vencord, what is not counted does not stay where it was: friend requests move to the spam requests, and Nitro offers are gone. The count of message requests stays",
    authors: ["n3k4a-Edu", "amia"],
    vencord: "NoPendingCount",
    settings: {
        hideFriendRequestsCount: { type: "boolean", description: "Hide incoming friend requests count. All requests are then in the list of spam requests, so remember to look there", default: false },
        hidePremiumOffersCount: { type: "boolean", description: "Hide Nitro offers, with their count", default: true }
    },
    needsCache: true,
    dispatches: ["READY", "RELATIONSHIP_ADD", "RELATIONSHIP_UPDATE"],
    responses: /^(?:GET|POST) \/users\/@me\/billing\/user-offer$/,

    start(context) {
        requests.start(context);
        if (context.settings.hideFriendRequestsCount) showAll(context);
    },

    stop(context) {
        requests.stop(context);
        if (context.settings.hideFriendRequestsCount) showAll(context);
    },

    onSettingsChange: showAll,

    onDispatch({ t, d }, { settings, cache }) {
        if (!settings.hideFriendRequestsCount) return;
        for (const relationship of t === "READY" ? d.relationships ?? [] : [d]) {
            const type = relationship.type ?? cache.relationships.get(String(relationship.id))?.type;
            if (type === INCOMING_REQUEST) relationship.is_spam_request = true;
        }
    },

    onResponse({ body, status }, { settings }) {
        if (!settings.hidePremiumOffersCount || status !== 200 || !body) return;
        for (const offer of ["user_trial_offer", "user_discount_offer", "user_discount"]) if (body[offer]) body[offer] = null;
    }
});
