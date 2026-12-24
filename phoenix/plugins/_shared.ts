/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { RestReply, RestRequest } from "../engine/types.ts";

const DISCORD_EPOCH = 1_420_070_400_000;

/** What a plugin remembers for each account. It outlives a reconnect, as the context does. */
export function perAccount<T>(create: () => T) {
    const states = new WeakMap<object, T>();
    return (context: object) => {
        let state = states.get(context);
        if (!state) states.set(context, state = create());
        return state;
    };
}

/** When a Discord id was made, in milliseconds. */
export const idToTime = (id: string) => Number(BigInt(id) >> 22n) + DISCORD_EPOCH;

/** Matches sent messages, in which the plugins that have no button to click look for their command. */
export const SENT_MESSAGES = /^POST \/channels\/\d+\/messages$/;

/** Whether the user sent exactly this text. */
export const isCommand = ({ body }: RestRequest, command: string) =>
    typeof body?.content === "string" && body.content.trim() === command;

/** Answers a sent message with one that only the user sees. Discord never gets theirs. */
export function answerPrivately({ route, body }: RestRequest, content: string): RestReply {
    const now = Date.now();
    return {
        status: 200,
        body: {
            id: String(BigInt(now - DISCORD_EPOCH) << 22n),
            type: 0,
            channel_id: route.split("/")[2],
            author: { id: "1", username: "N3kCord", global_name: null, discriminator: "0000", avatar: null, bot: true },
            content,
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
            // Ephemeral
            flags: 1 << 6,
            nonce: body.nonce
        }
    };
}
