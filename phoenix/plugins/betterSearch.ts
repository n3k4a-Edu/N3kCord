/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";

const ID = String.raw`\d{17,20}`;
const WORD = String.raw`\S+`;

/** What can follow each filter, and whether Discord takes several of it. */
const FILTERS = ([
    ["repliedToMessageId", ID, true],
    ["repliedToUserId", ID, true],
    ["mentionsRoleId", ID, true],
    ["mentionEveryone", "true|false", false],
    ["embedType", WORD, true],
    ["embedProvider", WORD, true],
    ["commandId", ID, true],
    ["commandName", WORD, true],
    ["slop", String.raw`100|[1-9]?\d`, false]
] as const).map(([name, answer, isList]) => ({
    key: name.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`),
    pattern: new RegExp(String.raw`(?<!\S)${name}:\s*(${answer})(?!\S)`, "gi"),
    isList
}));

/** Takes the filters out of a search text. */
function read(text: string) {
    const found: { key: string; value: string; isList: boolean; }[] = [];
    let content = text;
    for (const { key, pattern, isList } of FILTERS) {
        content = content.replace(pattern, (_, value) => {
            found.push({ key, isList, value: key === "mention_everyone" ? value.toLowerCase() : value });
            return "";
        });
    }
    return { found, content: found.length ? content.replace(/\s+/g, " ").trim() : text };
}

export default definePhoenixPlugin({
    name: "BetterSearch",
    description: "Lets you type search filters that Discord does not offer: embedType:image, embedProvider:YouTube, repliedToUserId:, repliedToMessageId:, mentionsRoleId:, mentionEveryone:true, commandId:, commandName: and slop:. They are plain text here, so nothing is suggested while you type. Vencord's includeNsfw is left out",
    authors: ["n3k4a-Edu", "theo"],
    vencord: "BetterSearch",
    requests: /^(?:GET \/(?:guilds|channels)\/\d+\/messages\/search|POST \/(?:guilds\/\d+|channels\/\d+|users\/@me)\/messages\/search\/tabs)$/,

    onRequest({ method, query, body }) {
        if (method === "GET") {
            const { found, content } = read(query.get("content") ?? "");
            if (!found.length) return;
            for (const { key, value, isList } of found) isList ? query.append(key, value) : query.set(key, value);
            if (content) query.set("content", content);
            else query.delete("content");
            return;
        }
        // One search for each kind of result
        for (const search of Object.values<any>(body?.tabs ?? {})) {
            if (typeof search?.content !== "string") continue;
            const { found, content } = read(search.content);
            if (!found.length) continue;
            for (const { key, value, isList } of found) search[key] = isList ? [...search[key] ?? [], value] : JSON.parse(value);
            if (content) search.content = content;
            else delete search.content;
        }
    }
});
