/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin, type Settings, type Values } from "../engine/types.ts";
import { idToTime, perAccount } from "./_shared.ts";
import { addNote, isOwn } from "./shared/messages.ts";
import { remember } from "./shared/state.ts";

const DAY = 24 * 60 * 60_000;
/** Old Discord Android clients are around 17 days off. */
const DISCORD_KT_DELAY = 1_471_228_928;
const ANDROID = "User is suspected to be on an old Discord Android client";

const settings = {
    latency: { type: "number", description: "Threshold in seconds for latency indicator", default: 2, min: 0 },
    detectDiscordKotlin: { type: "boolean", description: "Detect old Discord Android clients", default: true },
    showMillis: { type: "boolean", description: "Show milliseconds", default: false }
} satisfies Settings;

/** By message, for when Discord sends one again with its embeds. */
const notesOf = perAccount(() => new Map<string, string>());

function toText(ms: number) {
    const parts = Object.entries({ day: Math.floor(ms / DAY), hour: Math.floor(ms / 3_600_000) % 24, minute: Math.floor(ms / 60_000) % 60, second: Math.floor(ms / 1000) % 60, millisecond: ms % 1000 })
        .filter(([, count]) => count).map(([unit, count]) => `${count} ${unit}${count > 1 ? "s" : ""}`);
    return new Intl.ListFormat("en-GB").format(parts) || "0 seconds";
}

function describe({ id, nonce }: any, { latency, detectDiscordKotlin, showMillis }: Values<typeof settings>) {
    let delta = idToTime(String(id)) - idToTime(String(nonce));
    let isOldAndroid = false;
    if (-delta >= DISCORD_KT_DELAY - DAY) {
        isOldAndroid = detectDiscordKotlin;
        delta += DISCORD_KT_DELAY;
    }
    if (!showMillis) delta = Math.round(delta / 1000) * 1000;
    if (Math.abs(delta) < latency * 1000) return isOldAndroid ? ANDROID : null;
    // Nothing can be said about a clock that is behind
    const text = delta < 0 ? `This user's clock is ${toText(-delta)} ahead` : `This message was sent with a delay of ${toText(delta)}`;
    return isOldAndroid ? `${text}. ${ANDROID}` : text;
}

export default definePhoenixPlugin({
    name: "MessageLatency",
    description: "Adds a small line to other people's messages that took ≥n seconds to send. Only for new messages, so it is gone when the channel is loaded again. A wrong clock on the sender's side looks like a delay too",
    authors: ["n3k4a-Edu", "arHSM"],
    vencord: "MessageLatency",
    settings,
    dispatches: ["MESSAGE_CREATE", "MESSAGE_UPDATE"],

    onDispatch({ t, d }, context) {
        const notes = notesOf(context), id = String(d.id);
        // Bots do not send a nonce that is an id
        if (t === "MESSAGE_CREATE" && !isOwn(d, context) && !d.author.bot && /^\d{15,20}$/.test(String(d.nonce))) {
            const note = describe(d, context.settings);
            if (note) remember(notes, id, note, 200);
        }
        if (notes.has(id) && typeof d.content === "string") addNote(d, notes.get(id)!);
    }
});
