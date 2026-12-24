/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { perAccount } from "./_shared.ts";

const HISTORY = /^\/channels\/\d+\/messages$/;

const stateOf = perAccount(() => ({ marks: [] as { event: string; time: number; }[], trace: [] as string[] }));

function mark(context: object, event: string) {
    const { marks } = stateOf(context);
    if (!marks.some(known => known.event === event)) marks.push({ event, time: Date.now() });
}

/** Discord sends names and their times by turns, and those may have such a list inside. */
function linesOf(calls: any[], depth = 0): string[] {
    const lines: string[] = [];
    for (let i = 0; i + 1 < calls.length; i += 2) {
        const { micros, calls: inner = [] } = calls[i + 1];
        lines.push(`${"  ".repeat(depth)}${calls[i]}: ${(micros / 1000).toFixed(1)} ms`, ...linesOf(inner, depth + 1));
    }
    return lines;
}

function readTrace(text: string) {
    try {
        return linesOf(JSON.parse(text)).join("\n") || text;
    } catch {
        return text;
    }
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(3)}s`.padEnd(10);
const codeBlock = (text: string) => `\`\`\`\n${text.replaceAll("```", "'''")}\n\`\`\``;

export default definePhoenixPlugin({
    name: "StartupTimings",
    description: "Send .startup to see how long Discord took to connect, with the times that its servers gave. These are the times of the connection, counted from the first one the engine sees, and not of the client's own code. A command instead of a page in the settings",
    authors: ["n3k4a-Edu", "Megumin"],
    vencord: "StartupTimings",
    dispatches: ["READY", "READY_SUPPLEMENTAL"],
    // Its first request starts the clock. Those without a body cost nothing to look at
    requests: /^GET \//,

    start(context) {
        mark(context, "First contact with Discord");
    },
    onRequest({ route }, context) {
        if (route === "/gateway") mark(context, "Asked for the gateway");
        else if (HISTORY.test(route)) mark(context, "First channel opened");
    },
    onDispatch({ t, d }, context) {
        mark(context, t === "READY" ? "Signed in (READY)" : "Everything loaded (READY_SUPPLEMENTAL)");
        if (t === "READY" && Array.isArray(d._trace)) stateOf(context).trace = d._trace.map(String);
    },

    commands: [{
        name: "startup",
        description: "Shows the times of the last start",
        run(_args, context) {
            const { marks, trace } = stateOf(context);
            if (!marks.some(({ event }) => event.includes("READY"))) return "Discord was already connected when this plugin was switched on. Restart Discord first.";
            const lines = marks.map(({ event, time }, i) => seconds(time - marks[0].time) + seconds(time - (marks[i - 1] ?? marks[0]).time) + event);
            return [
                "**Startup Timings**", codeBlock(["Start     Interval  Event", ...lines].join("\n")),
                ...trace.length ? ["**Server Trace**", codeBlock(trace.map(readTrace).join("\n"))] : []
            ].join("\n");
        }
    }]
});
