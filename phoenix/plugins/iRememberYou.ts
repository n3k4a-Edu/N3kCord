/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// The idea is from Vencord Arabic, https://github.com/viciouscal/Vencord
import { isDeepStrictEqual } from "node:util";

import { type Context, definePhoenixPlugin } from "../engine/types.ts";
import { perAccount } from "./_shared.ts";

/** Many messages can follow each other, and each save writes a file. */
const SAVE_DELAY_MS = 5000;
const MAX_PEOPLE = 5000;
const MAX_SHOWN = 30;
const DM = 1;

interface Person {
    name: string;
    /** The server where you last wrote to them, or null in a direct message. */
    server?: string | null;
    /** The day of that. */
    day?: string;
    /** Servers of theirs that you are in, or were. */
    owns?: string[];
}

const accounts = perAccount(() => ({ people: null as Map<string, Person> | null, isSaving: false }));
const keyOf = ({ selfId }: Context<any>) => `people of ${selfId}`;

/** The one that was last written to comes last. */
const peopleOf = (context: Context<any>) => accounts(context).people ??= new Map(context.store.get(keyOf(context)) ?? []);

function save(context: Context<any>) {
    accounts(context).isSaving = false;
    context.store.set(keyOf(context), [...peopleOf(context)]);
}

function change(user: any, context: Context<any>, next: (known?: Person) => Omit<Person, "name">) {
    const id = String(user?.id), people = peopleOf(context), account = accounts(context), known = people.get(id);
    if (!user?.username || user.bot || id === context.selfId) return;
    const person = { ...known, ...next(known), name: user.username };
    if (isDeepStrictEqual(known, person)) return;
    if (person.day !== known?.day || person.server !== known?.server) people.delete(id);
    people.set(id, person);
    if (people.size > MAX_PEOPLE) people.delete(people.keys().next().value!);
    if (account.isSaving) return;
    account.isSaving = true;
    context.after(SAVE_DELAY_MS, () => save(context));
}

function addOwners(context: Context<any>) {
    const { guilds, users } = context.cache;
    if (context.selfId === null) return;
    for (const { name, owner_id } of guilds.values()) {
        if (name) change(users.get(String(owner_id)), context, known => ({ owns: [...new Set([...known?.owns ?? [], name])] }));
    }
}

/** In the user's own time zone. */
function today() {
    const now = new Date(), two = (n: number) => String(n).padStart(2, "0");
    return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

const describe = ([id, { name, server, day, owns }]: [string, Person]) =>
    [`\`${name}\` (${id})`, day && `${server ?? "direct message"}, ${day}`, owns && `owner of ${owns.join(", ")}`].filter(Boolean).join(", ");

export default definePhoenixPlugin({
    name: "IRememberYou",
    description: "Keeps a list on this computer of the people you write to in direct messages, mention or reply to, and the owners of your servers that Discord tells Phoenix about, in case you lose contact. It is a command instead of a page in the settings",
    authors: ["n3k4a-Edu", "zoodogood", "Key"],
    vencord: "IRememberYou",
    needsCache: true,
    dispatches: ["READY", "READY_SUPPLEMENTAL", "GUILD_CREATE", "MESSAGE_CREATE"],
    commands: [{
        name: "remembered",
        description: "Lists the people you wrote to and the owners of your servers. With a name it only shows those, and with `clear` it empties the list",
        options: "[name | clear]",
        run(args, context) {
            addOwners(context);
            const people = peopleOf(context), search = args.join(" ").toLowerCase();
            if (search === "clear") {
                people.clear();
                save(context);
                return "The list is empty now.";
            }
            const found = [...people].reverse().filter(([id, { name, server, owns = [] }]) => id === search || [name, server, ...owns].some(text => text?.toLowerCase().includes(search)));
            if (!found.length) return search ? "Nobody in the list has this name." : "Nobody is in the list yet.";
            const lines = found.slice(0, MAX_SHOWN).map(describe);
            return [...lines, ...found.length > MAX_SHOWN ? [`and ${found.length - MAX_SHOWN} more. Add a name to find someone.`] : []].join("\n");
        }
    }],

    start: addOwners,
    stop(context) {
        // Only what is not saved yet
        if (accounts(context).isSaving) save(context);
    },

    onDispatch({ t, d }, context) {
        if (t !== "MESSAGE_CREATE") return addOwners(context);
        const { cache } = context, channel = cache.channels.get(String(d.channel_id));
        if (context.selfId === null || String(d.author?.id) !== context.selfId) return;
        // Discord sends your own message back with everyone who is in it
        const server = d.guild_id == null ? null : cache.guilds.get(String(d.guild_id))?.name ?? "Unknown server";
        const partner = channel?.type === DM && cache.users.get(channel.recipient_ids?.[0]);
        for (const user of [partner, d.referenced_message?.author, ...d.mentions ?? []]) change(user, context, () => ({ server, day: today() }));
    }
});
