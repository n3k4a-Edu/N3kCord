/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { PROFILE } from "./shared/profiles.ts";
import { window } from "./shared/window.ts";

/** Fewer than this fit without a button. */
const MIN_ROLES = 4;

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
    // The client asks for a profile when it opens one. With few roles there is no button, and then none may be looked for,
    // as a bot could have put one with this name into a message. When both are there, neither is pressed
    onResponse({ status, body }, { settings }) {
        if (status === 200 && body?.guild_member?.roles?.length >= MIN_ROLES) window.say("roles", settings.button, settings.heading.trim());
    }
});
