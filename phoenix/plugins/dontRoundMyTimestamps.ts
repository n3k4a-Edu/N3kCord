/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { fieldAt } from "../engine/proto.ts";
import { type Context, definePhoenixPlugin } from "../engine/types.ts";
import { drawnParts, isOwn, keepOriginal, shownMessages } from "./shared/messages.ts";

const DAY = 24 * 60 * 60_000;
const DAYS_IN_MONTH = 146_097 / 4800;
/** Code, which has no timestamps, or a relative one. */
const TIMESTAMP = /```[^]*?```|`[^`\n]*`|<t:(-?\d{1,13}):R>/g;

/** Where Discord starts to say months and years, but always rounded down. */
function roundDown(ms: number): [number, "day" | "month" | "year"] {
    const days = Math.floor(ms / DAY);
    if (days < 26) return [days, "day"];
    const months = Math.floor(days / DAYS_IN_MONTH);
    if (months < 11) return [Math.max(months, 1), "month"];
    return [Math.max(Math.floor(months / 12), 1), "year"];
}

/** The language that Discord is set to. */
function languageOf({ cache }: Context<any>) {
    try {
        const locale = String(cache.settings && fieldAt(cache.settings, 12, 1, 1));
        if (/^[a-z]{2}(?:-[A-Z\d]{2,3})?$/.test(locale)) return locale;
    } catch {
        // Discord does not publish these numbers, so they may mean something else one day
    }
    return "en-US";
}

function change(text: string, context: Context<any>) {
    return text.replace(TIMESTAMP, (all, seconds?: string) => {
        const age = Date.now() - Number(seconds) * 1000;
        if (seconds === undefined || age < DAY) return all;
        const [count, unit] = roundDown(age);
        return `${new Intl.RelativeTimeFormat(languageOf(context)).format(-count, unit)} (<t:${seconds}:D>)`;
    });
}

export default definePhoenixPlugin({
    name: "DontRoundMyTimestamps",
    description: "Rounds relative timestamps in other people's messages down, so 7.6 years ago becomes 7 years ago instead of 8, with the date behind it. Only for those more than a day old, and not for the times that Discord draws itself, as in profiles",
    authors: ["n3k4a-Edu", "Lexi"],
    vencord: "DontRoundMyTimestamps",
    needsCache: true,
    ...shownMessages((message, context) => {
        for (const part of drawnParts(message)) {
            // What is forwarded has no author, and nobody can edit it
            if (!part.content || part.id !== undefined && isOwn(part, context)) continue;
            keepOriginal(part);
            part.content = change(part.content, context);
        }
    })
});
