/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin, type PluginInfo } from "../engine/types.ts";

const showCommand = ({ name, description, options }: PluginInfo["commands"][number]) => `- \`.${name}${options ? ` ${options}` : ""}\` ${description}`;
const stateOf = ({ enabled, running }: PluginInfo) => running ? "on" : enabled ? "stopped after errors" : "off";

export default definePhoenixPlugin({
    name: "VencordToolbox",
    description: "Send .toolbox to see your running Phoenix plugins and their commands, .toolbox <name> for one of them, and .toolbox on <name> or .toolbox off <name> to switch it. A command instead of a button in the title bar",
    authors: ["n3k4a-Edu", "Ven", "AutumnVN"],
    vencord: "VencordToolbox",

    commands: [{
        name: "toolbox",
        description: "Lists your plugins and their commands, or switches one",
        options: "[on|off] [plugin]",
        run([first, second, ...rest], { engine }) {
            const plugins = engine.plugins();
            if (first === undefined) {
                const running = plugins.filter(plugin => plugin.running), silent = running.filter(({ commands }) => !commands.length);
                return [
                    ...running.filter(({ commands }) => commands.length).map(({ name, commands }) => `**${name}**\n${commands.map(showCommand).join("\n")}`),
                    // Translate and some others have commands that the engine does not know
                    ...silent.length ? [`**Others:** ${silent.map(({ name }) => name).join(", ")}`] : []
                ].join("\n");
            }
            const isSwitch = second !== undefined;
            if (isSwitch && !["on", "off"].includes(first) || rest.length) return false;
            const wanted = (second ?? first).toLowerCase(), plugin = plugins.find(({ name }) => name.toLowerCase() === wanted);
            if (!plugin) return "There is no plugin with this name. N3kCord's Phoenix page lists all of them.";
            if (!isSwitch) return [`**${plugin.name}** is ${stateOf(plugin)}`, plugin.description, ...plugin.commands.map(showCommand)].join("\n");

            const shouldRun = first === "on";
            if (plugin.enabled === shouldRun) return `**${plugin.name}** is already ${stateOf(plugin)}.`;
            if (!engine.setEnabled(plugin.name, shouldRun)) return "This can only be changed on N3kCord's Phoenix page.";
            if (shouldRun) return `**${plugin.name}** is on now.\n${plugin.description}`;
            return `**${plugin.name}** is off now.${plugin.name === "VencordToolbox" ? " Only N3kCord's Phoenix page can switch it on again." : ""}`;
        }
    }]
});
