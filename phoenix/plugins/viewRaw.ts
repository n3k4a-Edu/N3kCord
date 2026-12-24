/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin } from "../engine/types.ts";
import { get, guildIdOf } from "./_shared.ts";
import { loadMessage } from "./shared/messages.ts";
import { system } from "./shared/system.ts";

const SENSITIVE = ["email", "phone", "store_country", "personal_connection_id"];
const MAX_SHOWN = 1800;

function clean(value: any, options: { sortKeys: boolean; stripSensitiveData: boolean; }): any {
    if (Array.isArray(value)) return value.map(item => clean(item, options));
    if (value === null || typeof value !== "object") return value;
    const entries = Object.entries(value).filter(([key]) => !options.stripSensitiveData || !SENSITIVE.includes(key));
    if (options.sortKeys) entries.sort(([a], [b]) => a.localeCompare(b));
    return Object.fromEntries(entries.map(([key, item]) => [key, clean(item, options)]));
}

/** Copies a text and shows its beginning in a code block. */
async function show(title: string, text: string, language = "") {
    await system.copy(text);
    // A space without a width keeps the block closed
    const shown = text.slice(0, MAX_SHOWN).replaceAll("```", "`\u200b``");
    return `${title}, copied to your clipboard${text.length > MAX_SHOWN ? ". This is only the beginning" : ""}:\n\`\`\`${language}\n${shown}\n\`\`\``;
}

async function load(kind: string | undefined, context: Context<any>, channelId: string, replyTo: string | null) {
    if (kind === "channel") return get(context, `/channels/${channelId}`);
    if (kind !== "server") return loadMessage(context, channelId, replyTo!);
    const guildId = await guildIdOf(context, channelId);
    return guildId ? get(context, `/guilds/${guildId}`) : null;
}

export default definePhoenixPlugin({
    name: "ViewRaw",
    description: "Reply to a message with .raw to see and copy its raw data, or with .raw text for only its text. .raw channel and .raw server do it for where you are. Vencord has buttons and menus for this, also for users and roles",
    authors: ["n3k4a-Edu", "King Fish", "V", "rad", "lillith <3"],
    vencord: "ViewRaw",
    settings: {
        sortKeys: { type: "boolean", description: "Alphabetically sort the keys of the raw data.", default: true },
        stripSensitiveData: { type: "boolean", description: "Remove sensitive data from the raw data, such as your email and phone number.", default: true }
    },
    needsCache: true,
    commands: [{
        name: "raw",
        description: "Shows and copies the raw data of the message you reply to, its text, this channel or this server",
        options: "[text | channel | server]",
        async run([kind], context, { channelId, replyTo }) {
            const isMessage = kind === undefined || kind === "text";
            if (isMessage ? !replyTo : kind !== "channel" && kind !== "server") return false;
            const data = await load(kind, context, channelId, replyTo);
            if (!data) return kind === "server" ? "This is not a server, or it could not be loaded." : "It could not be loaded. Try again in a few seconds.";
            if (kind === "text") {
                const { content } = data.message_snapshots?.[0]?.message ?? data;
                return content ? show("Text", content) : "This message has no text.";
            }
            return show(isMessage ? "Message data" : kind === "channel" ? "Channel data" : "Server data", JSON.stringify(clean(data, context.settings), null, 4), "json");
        }
    }]
});
