/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { changeText, NEW_MESSAGE } from "./shared/messages.ts";

function parseTime(time: string) {
    const cleanTime = time.slice(1, -1).replace(/(\d)(AM|PM)$/i, "$1 $2");

    const date = new Date(`${new Date().toDateString()} ${cleanTime}`);
    if (Number.isNaN(date.getTime())) return time;

    // tomorrow can be 23 or 25 hours away across dst changes
    if (Date.now() > date.getTime()) date.setDate(date.getDate() + 1);

    return `<t:${Math.round(date.getTime() / 1000)}:t>`;
}

export default definePhoenixPlugin({
    name: "SendTimestamps",
    description: "Send timestamps easily: write a time between backticks, such as `17:59` or `3:51 PM`, and everyone sees it in their own time zone. There is no date picker",
    authors: ["V", "\\\\GGTyler\\\\", "Grzesiek11"],
    vencord: "SendTimestamps",
    requests: NEW_MESSAGE,

    onRequest: request => changeText(request, text => text.replace(/`\d{1,2}:\d{2} ?(?:AM|PM)?`/gi, parseTime))
});
