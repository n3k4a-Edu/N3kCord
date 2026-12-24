/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { NEW_MESSAGE, outgoingMessage } from "./shared/messages.ts";

const SUPPRESS_NOTIFICATIONS = 1 << 12;

export default definePhoenixPlugin({
    name: "SilentMessageToggle",
    description: "Sends all your messages silently for as long as it is on, as if they started with @silent",
    authors: ["Nuckyz", "CatNoir"],
    vencord: "SilentMessageToggle",
    requests: NEW_MESSAGE,

    onRequest(request) {
        const message = outgoingMessage(request);
        if (message) message.flags = (message.flags ?? 0) | SUPPRESS_NOTIFICATIONS;
    }
});
