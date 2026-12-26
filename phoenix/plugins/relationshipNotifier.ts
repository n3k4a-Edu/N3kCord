/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { isDeepStrictEqual } from "node:util";

import { type Context, definePhoenixPlugin } from "../engine/types.ts";
import { perAccount } from "./_shared.ts";

const FRIEND = 1, INCOMING_REQUEST = 3, GROUP_DM = 3;
/** Many events can follow each other, and each save writes a file. */
const SAVE_DELAY_MS = 1000;
/** Of each kind. What does not fit is only not noticed. */
const MAX_SAVED = 5000;

interface Known {
    users: Map<string, string>;
    relationships: Map<string, number>;
    guilds: Map<string, string>;
    groups: Map<string, string>;
}
interface State extends Known {
    /** Ids that this client is removing itself. */
    manual: Set<string>;
    /** Saved groups that were not in READY. Discord can send them a moment later. */
    missingGroups: Set<string>;
    /** Whether it has everything, and not only what happened since the plugin was switched on. */
    isComplete: boolean;
    isSaving: boolean;
}

const stateOf = perAccount<State>(() => ({
    users: new Map(), relationships: new Map(), guilds: new Map(), groups: new Map(), manual: new Set(), missingGroups: new Set(), isComplete: false, isSaving: false
}));

const keyOf = ({ selfId }: Context<any>) => `state of ${selfId}`;

/** The last state of this account, also from before N3kCord was closed. */
function load(context: Context<any>): Known | undefined {
    const saved = context.store.get(keyOf(context));
    return saved && {
        users: new Map(Object.entries(saved.users)), relationships: new Map(Object.entries(saved.relationships)),
        guilds: new Map(Object.entries(saved.guilds)), groups: new Map(Object.entries(saved.groups))
    };
}

function save(context: Context<any>) {
    const { users, relationships, guilds, groups, isComplete } = stateOf(context);
    if (!isComplete) return;
    const toObject = (entries: Iterable<[string, unknown]>) => Object.fromEntries([...entries].slice(0, MAX_SAVED));
    const people = [...relationships].filter(([, type]) => type === FRIEND || type === INCOMING_REQUEST);
    const next = {
        users: toObject(people.flatMap(([id]) => users.has(id) ? [[id, users.get(id)]] : [])),
        relationships: toObject(people), guilds: toObject(guilds), groups: toObject(groups)
    };
    if (!isDeepStrictEqual(next, context.store.get(keyOf(context)))) context.store.set(keyOf(context), next);
}

function saveSoon(context: Context<any>) {
    const state = stateOf(context);
    if (state.isSaving) return;
    state.isSaving = true;
    context.after(SAVE_DELAY_MS, () => {
        state.isSaving = false;
        save(context);
    });
}

const userName = (user: any): string => user.discriminator && user.discriminator !== "0" ? `${user.username}#${user.discriminator}` : user.username;

function groupName(channel: any, users: Map<string, string>) {
    const names = channel.recipients?.map(userName) ?? channel.recipient_ids?.map((id: unknown) => users.get(String(id)) ?? "?");
    return channel.name || names?.join(", ") || "Unnamed";
}

/** A list that Discord left out says nothing about what is gone. */
const readList = <T>(list: any[] | undefined, last: Map<string, T> | undefined, read: (item: any) => T) =>
    list ? new Map(list.map(item => [String(item.id), read(item)])) : last ?? new Map<string, T>();

function readReady(d: any, state: State, last?: Known) {
    // Someone who removed you is no longer in what Discord sends, but the notification needs their name.
    if (last) state.users = new Map(last.users);
    for (const user of d.users ?? []) state.users.set(String(user.id), userName(user));
    for (const { user } of d.relationships ?? []) if (user) state.users.set(String(user.id), userName(user));

    state.relationships = readList(d.relationships, last?.relationships, ({ type }) => type);
    // An unavailable server is only down, and has no name while it is.
    state.guilds = readList(d.guilds?.filter((guild: any) => guild.joined_at !== null), last?.guilds,
        ({ id, properties, name }) => properties?.name ?? name ?? last?.guilds.get(String(id)) ?? "Unknown server");
    state.groups = readList(d.private_channels?.filter((channel: any) => channel.type === GROUP_DM), last?.groups, channel => groupName(channel, state.users));
    state.missingGroups = new Set();
    for (const [id, name] of last?.groups ?? []) {
        if (state.groups.has(id)) continue;
        state.groups.set(id, name);
        state.missingGroups.add(id);
    }
    state.isComplete = true;
}

function lostRelationship(id: string, type: number | undefined, context: Context<any>, text: (name: string) => string) {
    const { settings, notify } = context as any;
    if (!(type === FRIEND ? settings.friends : type === INCOMING_REQUEST && settings.friendRequestCancels)) return;
    notify("Relationship Notifier", text(stateOf(context).users.get(id) ?? "Unknown user"));
}

export default definePhoenixPlugin({
    name: "RelationshipNotifier",
    description: "Notifies you when a friend, group chat, or server removes you. Restart Discord after switching it on",
    authors: ["nick"],
    vencord: "RelationshipNotifier",
    settings: {
        offlineRemovals: { type: "boolean", description: "Notify you if you were removed while N3kCord was closed or the connection was lost", default: true },
        friends: { type: "boolean", description: "Notify when a friend removes you", default: true },
        friendRequestCancels: { type: "boolean", description: "Notify when a friend request is cancelled", default: true },
        servers: { type: "boolean", description: "Notify when removed from a server", default: true },
        groups: { type: "boolean", description: "Notify when removed from a group chat", default: true }
    },
    dispatches: [
        "READY", "READY_SUPPLEMENTAL", "GUILD_CREATE", "GUILD_UPDATE", "GUILD_DELETE", "CHANNEL_CREATE", "CHANNEL_UPDATE", "CHANNEL_DELETE",
        "RELATIONSHIP_ADD", "RELATIONSHIP_UPDATE", "RELATIONSHIP_REMOVE"
    ],
    requests: /^(?:DELETE \/users\/@me\/(?:relationships|guilds)\/\d+|DELETE \/channels\/\d+|POST \/guilds\/\d+\/delete)$/,

    start(context) {
        // Switched on during a session, whose READY it did not see
        const last = context.selfId !== null && load(context);
        if (last) Object.assign(stateOf(context), last, { isComplete: true });
    },

    stop(context) {
        // Only what is not saved yet, as another connection of this account may have saved something newer
        if (stateOf(context).isSaving) save(context);
    },

    onRequest({ route }, context) {
        const { manual } = stateOf(context), id = /\d+/.exec(route)![0];
        manual.add(id);
        // The event follows at once. A request that failed must not hide a later removal.
        context.after(30_000, () => manual.delete(id));
    },

    onDispatch({ t, d }, context) {
        const state = stateOf(context), { settings } = context;
        const notify = (text: string) => context.notify("Relationship Notifier", text);
        saveSoon(context);

        switch (t) {
            case "READY": {
                const last = load(context);
                readReady(d, state, last);
                if (!last || !settings.offlineRemovals) break;
                const { relationships, guilds } = last;
                for (const [id, name] of guilds) if (settings.servers && !state.guilds.has(id)) notify(`You are no longer in the server ${name}.`);
                for (const [id, type] of relationships) {
                    if (state.relationships.has(id)) continue;
                    lostRelationship(id, type, context, name => type === FRIEND ? `You are no longer friends with ${name}.` : `Friend request from ${name} has been revoked.`);
                }
                break;
            }
            case "READY_SUPPLEMENTAL":
                for (const channel of d.lazy_private_channels ?? []) {
                    if (channel.type !== GROUP_DM) continue;
                    state.groups.set(String(channel.id), groupName(channel, state.users));
                    state.missingGroups.delete(String(channel.id));
                }
                for (const id of state.missingGroups) {
                    if (settings.offlineRemovals && settings.groups) notify(`You are no longer in the group ${state.groups.get(id)}.`);
                    state.groups.delete(id);
                }
                state.missingGroups.clear();
                break;
            case "GUILD_CREATE":
            case "GUILD_UPDATE": {
                const name = d.properties?.name ?? d.name;
                if (name && d.joined_at !== null && (t === "GUILD_CREATE" || state.guilds.has(String(d.id)))) state.guilds.set(String(d.id), name);
                break;
            }
            case "GUILD_DELETE": {
                const id = String(d.id), name = state.guilds.get(id);
                if (d.unavailable || !name) break;
                state.guilds.delete(id);
                if (!state.manual.delete(id) && settings.servers) notify(`You were removed from the server ${name}.`);
                break;
            }
            case "CHANNEL_CREATE":
            case "CHANNEL_UPDATE":
                if (d.type === GROUP_DM) state.groups.set(String(d.id), groupName(d, state.users));
                state.missingGroups.delete(String(d.id));
                break;
            case "CHANNEL_DELETE": {
                const id = String(d.id), name = state.groups.get(id);
                if (!name) break;
                state.groups.delete(id);
                state.missingGroups.delete(id);
                if (!state.manual.delete(id) && settings.groups) notify(`You were removed from the group ${name}.`);
                break;
            }
            case "RELATIONSHIP_ADD":
            case "RELATIONSHIP_UPDATE":
                if (d.user) state.users.set(String(d.id), userName(d.user));
                if (d.type !== undefined) state.relationships.set(String(d.id), d.type);
                break;
            case "RELATIONSHIP_REMOVE": {
                const id = String(d.id), type = d.type ?? state.relationships.get(id);
                state.relationships.delete(id);
                if (state.manual.delete(id)) break;
                lostRelationship(id, type, context, name => type === FRIEND ? `${name} removed you as a friend.` : `A friend request from ${name} has been removed.`);
            }
        }
    }
});
