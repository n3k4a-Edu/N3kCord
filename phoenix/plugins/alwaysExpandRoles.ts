/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { PROFILE } from "./shared/profiles.ts";
import { window } from "./shared/window.ts";

export default definePhoenixPlugin({
    name: "AlwaysExpandRoles",
    description: "Expands the list of roles when you open someone's profile. Not seen in Phoenix's main window yet",
    authors: ["n3k4a-Edu", "surgedevs"],
    vencord: "AlwaysExpandRoles",
    settings: {
        button: { type: "string", description: "What the button is called in the language of your Discord. Several names are separated by |", default: "View All Roles" },
        heading: { type: "string", description: "What the heading above the roles is called in the language of your Discord", default: "Roles" }
    },
    responses: PROFILE,

    start: context => window.start(context, "roles"),
    stop: window.stop,
    // The client asks for a profile when it opens one
    onResponse({ status }, { settings }) {
        if (status === 200) window.say("roles", settings.button, settings.heading.trim());
    }
});
