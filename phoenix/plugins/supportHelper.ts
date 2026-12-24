/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { release, version } from "node:os";

import { type Context, definePhoenixPlugin } from "../engine/types.ts";
import { system } from "./shared/system.ts";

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

export default definePhoenixPlugin({
    name: "SupportHelper",
    description: "Send .debug to copy what helps others to help you: the versions of N3kCord, Discord and Windows, and your plugins. Paste it yourself where you ask for help. It has no names of accounts, servers or files. The checks for Vencord's own support server are not here",
    authors: ["n3k4a-Edu", "Ven"],
    vencord: "SupportHelper",

    commands: [{
        name: "debug",
        description: "Copies debug info. With \"plugins\" only the list of plugins",
        options: "[plugins]",
        async run([what], context) {
            if (what !== undefined && what !== "plugins") return false;
            const text = what ? pluginList(context) : `${infoOf(context)}\n${pluginList(context)}`;
            await system.copy(text);
            return `${text}\n-# This is in your clipboard now.`;
        }
    }]
});
