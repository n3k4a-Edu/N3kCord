/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { unindent } from "./shared/codeblocks.ts";
import { changeText, drawnParts, listedMessages, MESSAGE_LISTS, NEW_OR_EDITED_MESSAGE } from "./shared/messages.ts";

function change(message: any) {
    for (const part of drawnParts(message))
        if (typeof part.content === "string") part.content = unindent(part.content);
}

export default definePhoenixPlugin({
    name: "Unindent",
    description: "Trims leading indentation from codeblocks",
    authors: ["V"],
    vencord: "Unindent",
    dispatches: ["MESSAGE_CREATE", "MESSAGE_UPDATE"],
    requests: NEW_OR_EDITED_MESSAGE,
    responses: MESSAGE_LISTS,

    onRequest: request => changeText(request, unindent),
    onDispatch: ({ d }) => change(d),
    onResponse: ({ body }) => listedMessages(body).forEach(change)
});
