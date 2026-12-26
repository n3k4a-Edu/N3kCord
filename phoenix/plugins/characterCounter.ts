/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin, type Settings } from "../engine/types.ts";
import { window } from "./shared/window.ts";

const NITRO = 2;

const settings = {
    colorEffects: { type: "boolean", description: "Show a yellow, orange or red dot as you get closer to the character limit", default: true }
} satisfies Settings;

let count = -1;
const users = new Set<Context<typeof settings>>();

function draw(context: Context<typeof settings>) {
    const max = context.cache.me?.premium_type === NITRO ? 4000 : 2000, part = count / max;
    if (count < 1 || context.selfId === null) return context.overlay.hide("counter");
    const dot = !context.settings.colorEffects || part < 0.5 ? "" : part < 0.75 ? "🟡 " : part < 0.9 ? "🟠 " : "🔴 ";
    context.overlay.show({ id: "counter", place: "bottom-right", text: `${dot}${count}/${max}` });
}

window.listen("count", ([now]) => {
    count = Number(now);
    users.forEach(draw);
});

export default definePhoenixPlugin({
    name: "CharacterCounter",
    description: "Shows how many letters are in the message box, above its right end. It asks Windows for the wide text field that you type in, like a screen reader, and keeps nothing but the number. Mentions and emojis of servers count as they look, but Discord counts their longer form",
    authors: ["n3k4a-Edu", "thororen", "creations"],
    vencord: "CharacterCounter",
    settings,
    needsCache: true,

    start(context) {
        users.add(context);
        window.start(context, "counter");
    },
    stop(context) {
        users.delete(context);
        window.stop(context);
        if (!users.size) count = -1;
    },
    onSettingsChange: draw
});
