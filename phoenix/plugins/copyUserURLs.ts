/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { idIn } from "./_shared.ts";
import { loadMessage, NOT_LOADED } from "./shared/messages.ts";
import { system } from "./shared/system.ts";

export default definePhoenixPlugin({
    name: "CopyUserURLs",
    description: "Send .userurl @user, or reply to someone with .userurl, to copy the link to their profile. A command instead of an entry in the menu of a user",
    authors: ["n3k4a-Edu", "castdrian"],
    vencord: "CopyUserURLs",

    commands: [{
        name: "userurl",
        description: "Copies the link to someone's profile. Without a user it takes the author of the message you reply to",
        options: "[@user]",
        async run([word], context, { channelId, replyTo }) {
            let userId = /^<(?:#|@&)/.test(word) ? null : idIn(word);
            if (!word && replyTo) {
                const message = await loadMessage(context, channelId, replyTo);
                if (!message) return NOT_LOADED;
                if (message.webhook_id) return "A webhook wrote this message, and those have no profile.";
                userId = message.author.id;
            }
            if (!userId) return false;
            const url = `<https://discord.com/users/${userId}>`;
            await system.copy(url);
            return `Copied \`${url}\``;
        }
    }]
});
