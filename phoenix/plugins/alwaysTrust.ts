/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin } from "../engine/types.ts";
import { changeableParts, covers, keepOriginal, shownMessages } from "./shared/messages.ts";

/** Code and escaped letters, which stay as they are, or a link with a text of its own. The text and the address can have a pair of brackets in them. */
const CODE_OR_LINK = /```[^]*?```|``[^]*?``|`[^`]*`|\\[^]|\[((?:\\[^]|[^[\]\\]|\[[^[\]]{0,200}\]){1,500})\]\(\s{0,20}<?(https?:\/\/(?:[^\s()<>]|\([^\s()<>]*\)){1,2000})>?(?:\s+(?:"[^"\n]*"|'[^'\n]*'))?\s{0,20}\)/gi;

/** Shows the address of each masked link beside its text. Discord only asks before it opens an address that is hidden. */
export const unmaskLinks = (text: string) => text.replace(CODE_OR_LINK, (all, label?: string, url?: string) => {
    if (label === undefined) return all;
    // At the start of a line it would become a heading, a quote or a list
    const plain = label.trim().replace(/^(?=[#>*+-])/, "\\").replace(/^(\d+)(?=\.)/, "$1\\");
    return plain === url ? `<${url}>` : `${plain} (<${url}>)`;
});

function change(message: any, context: Context<any>) {
    for (const part of changeableParts(message, context)) {
        if (typeof part.content !== "string") continue;
        const content = unmaskLinks(part.content);
        if (content === part.content) continue;
        keepOriginal(part);
        part.content = content;
    }
}

export default definePhoenixPlugin({
    name: "AlwaysTrust",
    description: "Shows the real address of links that hide it behind a text, so that Discord does not ask before it opens them. Links in embeds, in your own messages and in the old versions that MessageLogger shows stay as they are, and Discord still warns about websites that it blocks",
    authors: ["n3k4a-Edu", "zt", "Trwy"],
    vencord: "AlwaysTrust",
    ...shownMessages(change),
    // Also in a message that another plugin shows again
    start: context => void covers.set(context, message => change(message, context)),
    stop: context => void covers.delete(context)
});
