/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";

const gameEvents = new Set(["launch_game", "running_game_heartbeat"]);
const streamEvents = new Set(["media_session_joined", "video_stream_started", "video_stream_ended"]);

function isBadgeEvent({ type, properties }: { type: string; properties?: Record<string, unknown>; }) {
    return gameEvents.has(type) || streamEvents.has(type) && properties?.context === "stream" && properties.participant_type !== "receiver";
}

export default definePhoenixPlugin({
    name: "NoTrack",
    description: "Disable Discord's tracking (analytics/'science') and metrics",
    authors: ["Cynosphere", "V", "Nuckyz", "arrow", "Cramber"],
    vencord: "NoTrack",
    settings: {
        allowBadgeTracking: {
            type: "boolean",
            description: "Still send the events needed for badges to track your progress (eg: hours played, hours streamed)",
            default: true
        }
    },
    requests: /^POST \/(?:science|metrics(?:\/v2)?|error-reporting-proxy\/\w+)$/,

    onRequest({ route, body }, { settings }) {
        if (route === "/science" && settings.allowBadgeTracking && Array.isArray(body?.events)) {
            body.events = body.events.filter(isBadgeEvent);
            if (body.events.length) return;
        }
        return { status: 204, body: null };
    }
});
