/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { perAccount } from "./_shared.ts";

const GROUP_DM = 3;
const SUPPRESS_NOTIFICATIONS = 1 << 12;

const stateOf = perAccount(() => ({ groups: new Set<string>(), unread: new Set<string>() }));

export default definePhoenixPlugin({
    name: "OnePingPerDM",
    description: "If unread messages are sent by a user in DMs multiple times, you'll only receive one ping. Read the messages to reset the limit",
    authors: ["ProffDea"],
    vencord: "OnePingPerDM",
    settings: {
        channelToAffect: {
            type: "select", description: "Select the type of DM for the plugin to affect", default: "both_dms",
            options: [{ label: "Both", value: "both_dms" }, { label: "User DMs", value: "user_dm" }, { label: "Group DMs", value: "group_dm" }]
        },
        allowMentions: { type: "boolean", description: "Receive audio pings for @mentions", default: false },
        allowEveryone: { type: "boolean", description: "Receive audio pings for @everyone and @here in group DMs", default: false }
    },
    dispatches: ["READY", "CHANNEL_CREATE", "MESSAGE_CREATE", "MESSAGE_ACK"],
    requests: /^POST \/(?:channels\/\d+\/messages\/\d+\/ack|read-states\/ack-bulk)$/,

    onRequest({ route, body }, context) {
        const { unread } = stateOf(context);
        if (route.startsWith("/channels/")) {
            // "Mark unread" uses the same request.
            if (body?.manual) unread.add(route.split("/")[2]);
            else unread.delete(route.split("/")[2]);
        }
        else for (const { channel_id } of body?.read_states ?? []) unread.delete(String(channel_id));
    },

    onDispatch({ t, d }, context) {
        const { groups, unread } = stateOf(context), { settings } = context;
        if (t === "READY") {
            const channels = d.private_channels ?? [], ids = new Set(channels.map((channel: any) => String(channel.id)));
            unread.clear();
            for (const { id, type } of channels) if (type === GROUP_DM) groups.add(String(id));
            for (const { id, mention_count } of d.read_state?.entries ?? d.read_state ?? [])
                if (mention_count > 0 && ids.has(String(id))) unread.add(String(id));
        }
        else if (t === "CHANNEL_CREATE") {
            if (d.type === GROUP_DM) groups.add(String(d.id));
        }
        else if (t === "MESSAGE_ACK") {
            if (d.manual) unread.add(String(d.channel_id));
            else unread.delete(String(d.channel_id));
        }
        else if (!d.guild_id) {
            const channel = String(d.channel_id), self = context.selfId;
            if (String(d.author.id) === self) return void unread.delete(channel);
            const wasUnread = unread.has(channel);
            unread.add(channel);

            const isGroup = d.channel_type === GROUP_DM || groups.has(channel);
            if (!wasUnread
                || settings.channelToAffect === (isGroup ? "user_dm" : "group_dm")
                || settings.allowMentions && d.mentions?.some((user: any) => String(user.id) === self)
                || settings.allowEveryone && d.mention_everyone) return;
            d.flags = (d.flags ?? 0) | SUPPRESS_NOTIFICATIONS;
        }
    }
});
