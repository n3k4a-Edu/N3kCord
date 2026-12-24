/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { changeableParts, shownMessages } from "./shared/messages.ts";
import { isDiscordFile } from "./shared/system.ts";

const CDN = "cdn.discordapp.com";

export default definePhoenixPlugin({
    name: "FixImagesQuality",
    description: "Loads the original of pictures in other people's messages instead of a smaller copy. This takes more memory, and animated ones may always play. Discord's own copy is used for pictures above the size limit",
    authors: ["n3k4a-Edu", "Nuckyz", "V"],
    vencord: "FixImagesQuality",
    settings: {
        maxSize: { type: "number", description: "Biggest picture to load as the original, in MB", default: 8, min: 1, max: 100 }
    },
    ...shownMessages((message, context) => {
        const { maxSize } = context.settings as { maxSize: number; };
        for (const file of changeableParts(message, context).flatMap(part => part.attachments ?? [])) {
            if (!file.content_type?.startsWith("image/") || !(file.size <= maxSize * 1_000_000)) continue;
            // This host gives the file as it is, whatever size is asked for
            if (isDiscordFile(file.url) && new URL(file.url).host === CDN) file.proxy_url = file.url;
        }
    })
});
