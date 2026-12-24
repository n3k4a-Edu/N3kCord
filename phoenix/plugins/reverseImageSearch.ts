/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { searchLinks } from "./_shared.ts";
import { filesIn } from "./shared/files.ts";
import { loadMessage, NOT_LOADED, withForwards } from "./shared/messages.ts";

const ENGINES = {
    Google: "https://lens.google.com/uploadbyurl?url=",
    Yandex: "https://yandex.com/images/search?rpt=imageview&url=",
    SauceNAO: "https://saucenao.com/search.php?url=",
    IQDB: "https://iqdb.org/?url=",
    Bing: "https://www.bing.com/images/search?view=detailv2&iss=sbi&q=imgurl:",
    TinEye: "https://www.tineye.com/search?url=",
    ImgOps: "https://imgops.com/start?url="
};
/** Stickers of this kind are animations made of shapes, not pictures. */
const LOTTIE = 3;
const GIF = 4;

function imagesIn(message: any): string[] {
    const parts = withForwards(message);
    return [
        ...filesIn(message).filter(({ content_type }) => content_type?.startsWith("image/")).map(({ url }) => url),
        ...parts.flatMap(({ embeds = [] }) => embeds).map(({ image, thumbnail }: any) => image?.url ?? thumbnail?.url),
        ...parts.flatMap(({ sticker_items = [] }) => sticker_items).filter(({ format_type }: any) => format_type !== LOTTIE)
            .map(({ id, format_type }: any) => `https://media.discordapp.net/stickers/${id}.${format_type === GIF ? "gif" : "png"}`)
    ].filter(Boolean);
}

export default definePhoenixPlugin({
    name: "ReverseImageSearch",
    description: "Reply to a message with .imagesearch to get links that search for its picture with Google, Yandex, SauceNAO, IQDB, Bing, TinEye and ImgOps. With several pictures, use .imagesearch 2. An engine only gets the picture when you open its link",
    authors: ["n3k4a-Edu", "V", "Nuckyz"],
    vencord: "ReverseImageSearch",
    commands: [{
        name: "imagesearch",
        description: "Gives links that search for the picture of a message",
        options: "[number]",
        needsReply: true,
        async run([which = "1"], context, { channelId, replyTo }) {
            const message = await loadMessage(context, channelId, replyTo!);
            if (!message) return NOT_LOADED;
            const images = imagesIn(message), image = images[Number(which) - 1];
            if (!image) return images.length ? `This message has ${images.length} picture${images.length > 1 ? "s" : ""}.` : "This message has no picture.";
            return searchLinks("Search image", ENGINES, image);
        }
    }]
});
