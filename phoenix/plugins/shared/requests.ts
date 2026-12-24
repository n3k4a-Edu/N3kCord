/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { Cache } from "../../engine/cache.ts";
import type { Context } from "../../engine/types.ts";

type Change = (request: Record<string, any>, context: Context<any>) => void;

const accounts = new WeakMap<Cache, Map<Context<any>, Change>>();
function changesOf({ cache }: Context<any>) {
    let changes = accounts.get(cache);
    if (!changes) accounts.set(cache, changes = new Map());
    return changes;
}

/** For plugins that change how friend requests look. What one of them shows again has the changes of the others too. Needs `needsCache`. */
export const shownRequests = (change: Change) => ({
    start: (context: Context<any>) => void changesOf(context).set(context, change),
    stop: (context: Context<any>) => void changesOf(context).delete(context),
    /** Shows the client a request again. */
    show(context: Context<any>, id: string) {
        const relationship = context.cache.relationships.get(id), user = context.cache.users.get(id);
        if (!relationship || !user) return;
        const request = { ...relationship, user: { ...user }, is_spam_request: !!relationship.is_spam_request, should_notify: false };
        for (const [other, change] of changesOf(context)) change(request, other);
        context.dispatch("RELATIONSHIP_ADD", request);
    }
});
