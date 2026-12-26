/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { release, version } from "node:os";

import { type Context, definePhoenixPlugin } from "../engine/types.ts";
import { system } from "./shared/system.ts";
import { window } from "./shared/window.ts";

/** What the plugins look for in Phoenix's window. No other name gets into the report. */
const NAMES = [
    "Favorites", "Trending GIFs", "GIFs", "Stickers", "Emoji", "Upload a File", "Create Thread", "Create Poll", "Use Apps", "View All Roles", "Collapse Roles", "Roles",
    "Edit", "Edit Message", "Reply", "Forward", "Add Reaction", "More", "Delete Message", "Message Actions", "User Settings", "Mute", "Deafen", "Direct Messages", "Add a Server", "Visit Site", "Go Back"
];
const REPORT_MS = 7000;

function infoOf({ engine: { about } }: Context) {
    const info = {
        N3kCord: about.n3kcord ?? "unknown",
        Vencord: about.vencord ?? "unknown",
        Client: `Discord Phoenix ${about.phoenix ?? "(unknown version)"}`,
        Platform: `${version()} (${release()})`
    };
    return `>>> ${Object.entries(info).map(([name, value]) => `**${name}**: ${value}`).join("\n")}`;
}

function pluginList({ engine }: Context) {
    const plugins = engine.plugins(), running = plugins.filter(plugin => plugin.running), stopped = plugins.filter(plugin => plugin.enabled && !plugin.running);
    const list = (title: string, some: typeof plugins) => `**${title} (${some.length}):**\n\`\`\`\n${some.map(({ name }) => name).join(", ")}\n\`\`\``;
    return [list("Enabled Plugins", running), ...stopped.length ? [list("Stopped after errors", stopped)] : []].join("\n");
}

/** Ends the report that is made now. */
let endReport: ((lines: string[] | null) => void) | null = null;

/** What Phoenix shows to screen readers, with only the names above. */
async function windowReport(context: Context) {
    if (endReport) return "Another report is made at the moment.";
    const { promise, resolve } = Promise.withResolvers<string[] | null>();
    endReport = resolve;
    window.listen("report", resolve);
    window.start(context, "report");
    // It takes a moment to start
    context.after(1500, () => window.say("report", ...NAMES));
    context.after(REPORT_MS, () => resolve(null));
    const lines = await promise;
    endReport = null;
    window.stop(context);
    return lines?.join("\n") ?? "Phoenix did not answer. Try it again, and keep its window in front.";
}

export default definePhoenixPlugin({
    name: "SupportHelper",
    description: "Send .debug to copy what helps others to help you: the versions of N3kCord, Discord and Windows, and your plugins. Paste it yourself where you ask for help. It has no names of accounts, servers or files. The checks for Vencord's own support server are not here",
    authors: ["n3k4a-Edu", "Ven"],
    vencord: "SupportHelper",
    // Its timers do not run any more then
    stop: () => endReport?.(null),

    commands: [{
        name: "debug",
        description: "Copies debug info. With \"plugins\" only the list of plugins, and with \"window\" which buttons Phoenix has, without anything you wrote",
        options: "[plugins | window]",
        async run([what], context) {
            if (what === "window") {
                const report = `${infoOf(context)}\n${await windowReport(context)}`;
                await system.copy(report);
                return `The report is in your clipboard. Read it before you share it:\n\`\`\`\n${report}\n\`\`\``;
            }
            if (what !== undefined && what !== "plugins") return false;
            const text = what ? pluginList(context) : `${infoOf(context)}\n${pluginList(context)}`;
            await system.copy(text);
            return `${text}\n-# This is in your clipboard now.`;
        }
    }]
});
