/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { changeableParts, keepOriginal, shownMessages } from "./shared/messages.ts";

const MAX_EMBEDS = 10;
/** Of a message, whose embeds the client then does not show. */
const EMBEDS_SUPPRESSED = 1 << 2;
const IS_REMIX = 1 << 2;
const IS_ANIMATED = 1 << 5;

/** Any other mark is about a cover, such as that of a spoiler or of what Discord finds sensitive. An embed would not have it. */
const canMove = (file: any) => file.content_type?.startsWith("image/") && !(file.flags & ~(IS_REMIX | IS_ANIMATED)) && !file.filename.startsWith("SPOILER_");

const toEmbed = ({ url, proxy_url, width, height, content_type, content_scan_version, description, placeholder, placeholder_version, flags }: any) => ({
    type: "image", url,
    thumbnail: { url, proxy_url, width, height, content_type, description, placeholder, placeholder_version, flags },
    ...content_scan_version !== undefined && { content_scan_version }
});

export default definePhoenixPlugin({
    name: "NoMosaic",
    description: "Shows the images of other people's messages below each other instead of as a mosaic. Spoilers, images that Discord covers and videos stay as they are. Do not use it if you turned off embeds in Discord's chat settings, as these images are embeds then",
    authors: ["n3k4a-Edu", "AutumnVN"],
    vencord: "NoMosaic",
    ...shownMessages((message, context) => {
        for (const part of changeableParts(message, context)) {
            const images = part.attachments?.filter(canMove) ?? [], embeds = part.embeds ?? [];
            if ((message.flags | part.flags) & EMBEDS_SUPPRESSED || images.length < 2 || embeds.length + images.length > MAX_EMBEDS) continue;
            keepOriginal(part);
            part.attachments = part.attachments.filter((file: any) => !canMove(file));
            part.embeds = [...images.map(toEmbed), ...embeds];
        }
    })
});
