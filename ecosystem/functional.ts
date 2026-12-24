/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { DiscordClassicAdapter } from "./lib/classic-adapter.ts";

export interface FunctionalResult { result: "pass" | "partial" | "fail"; expected: string; actual: string; }

/**
 * Tests that exercise a plugin's actual feature in the running client.
 * `needsLogin: false` means the feature is reachable from the signed-out client.
 * A plugin without an entry here can never be reported as PASS.
 */
export const functionalTests: Record<string, { needsLogin: boolean; run(client: DiscordClassicAdapter): Promise<FunctionalResult>; }> = {
    ForkInfo: {
        needsLogin: false,
        async run(client) {
            const expected = "The build information names this fork and Vencord, and the settings page is registered and renders";
            const seen = await client.evaluate<{ row: string; page: string; }>(`(async () => {
                const { Settings } = Vencord.Plugins.plugins, { React, createRoot } = Vencord.Webpack.Common;
                const entry = Settings.customEntries.find(e => e.key === "vencord_fork_about"), host = document.createElement("div");
                if (!entry) return { row: Settings.getInfoRows()[0], page: "" };
                document.body.append(host);
                const root = createRoot(host);
                root.render(React.createElement(entry.Component));
                await new Promise(r => setTimeout(r, 1500));
                const page = host.innerText;
                root.unmount();
                host.remove();
                return { row: Settings.getInfoRows()[0], page };
            })()`);
            const ok = /^N3kCord .*fork of Vencord/.test(seen.row) && /a fork of Vencord/.test(seen.page);
            // Opening it through Discord's settings needs a signed-in user.
            return { result: ok ? "partial" : "fail", expected, actual: `Info row "${seen.row}". Page text: ${seen.page.slice(0, 160) || "nothing rendered"}` };
        }
    },
    oneko: {
        needsLogin: false,
        async run(client) {
            const expected = "A cat element is drawn and walks towards the real mouse pointer";
            const position = () => client.evaluate<{ x: number; y: number; } | null>(
                "(() => { const r = document.querySelector('#oneko')?.getBoundingClientRect(); return r ? { x: r.x, y: r.y } : null })()");
            // The plugin downloads its script, so the cat appears a moment after start.
            await client.waitFor("document.querySelector('#oneko')", 10_000);
            const before = await position();
            if (!before) return { result: "fail", expected, actual: "No #oneko element in the page" };
            await client.page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 600, y: 400 });
            await new Promise(r => setTimeout(r, 2500));
            const after = await position();
            const distance = (p: { x: number; y: number; }) => Math.hypot(p.x - 600, p.y - 400);
            const ok = !!after && distance(after) < distance(before) - 50;
            return { result: ok ? "pass" : "fail", expected, actual: `Moved from ${JSON.stringify(before)} to ${JSON.stringify(after)} for pointer (600, 400)` };
        }
    }
};
