/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { withStringIds } from "./etf.ts";
import { readFields, writeFields } from "./proto.ts";

const MAX_USERS = 20_000;
const MAX_MEMBERS = 20_000;
/** Lists in a server that are kept apart from it or not at all. */
const LISTS = [
    "properties", "partial_updates", "channels", "threads", "roles", "members", "voice_states", "presences", "emojis", "stickers",
    "soundboard_sounds", "stage_instances", "guild_scheduled_events", "activity_instances", "embedded_activities"
];

/** A Discord object. Ids in it are strings, also on an ETF connection. */
export type Item = Record<string, any>;
export interface CachedGuild extends Item {
    id: string;
    roles: Map<string, Item>;
    /** False when Discord only sent what changed since the client's last start. Ask Discord then instead of relying on what is missing. */
    isComplete: boolean;
}

/**
 * What Discord told an account since it connected, as it was before plugins changed it. All keys and ids are strings.
 * Plugins share these objects, so they have to copy what they want to change.
 */
export interface Cache {
    /** The user's own account. */
    readonly me: Item | null;
    /** Which of the account's sessions this client is, as in voice states. */
    readonly sessionId: string | null;
    readonly guilds: ReadonlyMap<string, CachedGuild>;
    /** Channels, threads and private channels. `guild_id` is null in private ones, which have `recipient_ids`. */
    readonly channels: ReadonlyMap<string, Item>;
    /** Everyone seen in a member list, friend list or private channel, up to 20000. */
    readonly users: ReadonlyMap<string, Item>;
    /** Friends (type 1), blocked users (2) and requests (3 from them, 4 to them), and ignored users (`user_ignored`). */
    readonly relationships: ReadonlyMap<string, Item>;
    /** Who is in voice, by user. */
    readonly voiceStates: ReadonlyMap<string, Item>;
    /** The account settings, see proto.ts. */
    readonly settings: Buffer | null;
    /** A member with `user_id`, `nick` and `roles`, if Discord sent it. The user's own membership is always there. */
    member(guildId: string, userId: string): Item | undefined;
}

/** The events that the cache is made from. */
export const CACHE_EVENTS = new Set([
    "READY", "READY_SUPPLEMENTAL", "GUILD_CREATE", "GUILD_UPDATE", "GUILD_DELETE", "GUILD_ROLE_CREATE", "GUILD_ROLE_UPDATE", "GUILD_ROLE_DELETE",
    "GUILD_MEMBER_ADD", "GUILD_MEMBER_UPDATE", "GUILD_MEMBER_REMOVE", "GUILD_MEMBERS_CHUNK", "GUILD_MEMBER_LIST_UPDATE",
    "CHANNEL_CREATE", "CHANNEL_UPDATE", "CHANNEL_DELETE", "CHANNEL_RECIPIENT_ADD", "CHANNEL_RECIPIENT_REMOVE",
    "THREAD_CREATE", "THREAD_UPDATE", "THREAD_DELETE", "THREAD_LIST_SYNC",
    "RELATIONSHIP_ADD", "RELATIONSHIP_UPDATE", "RELATIONSHIP_REMOVE", "USER_UPDATE",
    "VOICE_STATE_UPDATE", "VOICE_STATE_UPDATE_BATCH", "PASSIVE_UPDATE_V2", "CALL_CREATE", "USER_SETTINGS_PROTO_UPDATE"
]);

const idOf = (value: any) => value == null ? null : String(value);
const without = (item: Item, keys: string[]) => Object.fromEntries(Object.entries(item).filter(([key]) => !keys.includes(key)));

function limit(map: Map<string, unknown>, size: number) {
    if (map.size > size) map.delete(map.keys().next().value!);
}

export function createCache() {
    let me: Item | null = null, sessionId: string | null = null, settings: Buffer | null = null;
    const guilds = new Map<string, CachedGuild>();
    const channels = new Map<string, Item>();
    const users = new Map<string, Item>();
    const relationships = new Map<string, Item>();
    const voiceStates = new Map<string, Item>();
    const members = new Map<string, Item>();
    /** The user's own, by server. */
    const own = new Map<string, Item>();

    function addUser(user: any) {
        const id = idOf(user?.id);
        if (id === null || typeof user.username !== "string") return;
        const known = users.get(id);
        users.delete(id);
        users.set(id, { ...known, ...withStringIds(user) });
        limit(users, MAX_USERS);
    }

    function addMember(guildId: string, member: any) {
        const id = idOf(member?.user?.id ?? member?.user_id);
        if (id === null) return;
        addUser(member.user);
        const isOwn = id === me?.id, key = isOwn ? guildId : `${guildId}:${id}`, map = isOwn ? own : members;
        const known = map.get(key);
        map.delete(key);
        map.set(key, { ...known, ...withStringIds(without(member, ["user", "presence"])), user_id: id });
        if (!isOwn) limit(members, MAX_MEMBERS);
    }

    function addChannel(channel: any, guildId = idOf(channel?.guild_id)) {
        const id = idOf(channel?.id);
        if (id === null) return;
        channel.recipients?.forEach(addUser);
        channels.set(id, {
            ...channels.get(id), ...withStringIds(without(channel, ["recipients"])), guild_id: guildId,
            ...channel.recipients && { recipient_ids: channel.recipients.map((user: any) => String(user.id)) }
        });
    }

    function addVoiceState(state: any, guildId = idOf(state?.guild_id), channelId = idOf(state?.channel_id)) {
        const id = idOf(state?.user_id);
        if (id === null) return;
        if (state.member && guildId) addMember(guildId, state.member);
        if (channelId) voiceStates.set(id, { ...withStringIds(without(state, ["member"])), guild_id: guildId, channel_id: channelId });
        // Someone who moves to another server can join there before they leave here
        else if (voiceStates.get(id)?.guild_id === guildId) voiceStates.delete(id);
    }

    function addGuild(guild: any, isUpdate = false) {
        const id = idOf(guild?.id);
        if (id === null || guild.unavailable) return;
        const known = guilds.get(id), changes = guild.partial_updates ?? {};
        const roles = Array.isArray(guild.roles) ? new Map<string, Item>() : known?.roles ?? new Map<string, Item>();
        for (const role of [...guild.roles ?? [], ...changes.roles ?? []]) roles.set(String(role.id), withStringIds(role));
        guilds.set(id, {
            ...known, ...withStringIds({ ...without(guild, LISTS), ...guild.properties && without(guild.properties, LISTS) }),
            // An update never has the channels
            id, roles, isComplete: known?.isComplete || !isUpdate && (guild.data_mode === undefined || guild.data_mode === "full")
        });
        for (const channel of [guild.channels, guild.threads, changes.channels].flatMap(list => list ?? [])) addChannel(channel, id);
        guild.members?.forEach((member: any) => addMember(id, member));
        guild.voice_states?.forEach((state: any) => addVoiceState(state, id));
    }

    function removeGuild(id: string) {
        guilds.delete(id);
        own.delete(id);
        for (const [key, channel] of channels) if (channel.guild_id === id) channels.delete(key);
        for (const [key, state] of voiceStates) if (state.guild_id === id) voiceStates.delete(key);
    }

    function start(d: any) {
        for (const map of [guilds, channels, users, relationships, voiceStates, members, own]) map.clear();
        me = withStringIds(d.user);
        sessionId = idOf(d.session_id);
        settings = typeof d.user_settings_proto === "string" ? Buffer.from(d.user_settings_proto, "base64") : null;
        addUser(d.user);
        d.users?.forEach(addUser);
        d.guilds?.forEach((guild: any, i: number) => {
            addGuild(guild);
            // One list for each server, in the same order
            for (const member of d.merged_members?.[i] ?? []) addMember(String(guild.id), member);
        });
        d.private_channels?.forEach((channel: any) => addChannel(channel, null));
        d.relationships?.forEach(addRelationship);
    }

    function addRelationship(relationship: any) {
        const id = idOf(relationship?.id);
        if (id === null) return;
        addUser(relationship.user);
        relationships.set(id, { ...relationships.get(id), ...withStringIds(without(relationship, ["user"])) });
    }

    function changeSettings({ settings: changed, partial }: any) {
        if (Number(changed?.type) !== 1 || typeof changed.proto !== "string") return;
        const next = Buffer.from(changed.proto, "base64");
        if (!partial || !settings) return void (settings = partial ? null : next);
        const fields = readFields(next), numbers = new Set(fields.map(({ no }) => no));
        settings = writeFields([...readFields(settings).filter(({ no }) => !numbers.has(no)), ...fields]);
    }

    function learn(t: string, d: any) {
        const guildId = idOf(d.guild_id);
        const guild = guildId === null ? undefined : guilds.get(guildId);
        const channel = channels.get(String(d.channel_id));
        switch (t) {
            case "READY": return start(d);
            case "READY_SUPPLEMENTAL":
                d.guilds?.forEach((extra: any, i: number) => {
                    const id = String(extra.id);
                    for (const member of d.merged_members?.[i] ?? []) addMember(id, member);
                    for (const state of extra.voice_states ?? []) addVoiceState(state, id);
                });
                return d.lazy_private_channels?.forEach((late: any) => addChannel(late, null));
            case "GUILD_CREATE":
            case "GUILD_UPDATE": return addGuild(d, t === "GUILD_UPDATE");
            case "GUILD_DELETE": return d.unavailable ? undefined : removeGuild(String(d.id));
            case "GUILD_ROLE_CREATE":
            case "GUILD_ROLE_UPDATE": return void guild?.roles.set(String(d.role.id), withStringIds(d.role));
            case "GUILD_ROLE_DELETE": return void guild?.roles.delete(String(d.role_id));
            case "GUILD_MEMBER_ADD":
            case "GUILD_MEMBER_UPDATE": return addMember(guildId!, withoutGuild(d));
            case "GUILD_MEMBER_REMOVE": return void members.delete(`${guildId}:${d.user?.id}`);
            case "GUILD_MEMBERS_CHUNK": return d.members?.forEach((member: any) => addMember(guildId!, member));
            case "GUILD_MEMBER_LIST_UPDATE":
                for (const { items = [], item } of d.ops ?? []) for (const entry of [...items, item]) if (entry?.member) addMember(guildId!, entry.member);
                return;
            case "CHANNEL_CREATE":
            case "CHANNEL_UPDATE":
            case "THREAD_CREATE":
            case "THREAD_UPDATE": return addChannel(d);
            case "CHANNEL_DELETE":
            case "THREAD_DELETE": return void channels.delete(String(d.id));
            case "CHANNEL_RECIPIENT_ADD":
                addUser(d.user);
                if (channel) channel.recipient_ids = [...new Set([...channel.recipient_ids ?? [], String(d.user.id)])];
                return;
            case "CHANNEL_RECIPIENT_REMOVE":
                if (channel) channel.recipient_ids = channel.recipient_ids?.filter((id: string) => id !== String(d.user.id));
                return;
            case "THREAD_LIST_SYNC": return d.threads?.forEach((thread: any) => addChannel(thread, guildId));
            case "RELATIONSHIP_ADD":
            case "RELATIONSHIP_UPDATE": return addRelationship(d);
            case "RELATIONSHIP_REMOVE": return void relationships.delete(String(d.id));
            case "USER_UPDATE":
                me = { ...me, ...withStringIds(d) };
                return addUser(d);
            case "VOICE_STATE_UPDATE": return addVoiceState(d);
            case "VOICE_STATE_UPDATE_BATCH": return d.voice_states?.forEach((state: any) => addVoiceState(state, guildId));
            case "PASSIVE_UPDATE_V2":
                for (const id of d.removed_voice_states ?? []) if (voiceStates.get(String(id))?.guild_id === guildId) voiceStates.delete(String(id));
                for (const member of d.updated_members ?? []) addMember(guildId!, member);
                return d.updated_voice_states?.forEach((state: any) => addVoiceState(state, guildId));
            case "CALL_CREATE": return d.voice_states?.forEach((state: any) => addVoiceState(state, null));
            case "USER_SETTINGS_PROTO_UPDATE": return changeSettings(d);
        }
    }
    const withoutGuild = (member: Item) => without(member, ["guild_id"]);

    const cache: Cache = {
        get me() { return me; },
        get sessionId() { return sessionId; },
        get settings() { return settings; },
        guilds, channels, users, relationships, voiceStates,
        member: (guildId, userId) => userId === me?.id ? own.get(guildId) : members.get(`${guildId}:${userId}`)
    };
    return { cache, learn };
}
