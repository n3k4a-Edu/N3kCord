/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { changeText, keepOriginal, NEW_OR_EDITED_MESSAGE, shownMessages } from "./shared/messages.ts";

/** A character without a width. The space keeps it out of the link. */
const MARK = " \u2060";
const ONLY_A_LINK = /^\s*https?:\/\/[^\s<]+\s*$/;

export default definePhoenixPlugin({
    name: "ImageLink",
    description: "Never hides the link in a message that is only a link to an image or GIF. It adds an invisible character that is taken out again when you edit the message",
    authors: ["n3k4a-Edu", "Kyuuhachi", "Sqaaakoi"],
    vencord: "ImageLink",
    ...shownMessages(message => {
        if (!ONLY_A_LINK.test(message.content ?? "") || !message.embeds?.some(({ type }: any) => ["image", "gifv", "video"].includes(type))) return;
        keepOriginal(message);
        message.content += MARK;
    }),
    requests: NEW_OR_EDITED_MESSAGE,
    onRequest(request) {
        changeText(request, text => text.replaceAll(MARK, ""));
    }
});
