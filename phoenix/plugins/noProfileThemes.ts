/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";

export default definePhoenixPlugin({
    name: "NoProfileThemes",
    description: "Completely removes Nitro profile themes from everyone but yourself",
    authors: ["TheKodeToad"],
    vencord: "NoProfileThemes",
    responses: /^GET \/users\/\d+\/profile$/,

    onResponse({ route, body }, context) {
        const self = context.selfId;
        // The profile editor uses the same response, so your own colours must not be lost.
        if (!self || route.split("/")[2] === self) return;
        for (const profile of [body?.user_profile, body?.guild_member_profile])
            if (profile?.theme_colors) profile.theme_colors = null;
    }
});
