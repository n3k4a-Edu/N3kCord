/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { Context, Frame, RestRequest } from "../../engine/types.ts";
import { perAccount } from "../_shared.ts";

const CALL_CONNECT = 13;
const GUILD_SUBSCRIPTIONS = 14;
const GUILD_SUBSCRIPTIONS_BULK = 37;

export interface Opened { channelId: string; /** Null in a direct message. */ guildId: string | null; }

/**
 * Follows which channel the user looks at. The client does not say it as such, but it asks Discord for the member list of
 * the channel, for the call in a direct message, and for the history of a channel that it did not have open yet.
 * Needs `needsCache`. Spread `hooks` into the plugin. `onChange` is called when it is another channel.
 */
export function openedChannel(onChange: (opened: Opened, context: Context<any>) => void = () => { }) {
    const stateOf = perAccount(() => ({ opened: null as Opened | null, lists: new Map<string, string>() }));

    function open(channelId: string, guildId: string | null | undefined, context: Context<any>) {
        const state = stateOf(context);
        if (guildId === undefined || state.opened?.channelId === channelId) return;
        state.opened = { channelId, guildId };
        onChange(state.opened, context);
    }
    /** The channels whose member list the client wants in a server. The one that is new is the one it opened. */
    function subscribe(guildId: string, channels: any, context: Context<any>) {
        const { lists } = stateOf(context), ids = Object.keys(channels ?? {}), wanted = ids.join();
        if (!ids.length || lists.get(guildId) === wanted && stateOf(context).opened?.guildId === guildId) return;
        const before = lists.get(guildId)?.split(",") ?? [];
        lists.set(guildId, wanted);
        open(ids.findLast(id => !before.includes(id)) ?? ids.at(-1)!, guildId, context);
    }

    return {
        current: (context: Context<any>) => stateOf(context).opened,
        hooks: {
            sends: [CALL_CONNECT, GUILD_SUBSCRIPTIONS, GUILD_SUBSCRIPTIONS_BULK],
            requests: /^GET \/channels\/\d+\/messages$/,
            onSend({ op, d }: Frame, context: Context<any>) {
                if (op === CALL_CONNECT) {
                    const id = String(d?.channel_id);
                    if (context.cache.channels.get(id)?.guild_id === null) open(id, null, context);
                } else if (op === GUILD_SUBSCRIPTIONS) {
                    if (d?.guild_id != null) subscribe(String(d.guild_id), d.channels, context);
                } else {
                    for (const [guildId, { channels }] of Object.entries<any>(d?.subscriptions ?? {})) subscribe(guildId, channels, context);
                }
            },
            onRequest({ route, query }: RestRequest, context: Context<any>) {
                // Scrolling and jumping ask for a part of the history
                if (query.has("before") || query.has("after")) return;
                const id = route.split("/")[2];
                open(id, context.cache.channels.get(id)?.guild_id, context);
            }
        }
    };
}
