/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin, type Values } from "../engine/types.ts";

const FORUM = 15, MEDIA = 16;

function override(channel: any, settings: Values<any>) {
    if (channel.type !== FORUM && channel.type !== MEDIA) return;
    channel.default_sort_order = Number(settings.defaultSortOrder);
    if (channel.type === FORUM) channel.default_forum_layout = Number(settings.defaultLayout);
}

export default definePhoenixPlugin({
    name: "OverrideForumDefaults",
    description: "Allows you to override default forum layout/sort order. you can still change it on a per-channel basis. Restart Discord after a change",
    authors: ["Inbestigator"],
    vencord: "OverrideForumDefaults",
    settings: {
        defaultLayout: {
            type: "select", description: "Which layout to use as default", default: "1",
            options: [{ label: "List", value: "1" }, { label: "Gallery", value: "2" }]
        },
        defaultSortOrder: {
            type: "select", description: "Which sort order to use as default", default: "0",
            options: [{ label: "Recently Active", value: "0" }, { label: "Date Posted", value: "1" }]
        }
    },
    dispatches: ["READY", "GUILD_CREATE", "CHANNEL_CREATE", "CHANNEL_UPDATE"],

    onDispatch({ t, d }, { settings }) {
        const guilds = t === "READY" ? d.guilds ?? [] : t === "GUILD_CREATE" ? [d] : [];
        const channels = guilds.length || t === "READY"
            ? guilds.flatMap((guild: any) => guild.channels ?? guild.partial_updates?.channels ?? [])
            : [d];
        for (const channel of channels) override(channel, settings);
    }
});
