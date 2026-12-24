/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin } from "../engine/types.ts";

async function applyDefaults(guild: string, context: Context<any>) {
    const settings = context.settings as any;
    const { status } = await context.rest("PATCH", `/users/@me/guilds/${guild}/settings`, {
        muted: settings.guild,
        suppress_everyone: settings.everyone,
        suppress_roles: settings.role,
        mute_scheduled_events: settings.events,
        notify_highlights: settings.highlights ? 1 : 0,
        ...settings.messages !== "3" && { message_notifications: Number(settings.messages) }
    });
    if (status >= 300) throw new Error();
}

const apply = (guild: unknown, context: Context<any>) =>
    void applyDefaults(String(guild), context).catch(() => context.log("The settings for a new server could not be saved."));

export default definePhoenixPlugin({
    name: "NewGuildSettings",
    description: "Automatically mute new servers and change various other settings upon joining. It does not show all channels, as Vencord's does",
    authors: ["Glitchy", "Nuckyz", "carince", "Mopi", "GabiRP"],
    vencord: "NewGuildSettings",
    automatic: "Changes your notification settings for each server you join",
    settings: {
        guild: { type: "boolean", description: "Mute Guild automatically", default: true },
        messages: {
            type: "select", description: "Server Notification Settings", default: "3",
            options: [
                { label: "All messages", value: "0" },
                { label: "Only @mentions", value: "1" },
                { label: "Nothing", value: "2" },
                { label: "Server default", value: "3" }
            ]
        },
        everyone: { type: "boolean", description: "Suppress @everyone and @here", default: true },
        role: { type: "boolean", description: "Suppress All Role @mentions", default: true },
        highlights: { type: "boolean", description: "Suppress Highlights automatically", default: true },
        events: { type: "boolean", description: "Mute New Events automatically", default: true }
    },
    dispatches: ["GUILD_JOIN_REQUEST_UPDATE"],
    responses: /^(?:POST \/invites\/[^/]+|PUT \/guilds\/\d+\/members\/@me)$/,

    onResponse({ method, route, query, status, body }, context) {
        if (status < 200 || status >= 300) return;
        if (method === "PUT") {
            if (query.get("lurker") !== "true") apply(route.split("/")[2], context);
        } else if (body?.guild?.id && body.new_member !== false) apply(body.guild.id, context);
    },

    onDispatch({ d }, context) {
        if (d.status === "APPROVED" && String(d.request?.user_id) === context.selfId) apply(d.guild_id, context);
    }
});
