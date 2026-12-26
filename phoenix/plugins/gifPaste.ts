/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { answerPrivately, inTime, LOOKUP_MS, perAccount, SENT_MESSAGES } from "./_shared.ts";
import { remember } from "./shared/state.ts";
import { system } from "./shared/system.ts";

const HELD_MS = 10 * 60_000;
const GIF_HOSTS = /(?:^|\.)(?:tenor\.com?|giphy\.com|gph\.is|klipy\.com)$/;

/** The link that was held back last, by channel. */
const accounts = perAccount(() => new Map<string, { link: string; at: number; }>());

const isGif = (text: string) => !/\s/.test(text) && URL.canParse(text) && /^https?:$/.test(new URL(text).protocol) && GIF_HOSTS.test(new URL(text).hostname);

// The client does not say that a message comes from the GIF picker, but it is nothing except the link then.
export default definePhoenixPlugin({
    name: "GifPaste",
    description: "Makes picking a gif in the gif picker copy its link instead of instantly sending it, so that you can paste it into your message. Pick it again to send it alone. This is also so for a gif link that you type. Replies and favourites that are not from Tenor, Giphy or Klipy are sent at once",
    authors: ["n3k4a-Edu", "Ven"],
    vencord: "GifPaste",
    requests: SENT_MESSAGES,

    async onRequest(request, context) {
        const { body, route } = request, channelId = route.split("/")[2], link = body?.content?.trim?.() ?? "";
        const held = accounts(context), last = held.get(channelId);
        held.delete(channelId);
        if (body?.message_reference || body?.attachments?.length || body?.sticker_ids?.length || !isGif(link)) return;
        if (last && last.link === link && Date.now() - last.at < HELD_MS) return;

        remember(held, channelId, { link, at: Date.now() }, 50);
        const isCopied = await inTime(context, LOOKUP_MS, system.copy(link).then(() => true, () => false), false);
        return answerPrivately(request, `${isCopied ? "The GIF was not sent. Its link is copied, so paste it into your message." : "The GIF was not sent, and its link could not be copied:"}\n<${link}>\n-# Send it again to send it alone.`);
    }
});
