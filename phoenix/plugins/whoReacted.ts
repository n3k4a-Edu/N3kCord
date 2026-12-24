/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { refusalOf, wait } from "./_shared.ts";
import { loadMessage, NOT_LOADED } from "./shared/messages.ts";

const NORMAL = 0;
const SUPER = 1;
const PAUSE_MS = 250;
const MAX_USERS = 100;

export default definePhoenixPlugin({
    name: "WhoReacted",
    description: "Reply to a message with .whoreacted to see who reacted to it with each emoji. Vencord shows avatars beside every reaction instead, but that would ask Discord about every message here",
    authors: ["n3k4a-Edu", "V", "Kanna", "newwares", "paige", "BioTomateDE"],
    vencord: "WhoReacted",
    settings: {
        reactionLimit: { type: "number", description: "Show at most this many reactions of a message", default: 8, min: 1, max: 10 },
        reactorLimit: { type: "number", description: "Only show for reactions with at most this many users who reacted (0 to always show)", default: 0, min: 0 }
    },
    commands: [{
        name: "whoreacted",
        description: "Lists who reacted to a message",
        needsReply: true,
        async run(_args, context, { channelId, replyTo }) {
            const { reactionLimit, reactorLimit } = context.settings;
            const message = await loadMessage(context, channelId, replyTo!);
            if (!message) return NOT_LOADED;
            const reactions: any[] = message.reactions ?? [];
            if (!reactions.length) return "Nobody reacted to this message.";

            const lines: string[] = [], people = new Map<string, any>();
            let isFirst = true, refusal: string | null = null;
            for (const { emoji, count, count_details } of reactions.slice(0, reactionLimit)) {
                const label = emoji.id ? `<${emoji.animated ? "a" : ""}:${emoji.name}:${emoji.id}>` : emoji.name;
                if (reactorLimit && count > reactorLimit) {
                    lines.push(`${label} ${count} users`);
                    continue;
                }
                const users = new Map<string, any>();
                for (const type of [NORMAL, SUPER]) {
                    if (type === SUPER ? !count_details?.burst : count_details?.normal === 0) continue;
                    if (!isFirst) await wait(context, PAUSE_MS);
                    isFirst = false;
                    const name = encodeURIComponent(emoji.id ? `${emoji.name}:${emoji.id}` : emoji.name);
                    const reply = await context.rest("GET", `/channels/${channelId}/messages/${replyTo}/reactions/${name}?limit=${MAX_USERS}&type=${type}`);
                    refusal = refusalOf(reply);
                    if (refusal) break;
                    for (const user of reply.body) users.set(String(user.id), user);
                }
                // Discord would refuse the others too
                if (refusal) {
                    lines.push(refusal);
                    break;
                }
                for (const [id, user] of users) people.set(id, user);
                const rest = count - users.size;
                lines.push(`${label} ${[...users.keys()].map(id => `<@${id}>`).join(" ")}${rest > 0 ? ` and ${rest} more` : ""}`);
            }
            if (reactions.length > reactionLimit) lines.push(`-# ${reactions.length - reactionLimit} more reactions are not listed.`);
            // An embed takes a longer text than a message. The client needs the users to draw their names
            return { embeds: [{ type: "rich", title: "Reactions", description: lines.join("\n") }], mentions: [...people.values()] };
        }
    }]
});
