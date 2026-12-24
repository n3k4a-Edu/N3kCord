/*
 * Vencord, a Discord client mod
 * Copyright (c) 2025 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { addNote, changeableParts, shownMessages } from "./shared/messages.ts";

const IMAGE = /\.(?:png|jpg|jpeg|gif|webp|avif)$/i;
const GIF_HOST = /^(?:.+?\.)?(?:tenor|giphy|imgur)\.com$/i;

function titleOf(address: unknown, showFullUrl: boolean) {
    if (typeof address !== "string" || !URL.canParse(address)) return null;
    const { hostname, pathname } = new URL(address), isGif = GIF_HOST.test(hostname);
    if (!isGif && !IMAGE.test(pathname)) return null;
    return isGif || showFullUrl ? `<${address}>` : `\`${pathname.split("/").pop()}\``;
}

export default definePhoenixPlugin({
    name: "ImageFilename",
    description: "Shows the file name of images, and the link of GIFs, in small text below other people's messages. In Vencord it appears when you hover over them",
    authors: ["n3k4a-Edu", "V"],
    vencord: "ImageFilename",
    settings: {
        showFullUrl: { type: "boolean", description: "Show the full URL of the image instead of just the file name. Always enabled for GIFs because they usually have no meaningful file name", default: false }
    },
    ...shownMessages((message, context) => {
        const { showFullUrl } = context.settings as { showFullUrl: boolean; };
        for (const part of changeableParts(message, context)) {
            const links = (part.embeds ?? []).filter(({ type }: any) => type === "image" || type === "gifv").map(({ url }: any) => url);
            const titles = [...(part.attachments ?? []).map(({ url }: any) => url), ...links]
                // Discord hides a link only when there is nothing else in the message
                .filter(address => part.content === address || !part.content?.includes(address))
                .map(address => titleOf(address, showFullUrl)).filter(title => title !== null);
            for (const file of part.attachments ?? []) if (IMAGE.test(file.filename)) file.description ||= file.filename;
            if (titles.length && typeof part.content === "string") addNote(part, titles.join("\n"));
        }
    })
});
