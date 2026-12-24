/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { withStringIds } from "../../engine/etf.ts";
import type { Context, Frame, RestResponse } from "../../engine/types.ts";
import { perAccount } from "../_shared.ts";
import { drawnParts, listedMessages, MESSAGE_LISTS } from "./messages.ts";

const REQUEST_GUILD_MEMBERS = 8;
const MAX_IDS_PER_REQUEST = 100;
const ANSWER_TIMEOUT_MS = 10_000;

/** Someone in an event or response, with the objects as they are in it, so that they can be changed. */
export interface Seen {
    user: any;
    /** Has `nick` and `roles`. Null when only the user is there, as in private messages and in the history of a channel. */
    member: any;
    /** Null outside of servers. */
    guildId: string | null;
    place: "message" | "reply" | "mention" | "list" | "member" | "profile" | "user";
}

/** Events with people in them. */
export const PEOPLE_EVENTS = [
    "READY", "READY_SUPPLEMENTAL", "GUILD_CREATE", "GUILD_MEMBERS_CHUNK", "GUILD_MEMBER_ADD", "GUILD_MEMBER_UPDATE", "GUILD_MEMBER_LIST_UPDATE",
    "MESSAGE_CREATE", "MESSAGE_UPDATE", "MESSAGE_REACTION_ADD", "TYPING_START", "VOICE_STATE_UPDATE", "RELATIONSHIP_ADD", "CHANNEL_CREATE"
];
/** Answers to the client with people in them. */
export const PEOPLE_RESPONSES = new RegExp(`${MESSAGE_LISTS.source}|^GET /users/\\d+/profile$`);

function* inMessage(message: any, guildId: string | null): Generator<Seen> {
    for (const part of drawnParts(message)) {
        const place = part === message ? "message" as const : "reply" as const;
        // A webhook is not a user
        if (part.author && !part.webhook_id) yield { user: part.author, member: part.member ?? null, guildId, place };
        for (const user of part.mentions ?? []) yield { user, member: user.member ?? null, guildId, place: "mention" };
    }
}

/** Everyone in an event or response. Whoever is in it without a user object is looked up in the cache, so this needs `needsCache`. */
export function* peopleIn(message: Frame | RestResponse, context: Context<any>): Generator<Seen> {
    const { cache } = context;
    const guildOf = (channelId: unknown) => cache.channels.get(String(channelId))?.guild_id as string | null | undefined;

    if ("route" in message) {
        const { route, body, status, query } = message;
        if (status !== 200) return;
        if (route.endsWith("/profile")) {
            if (!body?.user) return;
            const guildId = body.guild_member?.guild_id ?? query.get("guild_id");
            // Before the user, whose global name may be changed then
            if (body.guild_member && guildId) yield { user: body.user, member: body.guild_member, guildId: String(guildId), place: "profile" };
            return yield { user: body.user, member: null, guildId: null, place: "profile" };
        }
        for (const listed of listedMessages(body)) {
            const guildId = guildOf(listed.channel_id);
            if (guildId !== undefined) yield* inMessage(listed, guildId);
        }
        return;
    }

    const { t, d } = message;
    if (!d) return;
    const guildId = d.guild_id == null ? null : String(d.guild_id);
    const member = (item: any, guild = guildId, place: Seen["place"] = "member"): Seen[] => {
        const user = item?.user ?? cache.users.get(String(item?.user_id));
        return user && guild !== null ? [{ user, member: item, guildId: guild, place }] : [];
    };
    const user = (item: any): Seen[] => item?.id == null ? [] : [{ user: item, member: null, guildId: null, place: "user" }];
    switch (t) {
        case "READY":
        case "READY_SUPPLEMENTAL":
            for (const known of d.users ?? []) yield* user(known);
            for (const { user: known } of d.relationships ?? []) yield* user(known);
            for (const { recipients } of d.private_channels ?? []) for (const known of recipients ?? []) yield* user(known);
            for (const [i, guild] of (d.guilds ?? []).entries())
                for (const item of [...guild.members ?? [], ...d.merged_members?.[i] ?? []]) yield* member(item, String(guild.id));
            break;
        case "GUILD_CREATE":
            for (const item of d.members ?? []) yield* member(item, String(d.id));
            break;
        case "GUILD_MEMBERS_CHUNK":
            for (const item of d.members ?? []) yield* member(item);
            break;
        case "GUILD_MEMBER_ADD":
        case "GUILD_MEMBER_UPDATE":
            yield* member(d);
            break;
        case "GUILD_MEMBER_LIST_UPDATE":
            for (const { items = [], item } of d.ops ?? []) for (const entry of [...items, item]) yield* member(entry?.member, guildId, "list");
            break;
        case "MESSAGE_CREATE":
        case "MESSAGE_UPDATE":
            yield* inMessage(d, guildId);
            break;
        case "RELATIONSHIP_ADD":
            yield* user(d.user);
            break;
        case "CHANNEL_CREATE":
            for (const known of d.recipients ?? []) yield* user(known);
            break;
        default:
            yield* member(d.member);
    }
}

interface Search { unanswered: number; found: any[]; done(members: any[] | null): void; cancelTimer(): void; }
let searches = 0;

/**
 * Asks Discord which of these users are in servers, over the gateway and for 100 at a time. Add the event to the plugin's
 * `dispatches` and call `onDispatch` with it.
 */
export function memberSearch() {
    const searchesOf = perAccount(() => new Map<string, Search>());
    return {
        dispatches: ["GUILD_MEMBERS_CHUNK"],
        /** Calls `done` with the members that Discord found, or with null when it did not answer in 10 seconds. Returns a function that gives up. */
        ask(context: Context<any>, guildIds: string[], userIds: string[], done: Search["done"]) {
            const running = searchesOf(context), nonce = `n3kcord-${++searches}`;
            const search: Search = {
                unanswered: 0, found: [], done,
                cancelTimer: context.after(ANSWER_TIMEOUT_MS, () => {
                    running.delete(nonce);
                    done(null);
                })
            };
            running.set(nonce, search);
            for (let at = 0; at < userIds.length; at += MAX_IDS_PER_REQUEST) {
                search.unanswered += guildIds.length;
                context.send(REQUEST_GUILD_MEMBERS, { guild_id: guildIds, user_ids: userIds.slice(at, at + MAX_IDS_PER_REQUEST), presences: false, nonce });
            }
            return () => {
                running.delete(nonce);
                search.cancelTimer();
            };
        },
        onDispatch({ d }: Frame, context: Context<any>) {
            const running = searchesOf(context), search = running.get(d?.nonce);
            if (!search) return;
            for (const member of Array.isArray(d.members) ? d.members : []) if (member?.user?.id != null) search.found.push(withStringIds(member));
            const isLast = d.chunk_count === undefined || d.chunk_index === d.chunk_count - 1;
            if (!isLast || --search.unanswered) return;
            running.delete(d.nonce);
            search.cancelTimer();
            search.done(search.found);
        }
    };
}
