/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { idList } from "./shared/state.ts";

export default definePhoenixPlugin({
    name: "SilentTyping",
    description: "Hide that you are typing",
    authors: ["V", "rini", "Im_Banana"],
    vencord: "SilentTyping",
    settings: {
        showTypingIn: { type: "string", description: "Comma-separated list of channel IDs to always show typing in", default: "" }
    },
    requests: /^POST \/channels\/\d+\/typing$/,

    onRequest({ route }, { settings }) {
        if (!idList(settings.showTypingIn).has(route.split("/")[2])) return { status: 204, body: null };
    }
});
