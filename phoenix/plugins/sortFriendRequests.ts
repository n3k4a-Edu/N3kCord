/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin } from "../engine/types.ts";
import { perAccount } from "./_shared.ts";
import { shownNames } from "./shared/names.ts";
import { shownRequests } from "./shared/requests.ts";

const PENDING = [3, 4];
const formatter = new Intl.DateTimeFormat(undefined, { month: "numeric", day: "numeric", year: "numeric" });

/** What stands before and behind the names of the people with a request, by user. */
const marksOf = perAccount(() => new Map<string, { number: string; date: string; }>());

const names = shownNames(({ user, userId, guildId, name }, context) => {
    const mark = marksOf(context).get(userId);
    if (!mark) return;
    if (guildId === null) return mark.number + name + mark.date;
    // The client has one global name for all places, so without this the number would go when it loads a member list
    const known = context.cache.users.get(userId);
    if (user !== known) user.global_name = mark.number + (known?.global_name ?? known?.username ?? name) + mark.date;
});

/** Without a mark the person has their own name again. */
const requests = shownRequests(({ id, user }, context) => {
    const mark = marksOf(context).get(id);
    if (mark) user.global_name = mark.number + (user.global_name ?? user.username) + mark.date;
});

/** Numbers the requests from the newest to the oldest. Returns those that have another number now. */
function sort(context: Context<any>, isOn = true) {
    const marks = marksOf(context), before = new Map(marks), time = ({ since }: Record<string, any>) => Date.parse(since) || 0;
    const pending = isOn ? [...context.cache.relationships.values()].filter(({ type }) => PENDING.includes(type)).sort((a, b) => time(b) - time(a)) : [];
    const digits = Math.max(String(pending.length).length, 2);
    marks.clear();
    pending.forEach((request, i) => marks.set(request.id, {
        number: `${String(i + 1).padStart(digits, "0")} `,
        date: context.settings.showDates && time(request) ? ` (${formatter.format(time(request))})` : ""
    }));
    return [...new Set([...before.keys(), ...marks.keys()])].filter(id => {
        const old = before.get(id), now = marks.get(id);
        return old?.number !== now?.number || old?.date !== now?.date;
    });
}
const showSorted = (context: Context<any>, isOn?: boolean) => sort(context, isOn).forEach(id => requests.show(context, id));

// The client sorts requests by name, so a number in front of the name puts them in order.
export default definePhoenixPlugin({
    name: "SortFriendRequests",
    description: "Sorts friend requests by date of receipt, with the newest first. For this their names begin with a number like 01, which you also see in servers that you share until the request is answered",
    authors: ["n3k4a-Edu", "Megumin"],
    vencord: "SortFriendRequests",
    settings: {
        showDates: { type: "boolean", description: "Show dates on friend requests", default: false }
    },
    needsCache: true,
    ...names.hooks,
    dispatches: [...names.hooks.dispatches, "RELATIONSHIP_UPDATE", "RELATIONSHIP_REMOVE"],

    start(context) {
        names.hooks.start(context);
        requests.start(context);
        showSorted(context);
    },

    stop(context) {
        names.hooks.stop(context);
        requests.stop(context);
        showSorted(context, false);
    },

    onSettingsChange: context => showSorted(context),

    onDispatch(frame, context) {
        const { t, d } = frame;
        if (t === "READY") sort(context);
        else if (t?.startsWith("RELATIONSHIP_")) {
            const id = String(d.id), user = context.cache.users.get(id);
            if (t === "RELATIONSHIP_REMOVE" && marksOf(context).has(id) && user) {
                // The event has no name in it, and this one has to come first as it brings the request back
                context.dispatch("RELATIONSHIP_ADD", { id, type: d.type ?? PENDING[0], since: null, nickname: null, user, should_notify: false });
            }
            // This one gets its name below
            for (const changed of sort(context)) if (changed !== id || t === "RELATIONSHIP_UPDATE") requests.show(context, changed);
        }
        names.hooks.onDispatch(frame, context);
    }
});
