/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin, type Settings } from "../engine/types.ts";
import { KEYS_CODE, sharedHelper } from "./shared/keys.ts";

const NITRO = 2;

/**
 * Asks Windows for the text field that is typed in, as a screen reader does. Only the number of letters leaves this program.
 * The message box is the wide one in the lower half of the window. Passwords are never read.
 */
export const COUNTER = `${KEYS_CODE.replace("public class", "using System.Windows.Automation;\npublic class")}
public class Program : PhoenixKeys {
    [StructLayout(LayoutKind.Sequential)] struct Rect { public int L, T, R, B; }
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out Rect r);
    readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer { Interval = 200 };
    int count = -1;
    Program() { timer.Tick += delegate { Tell(Count()); }; }
    protected override void OnFront() { timer.Enabled = IsFront; if (!IsFront) Tell(-1); }
    void Tell(int now) { if (now != count) Say("count " + (count = now)); }
    static int Count() {
        try {
            var field = AutomationElement.FocusedElement;
            if (field == null || field.Current.ControlType != ControlType.Edit || field.Current.IsPassword) return -1;
            Rect window; var at = field.Current.BoundingRectangle;
            if (at.IsEmpty || !GetWindowRect(GetForegroundWindow(), out window)) return -1;
            if (at.Bottom < (window.T + window.B) / 2.0 || at.Width < (window.R - window.L) / 4.0) return -1;
            object pattern;
            if (field.TryGetCurrentPattern(TextPattern.Pattern, out pattern)) return ((TextPattern)pattern).DocumentRange.GetText(20000).Length;
            return -1;
        } catch { return -1; }
    }
    public static void Main() { new Program().Run(); }
}`;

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

function tell(now: number) {
    count = now;
    users.forEach(draw);
}
const helper = sharedHelper(COUNTER, line => {
    const [, now] = /^count (-?\d+)$/.exec(line) ?? [];
    if (now !== undefined) tell(Number(now));
}, () => tell(-1));

export default definePhoenixPlugin({
    name: "CharacterCounter",
    description: "Shows how many letters are in the message box, above its right end. It asks Windows for the wide text field that you type in, like a screen reader, and keeps nothing but the number. Mentions and emojis of servers count as they look, but Discord counts their longer form",
    authors: ["n3k4a-Edu", "thororen", "creations"],
    vencord: "CharacterCounter",
    settings,
    needsCache: true,

    start(context) {
        users.add(context);
        helper.start(context);
    },
    stop(context) {
        users.delete(context);
        helper.stop(context);
        if (!users.size) count = -1;
    },
    onSettingsChange: draw
});
