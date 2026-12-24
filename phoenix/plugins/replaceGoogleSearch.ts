/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { searchLinks } from "./_shared.ts";
import { loadMessage, NOT_LOADED } from "./shared/messages.ts";

const ENGINES = {
    Google: "https://www.google.com/search?q=",
    DuckDuckGo: "https://duckduckgo.com/?q=",
    Brave: "https://search.brave.com/search?q=",
    Bing: "https://www.bing.com/search?q=",
    Yahoo: "https://search.yahoo.com/search?p=",
    Yandex: "https://yandex.com/search/?text=",
    GitHub: "https://github.com/search?q=",
    Reddit: "https://www.reddit.com/search?q=",
    Wikipedia: "https://wikipedia.org/w/index.php?search=",
    Startpage: "https://www.startpage.com/sp/search?query=",
    Kagi: "https://kagi.com/search?q="
};
/** Search engines do not read more. */
const MAX_LETTERS = 300;

export default definePhoenixPlugin({
    name: "ReplaceGoogleSearch",
    description: "Send .search with some words, or reply with .search to a message, to get links that search for the text with other engines than Google. Discord's own menu still uses Google",
    authors: ["n3k4a-Edu", "Moxxie", "Ethan"],
    vencord: "ReplaceGoogleSearch",
    settings: {
        customEngineName: { type: "string", description: "Name of the custom search engine", default: "" },
        customEngineURL: { type: "string", description: "The URL of your Engine, for example https://google.com/search?q=", default: "" },
        replacementEngine: {
            type: "select", description: "Only give the link of a specific search engine", default: "off",
            options: [{ label: "Off", value: "off" }, { label: "Custom Engine", value: "custom" }, ...Object.keys(ENGINES).map(name => ({ label: name, value: name }))]
        }
    },
    commands: [{
        name: "search",
        description: "Gives links that search for a text, or for the message you reply to",
        options: "[words]",
        async run(_args, context, { channelId, text, replyTo }) {
            const { customEngineName, customEngineURL, replacementEngine } = context.settings;
            let words = text;
            if (!text) {
                if (!replyTo) return false;
                const message = await loadMessage(context, channelId, replyTo);
                if (!message) return NOT_LOADED;
                words = message.content || message.message_snapshots?.[0]?.message.content || "";
                if (!words) return "This message has no text.";
            }
            const engines: Record<string, string> = { ...ENGINES };
            if (customEngineName && /^https?:\/\//.test(customEngineURL) && URL.canParse(customEngineURL)) engines[customEngineName] = customEngineURL;
            const only = replacementEngine === "custom" ? customEngineName : replacementEngine;
            return searchLinks("Search text", engines[only] ? { [only]: engines[only] } : engines, [...words.trim()].slice(0, MAX_LETTERS).join(""));
        }
    }]
});
