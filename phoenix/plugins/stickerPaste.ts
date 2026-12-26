/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { answerPrivately, perAccount, SENT_MESSAGES } from "./_shared.ts";
import { remember } from "./shared/state.ts";

const HELD_MS = 10 * 60_000;
const MAX_STICKERS = 3;
const FORWARD = 1;
const IS_VOICE_MESSAGE = 1 << 13;

/** The stickers that wait for a message, by channel. */
const accounts = perAccount(() => new Map<string, { ids: string[]; at: number; }>());

export default definePhoenixPlugin({
    name: "StickerPaste",
    description: "Makes picking a sticker in the sticker picker keep it for your next message in the channel instead of instantly sending it. Pick it again to send it alone, or send .nosticker to drop it. With a reply it is sent at once",
    authors: ["n3k4a-Edu", "ImBanana"],
    vencord: "StickerPaste",
    requests: SENT_MESSAGES,

    onRequest(request, context) {
        const { body, route } = request, channelId = route.split("/")[2];
        if (!body) return;
        const held = accounts(context), known = held.get(channelId), waiting = known && Date.now() - known.at < HELD_MS ? known.ids : [];
        const ids: string[] = body.sticker_ids?.map(String) ?? [];

        if (ids.length && !body.content && !body.attachments?.length && !body.message_reference) {
            held.delete(channelId);
            // Picked again
            if (ids.join() === waiting.join()) return;
            remember(held, channelId, { ids, at: Date.now() }, 50);
            return answerPrivately(request, "The sticker was not sent. It goes with your next message here.\n-# Pick it again to send it alone, or send `.nosticker` to drop it.");
        }
        if (body.message_reference?.type === FORWARD || body.flags & IS_VOICE_MESSAGE || body.poll) return;
        held.delete(channelId);
        if (waiting.length) body.sticker_ids = [...new Set([...waiting, ...ids])].slice(0, MAX_STICKERS);
    },

    commands: [{
        name: "nosticker",
        description: "Drops the sticker that waits for your next message in this channel",
        run: (_args, context, { channelId }) => accounts(context).delete(channelId) ? "The sticker is dropped." : "No sticker waits here."
    }]
});
