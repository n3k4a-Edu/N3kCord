/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { Cache } from "../../engine/cache.ts";
import type { Context, Frame, RestRequest, RestResponse } from "../../engine/types.ts";
import { perAccount } from "../_shared.ts";
import { PEOPLE_EVENTS, PEOPLE_RESPONSES, peopleIn, type Seen } from "./members.ts";
import { remember } from "./state.ts";

export interface Named extends Seen {
    userId: string;
    isSelf: boolean;
    /** The name so far: that in the server or else the global one, with what other plugins made of it. */
    name: string;
}
/** Returns the name to show, or nothing to leave it. */
type Change = (who: Named, context: Context<any>) => string | void;
interface Changer { change: Change; context: Context<any>; replaces: boolean; showsSelf(context: Context<any>): boolean; }
/** `raw` is what Discord has as the nickname or, outside of servers, as the global name. `base` is the name that others would see. */
interface Shown { raw: string | null; base: string; name: string; }
interface Account { changers: Changer[]; shown: Map<string, Shown>; }

const accounts = new WeakMap<Cache, Account>();
/** The members and users of the message that is being handled, which each of the plugins looks at. */
const changed = new WeakMap<object, Shown>();
function accountOf({ cache }: Context<any>) {
    let account = accounts.get(cache);
    if (!account) accounts.set(cache, account = { changers: [], shown: new Map() });
    return account;
}

const keyOf = (guildId: string | null, userId: string) => `${guildId ?? "@"}:${userId}`;

/** All plugins that change names work together here, so that each of them can be switched off and none adds its part twice. */
function change(seen: Seen, context: Context<any>) {
    const { user, member, guildId, place } = seen, account = accountOf(context), { shown } = account;
    // Without its member, the name in this server is not known here, and the global one would change in all servers.
    // Nor is it known before READY whether this is the user, whose own name would be saved with it
    if (user?.id == null || context.selfId === null || guildId !== null && !member) return;
    const userId = String(user.id), isSelf = userId === context.selfId, key = keyOf(guildId, userId);
    const known = user.username === undefined ? { ...context.cache.users.get(userId), ...user } : user;
    if (!known.username) return;

    const target = guildId === null ? user : member, field = guildId === null ? "global_name" : "nick";
    const now = target[field] ?? null, before = [changed.get(target), shown.get(key)].find(entry => entry?.name === now);
    const raw: string | null = before ? before.raw : now;
    // The client edits its own names in places that start from these
    const isOpen = !isSelf || place === "message" && guildId !== null;
    // In a profile the same user is there without the server too, and may be changed already
    const global = changed.has(user) && guildId !== null ? changed.get(user)!.raw : known.global_name;
    const base: string = raw ?? (guildId === null ? null : global) ?? known.username;
    let name = base;
    for (const changer of isOpen ? account.changers : []) {
        if (isSelf && !changer.showsSelf(changer.context)) continue;
        try {
            name = changer.change({ ...seen, user: known, userId, isSelf, name }, changer.context) || name;
        } catch (error) {
            // This may run for another plugin, which is not to blame
            account.changers = account.changers.filter(other => other !== changer);
            changer.context.log(`names failed: ${(error as Error)?.name}`);
        }
    }
    if (name !== base) {
        target[field] = name;
        const entry = { raw, base, name };
        changed.set(target, entry);
        remember(shown, key, entry, 20_000);
    } else {
        if (now !== raw) target[field] = raw;
        shown.delete(key);
    }
}

/** Shows a member's name again, from what is known about them. */
function refresh(context: Context<any>, guildId: string, userId: string) {
    const user = context.cache.users.get(userId), member = context.cache.member(guildId, userId);
    if (!user || !member) return;
    const { user_id, ...d } = { ...member, guild_id: guildId, user: { ...user } } as Record<string, any>;
    change({ user: d.user, member: d, guildId, place: "member" }, context);
    context.dispatch("GUILD_MEMBER_UPDATE", d);
}

/** Takes what plugins added out of a nickname that the user edits. */
function restoreNick({ route, body }: RestRequest, context: Context<any>) {
    const [, , guildId, , user] = route.split("/");
    const before = accountOf(context).shown.get(keyOf(guildId, user === "@me" ? context.selfId! : user));
    if (!before || typeof body?.nick !== "string") return;
    if (body.nick === before.name) return void (body.nick = before.raw);
    // The username beside it can have the same text in it
    for (let at = before.name.indexOf(before.base); at !== -1; at = before.name.indexOf(before.base, at + 1)) {
        const start = before.name.slice(0, at), end = before.name.slice(at + before.base.length);
        if (body.nick.length > start.length + end.length && body.nick.startsWith(start) && body.nick.endsWith(end))
            return void (body.nick = body.nick.slice(start.length, body.nick.length - end.length));
    }
}

/**
 * For plugins that change the names people are shown with. Spread `hooks` into the plugin, which also needs `needsCache`.
 *
 * In servers the nickname changes, and outside of them the global name, which the client then uses in every server where
 * that person has no nickname. So add something about one server only when `guildId` is not null. The user's own name is
 * left alone, unless `showsSelf` says otherwise, and then only in messages in servers.
 *
 * `replaces` is for plugins that build a whole name. They come before those that add to it.
 */
export function shownNames(change_: Change, { replaces = false, showsSelf = () => false }: { replaces?: boolean; showsSelf?(context: Context<any>): boolean; } = {}) {
    const changeAll = (message: Frame | RestResponse, context: Context<any>) => {
        for (const seen of peopleIn(message, context)) change(seen, context);
    };
    return {
        /** Shows a member's name again after the plugin changed its mind. Does nothing for members the client did not see yet. */
        refresh,
        hooks: {
            dispatches: PEOPLE_EVENTS,
            responses: PEOPLE_RESPONSES,
            requests: /^PATCH \/guilds\/\d+\/members\/(?:\d+|@me)$/,
            start(context: Context<any>) {
                const { changers } = accountOf(context), changer = { change: change_, context, replaces, showsSelf };
                changers.splice(replaces ? changers.filter(other => other.replaces).length : changers.length, 0, changer);
            },
            stop(context: Context<any>) {
                const account = accountOf(context);
                account.changers = account.changers.filter(changer => changer.context !== context);
                for (const key of [...account.shown.keys()]) {
                    const [guildId, userId] = key.split(":");
                    if (guildId !== "@") refresh(context, guildId, userId);
                }
            },
            onDispatch: changeAll,
            onResponse: changeAll,
            onRequest: restoreNick
        }
    };
}

/** For names with something behind them that can change while the client shows them. `markOf` returns an empty text for nothing. */
export function markedNames(markOf: (userId: string, guildId: string | null, context: Context<any>) => string, options?: Parameters<typeof shownNames>[1]) {
    /** The marks that members have now, by user and server. */
    const shownOf = perAccount(() => new Map<string, Map<string, string>>());
    const { hooks, refresh } = shownNames(({ userId, guildId, name }, context) => {
        const mark = markOf(userId, guildId, context);
        if (guildId !== null) {
            const shown = shownOf(context), marks = shown.get(userId) ?? new Map<string, string>();
            remember(shown, userId, marks.set(guildId, mark), 20_000);
        }
        return mark ? `${name} ${mark}` : undefined;
    }, options);
    return {
        hooks,
        /** Shows someone again where their mark is another one now: in every server where they were seen, and in `guildId`. */
        update(context: Context<any>, userId: string, guildId: string | null = null) {
            if (userId === context.selfId) return;
            const marks = shownOf(context).get(userId);
            for (const id of new Set([...marks?.keys() ?? [], ...guildId === null ? [] : [guildId]]))
                if ((marks?.get(id) ?? "") !== markOf(userId, id, context)) refresh(context, id, userId);
        },
        /** Everyone who was seen in a server. */
        seen: (context: Context<any>) => [...shownOf(context).keys()]
    };
}
