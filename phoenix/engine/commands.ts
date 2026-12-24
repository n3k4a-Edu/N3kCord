/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { Answer, Command } from "./types.ts";

const DISCORD_EPOCH = 1_420_070_400_000;
const EPHEMERAL = 1 << 6;
/** What Discord allows in one message. */
const MAX_CONTENT = 2000;
const HELP = "--help";

/** Messages in a channel. Commands of apps go to /interactions instead. */
export const SENT_MESSAGES = /^POST \/channels\/\d+\/messages$/;

/** Reads a message like ".name text" or "/name text". */
export function parseCommand(content: unknown) {
    const [, name, text = ""] = typeof content === "string" && /^[./]([a-z][a-z\d]*)(?:\s+([^]*))?$/i.exec(content.trim()) || [];
    if (!name) return null;
    const args = [...text.matchAll(/"([^"]*)"|\S+/g)].map(([word, quoted]) => quoted ?? word);
    return { name: name.toLowerCase(), text, args };
}

export const usageOf = ({ name, description, options, needsReply }: Pick<Command, "name" | "description" | "options" | "needsReply">) =>
    `${needsReply ? "Reply to a message with " : ""}\`.${name}${options ? ` ${options}` : ""}\`\n${description}`;

/** What is wrong with a command before it is run, or null. */
export function problemWith(command: Command<any>, text: string, replyTo: string | null) {
    if (text === HELP) return usageOf(command);
    if (text && !command.options) return `\`.${command.name}\` does not take anything after its name, so nothing was done.\n${usageOf(command)}`;
    return command.needsReply && replyTo === null ? usageOf(command) : null;
}

/** Cuts a text at line ends into parts that fit into a message. A code block goes on in the next part. */
export function splitText(text: string, max = MAX_CONTENT) {
    const parts: string[] = [];
    let rest = text;
    while (rest.length > max) {
        const room = max - 4, end = rest.lastIndexOf("\n", room);
        const at = end > room / 2 ? end : room;
        const part = rest.slice(0, at);
        rest = rest.slice(end === at ? at + 1 : at);
        const fences = part.match(/```/g)?.length ?? 0;
        if (fences % 2) {
            const language = /^[\w-]{0,20}(?=\n)/.exec(part.slice(part.lastIndexOf("```") + 3))?.[0] ?? "";
            parts.push(`${part}\n\`\`\``);
            rest = `\`\`\`${language}\n${rest}`;
        } else {
            parts.push(part);
        }
    }
    return [...parts, rest];
}

let answers = 0n;

/** Messages in a channel that only the user sees. Discord does not know them, and they are gone after a restart. */
export function privateMessages(channelId: string, answer: Exclude<Answer, false>): Record<string, any>[] {
    const now = Date.now(), { content = "", author, ...fields }: Exclude<Answer, string | false> = typeof answer === "string" ? { content: answer } : answer;
    return splitText(content).map((part, i, parts) => ({
        id: String((BigInt(now - DISCORD_EPOCH) << 22n) + answers++ % 4096n),
        type: 0,
        channel_id: channelId,
        author: author ?? { id: "1", username: "N3kCord", global_name: null, discriminator: "0000", avatar: null, bot: true },
        content: part,
        timestamp: new Date(now).toISOString(),
        edited_timestamp: null,
        tts: false,
        mention_everyone: false,
        mentions: [],
        mention_roles: [],
        attachments: [],
        embeds: [],
        components: [],
        pinned: false,
        // Below the whole text
        ...i === parts.length - 1 && fields,
        flags: (fields.flags ?? 0) | EPHEMERAL
    }));
}
