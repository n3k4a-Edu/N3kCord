/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin, type Settings, type Values } from "../engine/types.ts";

const settings = {
    ignorePlaying: {
        type: "boolean",
        description: "Ignore all playing activities (usually games and Rich Presence)",
        default: false
    },
    ignoreStreaming: {
        type: "boolean",
        description: "Ignore all streaming activities",
        default: false
    },
    ignoreListening: {
        type: "boolean",
        description: "Ignore all listening activities (usually Spotify)",
        default: false
    },
    ignoreWatching: {
        type: "boolean",
        description: "Ignore all watching activities",
        default: false
    },
    ignoreCompeting: {
        type: "boolean",
        description: "Ignore all competing activities",
        default: false
    },
    listMode: {
        type: "select",
        description: "Whether the activities in the list below are always shown or always hidden",
        default: "whitelist",
        options: [
            { label: "Whitelist", value: "whitelist" },
            { label: "Blacklist", value: "blacklist" }
        ]
    },
    idsList: {
        type: "string",
        description: "Application ids for the list, separated by commas",
        default: ""
    }
} satisfies Settings;

function isIgnored(activity: any, values: Values<typeof settings>) {
    const id = activity?.application_id;
    if (id != null && values.idsList.split(",").some(listed => listed.trim() === String(id))) {
        return values.listMode === "blacklist";
    }
    switch (activity?.type) {
        case 0: return values.ignorePlaying;
        case 1: return values.ignoreStreaming;
        case 2: return values.ignoreListening;
        case 3: return values.ignoreWatching;
        case 5: return values.ignoreCompeting;
    }
    return false;
}

// Vencord filters the client's list of activities. Here the presence is filtered on its way to Discord. The id list
// takes the place of the switches that Vencord adds to the Registered Games page.
export default definePhoenixPlugin({
    name: "IgnoreActivities",
    description: "Hides chosen activities from your status",
    authors: ["n3k4a-Edu", "Nuckyz", "Cookie"],
    vencord: "IgnoreActivities",
    settings,
    sends: [3],

    onSend({ d }, context) {
        if (Array.isArray(d?.activities)) d.activities = d.activities.filter((activity: any) => !isIgnored(activity, context.settings));
    }
});
