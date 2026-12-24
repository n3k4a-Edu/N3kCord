/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { Item } from "../../engine/cache.ts";
import { withStringIds } from "../../engine/etf.ts";
import type { Context, Frame } from "../../engine/types.ts";
import { perAccount } from "../_shared.ts";

export const isMuted = (entry: Item | undefined) => !!entry?.muted && !(Date.parse(entry.mute_config?.end_time) <= Date.now());

/** The user's notification settings for servers and channels. Add the events to the plugin's `dispatches` and call `onDispatch` with them. */
export function notificationSettings() {
    const entriesOf = perAccount(() => new Map<string, Item>());
    const entryOf = (context: Context<any>, guildId: string | null) => entriesOf(context).get(guildId ?? "@");
    const overrideOf = (context: Context<any>, guildId: string | null, channelId: unknown): Item | undefined =>
        entryOf(context, guildId)?.channel_overrides?.find((override: Item) => override.channel_id === channelId);
    return {
        dispatches: ["READY", "USER_GUILD_SETTINGS_UPDATE"],
        onDispatch({ t, d }: Frame, context: Context<any>) {
            if (t !== "READY" && t !== "USER_GUILD_SETTINGS_UPDATE") return;
            const entries = t === "READY" ? d.user_guild_settings?.entries ?? d.user_guild_settings : [d];
            if (Array.isArray(entries)) for (const entry of entries) entriesOf(context).set(String(entry.guild_id ?? "@"), withStringIds(entry));
        },
        entryOf,
        overrideOf,
        isChannelMuted: (context: Context<any>, guildId: string | null, channelId: string) => isMuted(overrideOf(context, guildId, channelId))
    };
}
