/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { Item } from "../engine/cache.ts";
import { type Context, definePhoenixPlugin } from "../engine/types.ts";
import { get, perAccount } from "./_shared.ts";
import { memberSearch } from "./shared/members.ts";

const PER_PAGE = 25;
/** Each hundred is one more question about all servers. */
const MAX_PEOPLE = 500;
const KEEP_MS = 10 * 60_000;

/** The last answer, for the other pages. */
const stateOf = perAccount(() => ({ until: 0, list: null as ReturnType<typeof load> | null }));

const search = memberSearch();

/** Everyone of them that Discord tells about. It only does that for people who share a server with the user. `isComplete` is false when it did not answer. */
async function usersOf(context: Context<any>, ids: string[]) {
    const { users, guilds } = context.cache, missing = ids.filter(id => !users.has(id));
    const { promise, resolve } = Promise.withResolvers<Item[] | null>();
    if (missing.length && guilds.size) search.ask(context, [...guilds.keys()], missing, resolve);
    else resolve([]);
    const members = await promise, found = new Map(members?.map(({ user }) => [user.id as string, user as Item]));
    return { people: ids.flatMap(id => users.get(id) ?? found.get(id) ?? []), isComplete: members !== null };
}

async function load(context: Context<any>) {
    const affinities = (await get(context, "/users/@me/affinities/v2"))?.user_affinities;
    if (!Array.isArray(affinities)) return null;
    const { relationships } = context.cache;
    const others = affinities
        .map(({ other_user_id: id, communication_rank: rank = 0 }) => ({ id: String(id), rank }))
        .filter(({ id }) => id !== context.selfId && !relationships.get(id)?.type)
        .sort((a, b) => a.rank - b.rank);
    return { others, ...await usersOf(context, others.slice(0, MAX_PEOPLE).map(({ id }) => id)) };
}

export default definePhoenixPlugin({
    name: "ImplicitRelationships",
    description: "Send .implicit to see your implicit relationships: people you often have to do with, but who are not your friends. A list by command instead of a tab in Friends",
    authors: ["n3k4a-Edu", "Dolfies"],
    vencord: "ImplicitRelationships",
    needsCache: true,
    settings: {
        sortByAffinity: {
            type: "boolean",
            description: "Sort them by their affinity to you, and not by name",
            default: true
        }
    },
    dispatches: search.dispatches,
    onDispatch: search.onDispatch,

    commands: [{
        name: "implicit",
        description: "Lists people Discord thinks you should be friends with",
        options: "[page]",
        async run([word = "1"], context) {
            const page = Number(word);
            if (!Number.isInteger(page) || page < 1) return false;
            const state = stateOf(context);
            if (!state.list || Date.now() > state.until) Object.assign(state, { list: load(context), until: Date.now() + KEEP_MS });
            const found = await state.list;
            if (!found?.isComplete) state.list = null;
            if (!found) return "Discord did not give your affinities. Try again in a few seconds.";
            const { others } = found, people = [...found.people];
            const nameOf = (user: Item) => String(user.global_name ?? user.username);
            if (!context.settings.sortByAffinity) people.sort((a, b) => nameOf(a).localeCompare(nameOf(b), "en"));

            const start = (page - 1) * PER_PAGE, shown = people.slice(start, start + PER_PAGE);
            const hidden = others.length - people.length, isMore = people.length > start + PER_PAGE;
            return {
                content: [
                    `**Implicit - ${people.length}**`,
                    ...shown.map(({ id }, i) => `${start + i + 1}. <@${id}>`),
                    isMore && `-# Send \`.implicit ${page + 1}\` for more.`,
                    hidden && `-# ${hidden} not shown, as ${others.length > MAX_PEOPLE ? `only the first ${MAX_PEOPLE} are looked up or ` : ""}Discord does not say who they are.`
                ].filter(Boolean).join("\n"),
                // So that the client knows the names
                mentions: shown
            };
        }
    }]
});
