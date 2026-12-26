/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin, type Settings } from "../engine/types.ts";
import { window } from "./shared/window.ts";

/** Windows' numbers for keys. */
const KEYS: Record<string, number> = {
    ctrl: 0x11, control: 0x11, alt: 0x12, shift: 0x10, ...Object.fromEntries(Array.from({ length: 24 }, (_, i) => [`f${i + 1}`, 0x70 + i])),
    ...Object.fromEntries([..."abcdefghijklmnopqrstuvwxyz0123456789"].map(key => [key, key.toUpperCase().charCodeAt(0)]))
};
const settings = {
    shortcut: { type: "string", description: "The shortcut that you chose in Discord", default: "Ctrl+Alt+F12" }
} satisfies Settings;

/** The program says when it pressed the keys, which takes longer while it starts. */
const ANSWER_MS = 6000;
const waiting = new Map<() => void, Context<any>>();
window.listen("keys", () => {
    // In the order in which they were asked for
    const [first] = waiting.keys();
    first?.();
    waiting.delete(first);
});

const MODIFIERS = ["ctrl", "control", "alt", "shift"];
/** Whether this plugin switched the mode on, for each account. It outlives Phoenix, as the mode does. */
const keyOf = ({ selfId }: Context<typeof settings>) => `on ${selfId}`;

function toggle(context: Context<typeof settings>, isOn: boolean) {
    if (!!context.store.get(keyOf(context)) === isOn) return;
    const names = context.settings.shortcut.toLowerCase().split("+").map(key => key.trim());
    // A letter alone would be typed into whatever is in front, and Alt+F4 would close it
    const isGood = names.every(name => Object.hasOwn(KEYS, name)) && ["ctrl", "control", "alt"].includes(names[0]) && !MODIFIERS.includes(names.at(-1)!) && !(names.includes("alt") && names.includes("f4"));
    if (!isGood) return context.notify("StreamerModeOnStream", "This shortcut does not work. Use one like Ctrl+Alt+F12.");
    context.store.set(keyOf(context), isOn);
    const cancel = context.after(ANSWER_MS, () => {
        waiting.delete(cancel);
        context.store.set(keyOf(context), !isOn);
        context.notify("StreamerModeOnStream", `Streamer mode was not switched ${isOn ? "on" : "off"}, so do it yourself. Windows did not take the shortcut.`);
    });
    waiting.set(cancel, context);
    window.say("keys", ...names.map(name => String(KEYS[name])));
}

// Streamer mode is a setting of the client that Discord's servers do not know, so its own shortcut has to switch it
export default definePhoenixPlugin({
    name: "StreamerModeOnStream",
    description: "Switches streamer mode on when you start streaming in Discord, and off again after it. First add a keybind for Toggle Streamer Mode in Discord's settings, and write the same one here. It does not know whether the mode was on already. Not seen in Phoenix's main window yet",
    authors: ["n3k4a-Edu", "IcedMarina"],
    vencord: "StreamerModeOnStream",
    settings,
    dispatches: ["STREAM_CREATE", "STREAM_DELETE"],

    start: context => window.start(context, "keys"),
    stop(context) {
        // Switched off during a stream, and not only a new connection
        const isEnabled = context.engine.plugins().some(({ name, enabled }) => name === "StreamerModeOnStream" && enabled);
        if (!isEnabled && context.selfId !== null) toggle(context, false);
        // Nobody can be told any more
        for (const [cancel, other] of waiting) if (other === context) waiting.delete(cancel);
        window.stop(context);
    },

    onDispatch({ t, d }, context) {
        if (context.selfId !== null && String(d.stream_key).endsWith(`:${context.selfId}`)) toggle(context, t === "STREAM_CREATE");
    }
});
