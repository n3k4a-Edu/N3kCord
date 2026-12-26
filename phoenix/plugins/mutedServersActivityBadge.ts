/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin, type OverlayItem, type Settings } from "../engine/types.ts";
import { perAccount } from "./_shared.ts";
import { isMuted, notificationSettings } from "./shared/notifications.ts";
import { CORNERS } from "./shared/overlay.ts";
import { can } from "./shared/roles.ts";

const UPDATE_MS = 500;
const MAX_SERVERS = 5;

const settings = {
    corner: {
        type: "select",
        description: "Where to show it",
        default: "top-left",
        options: CORNERS
    }
} satisfies Settings;
type BadgeContext = Context<typeof settings>;

const notifications = notificationSettings();
const accounts = perAccount(() => ({ drawAt: 0 }));

function draw(context: BadgeContext) {
    const { cache, overlay, settings: { corner } } = context, people = new Map<string, number>();
    for (const { guild_id: guildId, channel_id: channelId } of cache.voiceStates.values()) {
        if (guildId && isMuted(notifications.entryOf(context, guildId)) && can(context, "VIEW_CHANNEL", guildId, channelId)) people.set(guildId, (people.get(guildId) ?? 0) + 1);
    }
    if (!people.size) return overlay.hide("servers");
    const servers = [...people].sort(([, a], [, b]) => b - a);
    const lines = servers.slice(0, MAX_SERVERS).map(([id, count]) => `${cache.guilds.get(id)?.name}: ${count}`);
    if (servers.length > MAX_SERVERS) lines.push(`and ${servers.length - MAX_SERVERS} more`);
    overlay.show({ id: "servers", place: corner as OverlayItem["place"], text: ["In voice in muted servers", ...lines].join("\n") });
}

export default definePhoenixPlugin({
    name: "MutedServersActivityBadge",
    description: "Shows which of your muted servers have people in voice, and how many. It is a list in a corner of the window instead of a badge on the server. Restart Discord after switching it on",
    authors: ["n3k4a-Edu", "NiNoX"],
    vencord: "MutedServersActivityBadge",
    settings,
    needsCache: true,
    dispatches: [
        ...notifications.dispatches, "READY_SUPPLEMENTAL", "VOICE_STATE_UPDATE", "VOICE_STATE_UPDATE_BATCH", "PASSIVE_UPDATE_V2",
        "GUILD_CREATE", "GUILD_UPDATE", "GUILD_DELETE", "CHANNEL_UPDATE", "CHANNEL_DELETE"
    ],

    onSettingsChange: draw,

    onDispatch(frame, context) {
        notifications.onDispatch(frame, context);
        // Big servers send many of these at once
        const account = accounts(context);
        if (Date.now() < account.drawAt) return;
        account.drawAt = Date.now() + UPDATE_MS;
        context.after(UPDATE_MS, () => draw(context));
    }
});
