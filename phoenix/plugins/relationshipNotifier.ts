/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin } from "../engine/types.ts";
import { perAccount } from "./_shared.ts";

const FRIEND = 1, INCOMING_REQUEST = 3, GROUP_DM = 3;

interface State {
    users: Map<string, string>;
    relationships: Map<string, number>;
    guilds: Map<string, string>;
    groups: Map<string, string>;
    /** Ids that this client is removing itself. */
    manual: Set<string>;
}

const stateOf = perAccount<State>(() => ({
    users: new Map(), relationships: new Map(), guilds: new Map(), groups: new Map(), manual: new Set()
}));

/** The states by account. A client that has to sign in again gets a new context, but what changed meanwhile should be noticed. */
const lastStates = new Map<string, State>();

const userName = (user: any): string => user.discriminator && user.discriminator !== "0" ? `${user.username}#${user.discriminator}` : user.username;

function groupName(channel: any, users: Map<string, string>) {
    const names = channel.recipients?.map(userName) ?? channel.recipient_ids?.map((id: unknown) => users.get(String(id)) ?? "?");
    return channel.name || names?.join(", ") || "Unnamed";
}

function readReady(d: any, state: State, last?: State) {
    // Someone who removed you is no longer in what Discord sends, but the notification needs their name.
    if (last) state.users = new Map(last.users);
    for (const user of d.users ?? []) state.users.set(String(user.id), userName(user));
    for (const { user } of d.relationships ?? []) if (user) state.users.set(String(user.id), userName(user));

    state.relationships = new Map(d.relationships?.map((r: any) => [String(r.id), r.type]));
    // An unavailable server is only down, and has no name while it is.
    state.guilds = new Map(d.guilds?.filter((guild: any) => guild.joined_at !== null)
        .map((guild: any) => [String(guild.id), guild.properties?.name ?? guild.name ?? last?.guilds.get(String(guild.id)) ?? "Unknown server"]));
    state.groups = new Map(d.private_channels?.filter((channel: any) => channel.type === GROUP_DM)
        .map((channel: any) => [String(channel.id), groupName(channel, state.users)]));
}

async function lostRelationship(id: string, type: number | undefined, context: Context<any>, text: (name: string) => string) {
    const { settings, notify, rest } = context as any;
    if (!(type === FRIEND ? settings.friends : type === INCOMING_REQUEST && settings.friendRequestCancels)) return;
    let name = stateOf(context).users.get(id);
    if (!name) {
        const { status, body } = await rest("GET", `/users/${id}`);
        if (status !== 200) return;
        name = userName(body);
    }
    notify("Relationship Notifier", text(name!));
}

export default definePhoenixPlugin({
    name: "RelationshipNotifier",
    description: "Notifies you when a friend, group chat, or server removes you. Restart Discord after switching it on",
    authors: ["nick"],
    vencord: "RelationshipNotifier",
    settings: {
        offlineRemovals: { type: "boolean", description: "Notify you after a reconnect if you were removed while the connection was lost.", default: true },
        friends: { type: "boolean", description: "Notify when a friend removes you", default: true },
        friendRequestCancels: { type: "boolean", description: "Notify when a friend request is cancelled", default: true },
        servers: { type: "boolean", description: "Notify when removed from a server", default: true },
        groups: { type: "boolean", description: "Notify when removed from a group chat", default: true }
    },
    dispatches: [
        "READY", "GUILD_CREATE", "GUILD_UPDATE", "GUILD_DELETE", "CHANNEL_CREATE", "CHANNEL_UPDATE", "CHANNEL_DELETE",
        "RELATIONSHIP_ADD", "RELATIONSHIP_UPDATE", "RELATIONSHIP_REMOVE"
    ],
    requests: /^(?:DELETE \/users\/@me\/(?:relationships|guilds)\/\d+|DELETE \/channels\/\d+|POST \/guilds\/\d+\/delete)$/,

    onRequest({ route }, context) {
        const { manual } = stateOf(context), id = /\d+/.exec(route)![0];
        manual.add(id);
        // The event follows at once. A request that failed must not hide a later removal.
        context.after(30_000, () => manual.delete(id));
    },

    onDispatch({ t, d }, context) {
        const state = stateOf(context), { settings } = context;
        const notify = (text: string) => context.notify("Relationship Notifier", text);
        const report = (lost: Promise<void>) => void lost.catch(() => context.log("The name of a user could not be loaded."));

        switch (t) {
            case "READY": {
                const last = lastStates.get(context.selfId!);
                readReady(d, state, last);
                lastStates.set(context.selfId!, state);
                if (!last || !settings.offlineRemovals) break;
                const { relationships, guilds, groups } = last;
                for (const [id, name] of guilds) if (settings.servers && !state.guilds.has(id)) notify(`You are no longer in the server ${name}.`);
                for (const [id, name] of groups) if (settings.groups && !state.groups.has(id)) notify(`You are no longer in the group ${name}.`);
                for (const [id, type] of relationships) {
                    if (state.relationships.has(id)) continue;
                    report(lostRelationship(id, type, context, name => type === FRIEND ? `You are no longer friends with ${name}.` : `Friend request from ${name} has been revoked.`));
                }
                break;
            }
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
                break;
            case "CHANNEL_DELETE": {
                const id = String(d.id), name = state.groups.get(id);
                if (!name) break;
                state.groups.delete(id);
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
                report(lostRelationship(id, type, context, name => type === FRIEND ? `${name} removed you as a friend.` : `A friend request from ${name} has been removed.`));
            }
        }
    }
});
