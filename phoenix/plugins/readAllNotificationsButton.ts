/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin } from "../engine/types.ts";
import { idToTime, perAccount, refusalOf, wait } from "./_shared.ts";
import { can } from "./shared/roles.ts";

const THREADS = [10, 11, 12];
/** What Discord takes at once. */
const MAX_PER_CALL = 100;
const PAUSE_MS = 1000;
const OWN_ACK = /^\/channels\/(\d+)\/messages\/(\d+)\/ack$/;
const BULK_ACK = "/read-states/ack-bulk";

interface State {
    /** The last message read in each channel. Null before READY. */
    read: Map<string, string> | null;
    /** Discord only sent what changed since the client's last start. */
    isPartial: boolean;
    /** The newest message in each server channel, where it is newer than what the channel says. */
    latest: Map<string, string>;
    version?: number;
    isRunning: boolean;
}
const stateOf = perAccount<State>(() => ({ read: null, isPartial: false, latest: new Map(), isRunning: false }));

function start(state: State, d: any) {
    const { read_state: states } = d, entries = Array.isArray(states) ? states : states?.entries ?? [];
    // Other types are for things like events, and not for channels
    state.read = new Map(entries.filter((entry: any) => !entry.read_state_type).map((entry: any) => [String(entry.id), String(entry.last_message_id ?? 0)]));
    state.isPartial = !!states?.partial;
    state.version = states?.version;
}

function unreadChannels(context: Context) {
    const { cache, selfId } = context, { read, latest, isPartial } = stateOf(context);
    const unread: { channel_id: string; message_id: string; read_state_type: 0; }[] = [];
    let unknown = 0;
    for (const [id, channel] of cache.channels) {
        const guildId: string | null = channel.guild_id;
        // Discord sends `member` with the threads that the user joined
        if (!guildId || THREADS.includes(channel.type) && !channel.member) continue;
        const seen = latest.get(id) ?? "0", known = String(channel.last_message_id ?? 0), last = BigInt(seen) > BigInt(known) ? seen : known;
        const readUntil = read!.get(id);
        if (last === "0" || readUntil !== undefined && BigInt(last) <= BigInt(readUntil)) continue;
        if (!can(context, "VIEW_CHANNEL", guildId, id)) continue;
        if (readUntil === undefined) {
            if (isPartial) {
                unknown++;
                continue;
            }
            // Never opened, and everything from before the user joined counts as read
            const joined = Date.parse(cache.member(guildId, selfId!)?.joined_at ?? "");
            if (idToTime(last) <= joined) continue;
        }
        unread.push({ channel_id: id, message_id: last, read_state_type: 0 });
    }
    return { unread, unknown };
}

export default definePhoenixPlugin({
    name: "ReadAllNotificationsButton",
    description: "Send .readall to read all server notifications at once. Direct messages stay as they are. A command instead of a button above the server list. After switching this on, restart Discord once",
    authors: ["n3k4a-Edu", "kemo"],
    vencord: "ReadAllNotificationsButton",
    needsCache: true,
    dispatches: ["READY", "MESSAGE_CREATE", "MESSAGE_ACK", "CHANNEL_UNREAD_UPDATE", "PASSIVE_UPDATE_V2"],
    requests: /^POST \/(?:channels\/\d+\/messages\/\d+\/ack|read-states\/ack-bulk)$/,

    onDispatch({ t, d }, context) {
        const state = stateOf(context), { read, latest } = state;
        if (t === "READY") {
            start(state, d);
        } else if (t === "MESSAGE_ACK") {
            read?.set(String(d.channel_id), String(d.message_id ?? 0));
            state.version = d.version ?? state.version;
        } else if (t === "MESSAGE_CREATE") {
            if (d.guild_id == null) return;
            latest.set(String(d.channel_id), String(d.id));
            // Writing something reads the channel
            if (String(d.author?.id) === context.selfId) read?.set(String(d.channel_id), String(d.id));
        } else {
            // Discord sends no messages of large servers that the user did not open, only which one is the last
            for (const { id, last_message_id: last } of d.channel_unread_updates ?? d.updated_channels ?? []) if (last) latest.set(String(id), String(last));
        }
    },
    onRequest({ route, body }, context) {
        const { read } = stateOf(context), [, channelId, messageId] = OWN_ACK.exec(route) ?? [];
        if (channelId) read?.set(channelId, messageId);
        else for (const { channel_id: id, message_id: message, read_state_type: type } of body?.read_states ?? []) if (!type) read?.set(String(id), String(message));
    },

    commands: [{
        name: "readall",
        description: "Marks everything in your servers as read",
        async run(_args, context) {
            const state = stateOf(context);
            if (!state.read) return "This plugin was switched on after Discord connected, so it does not know yet what you read. Restart Discord first.";
            if (state.isRunning) return "This is still running.";
            state.isRunning = true;
            try {
                const { unread, unknown } = unreadChannels(context);
                const count = (channels: number) => `${channels} channel${channels === 1 ? "" : "s"}`;
                for (let at = 0; at < unread.length; at += MAX_PER_CALL) {
                    if (at) await wait(context, PAUSE_MS);
                    const part = unread.slice(at, at + MAX_PER_CALL);
                    const refusal = refusalOf(await context.rest("POST", BULK_ACK, { read_states: part }));
                    if (refusal) return `${refusal}\n${count(at)} of ${unread.length} were marked as read.`;
                    for (const { channel_id, message_id } of part) {
                        state.read.set(channel_id, message_id);
                        context.dispatch("MESSAGE_ACK", { channel_id, message_id, ...state.version !== undefined && { version: state.version } });
                    }
                }
                const left = unknown ? `\n-# Discord did not say whether you read ${count(unknown)}, so nothing was done there.` : "";
                return `${unread.length ? `Marked ${count(unread.length)} as read.` : "There is nothing unread in your servers."}${left}`;
            } finally {
                state.isRunning = false;
            }
        }
    }]
});
