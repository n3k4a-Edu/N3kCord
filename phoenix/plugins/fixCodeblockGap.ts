/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { drawnParts, listedMessages, MESSAGE_LISTS } from "./shared/messages.ts";

// Headings, quotes, lists and further code only work at the start of a line, so the line break before them has to stay.
// The line break is optional here so that a match always ends with its own code block and never at the start of the next.
const GAP = /(```[^]*?```)(?:\n(?!$|`|#{1,3} |-# |>{1,3} |[*-] |\d+\. ))?/g;

function change(message: any, self: string | null) {
    for (const part of drawnParts(message)) {
        // Editing starts from the text the client has, so your own messages would be saved without the line break.
        if (typeof part.content === "string" && String(part.author?.id) !== self) part.content = part.content.replace(GAP, "$1");
    }
}

export default definePhoenixPlugin({
    name: "FixCodeblockGap",
    description: "Removes the gap between codeblocks and text below it in messages from others",
    authors: ["Grzesiek11"],
    vencord: "FixCodeblockGap",
    dispatches: ["MESSAGE_CREATE", "MESSAGE_UPDATE"],
    responses: MESSAGE_LISTS,

    onDispatch({ d }, context) {
        change(d, context.selfId);
    },
    onResponse({ body }, context) {
        for (const message of listedMessages(body)) change(message, context.selfId);
    }
});
