/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { refusalOf } from "./_shared.ts";
import { loadMessage, NOT_LOADED } from "./shared/messages.ts";

const JOINED = 7;
/** The stickers that Discord picks one of for its "Wave to say hi!" button. */
const STICKERS: Record<string, string> = {
    wumpus: "749054660769218631",
    nelly: "751606379340365864",
    clyde: "754108890559283200",
    choco: "781291131828699156",
    doggo: "816087792291282944",
    peach: "819128604311027752"
};
const NAMES = Object.keys(STICKERS).join(", ");

export default definePhoenixPlugin({
    name: "GreetStickerPicker",
    description: `Reply to a welcome message with .greet and a name to wave with that sticker instead of a random one: ${NAMES}. Discord's own limit of greets stays. Vencord's mode for more greets is left out`,
    authors: ["n3k4a-Edu", "V"],
    vencord: "GreetStickerPicker",
    commands: [{
        name: "greet",
        description: `Greets a new member with a sticker: ${NAMES}`,
        options: "<name>",
        needsReply: true,
        async run([name], context, { channelId, replyTo, body }) {
            const sticker = Object.hasOwn(STICKERS, name?.toLowerCase()) && STICKERS[name.toLowerCase()];
            if (!sticker) return false;
            const message = await loadMessage(context, channelId, replyTo!);
            if (!message) return NOT_LOADED;
            if (message.type !== JOINED) return "You can only greet with a reply to a welcome message.";
            const reply = await context.rest("POST", `/channels/${channelId}/greet`, { sticker_ids: [sticker], message_reference: body.message_reference });
            return refusalOf(reply) ?? "Greeted.";
        }
    }]
});
