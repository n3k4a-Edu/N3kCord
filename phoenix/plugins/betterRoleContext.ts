/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { guildIdOf } from "./_shared.ts";
import { findRole, hexOf, rolesOf } from "./shared/roles.ts";
import { system } from "./shared/system.ts";

export default definePhoenixPlugin({
    name: "BetterRoleContext",
    description: "Send .role with a role's mention or name to see its colour, id, position and icon. A command instead of a menu on a right click, without the shortcuts to edit the role and to list its members",
    authors: ["n3k4a-Edu", "Ven", "goodbee", "NightmareSan"],
    vencord: "BetterRoleContext",
    needsCache: true,
    settings: {
        copyColor: {
            type: "boolean",
            description: "Also copy the colour of the role to the clipboard",
            default: false
        },
        roleIconFileFormat: {
            type: "select",
            description: "File format to use when viewing role icons",
            options: ["png", "webp", "jpg"].map(value => ({ label: value, value })),
            default: "png"
        }
    },

    commands: [{
        name: "role",
        description: "Shows the colour, id, position and icon of a role in this server",
        options: "<role>",
        async run(_args, context, { channelId, text }) {
            if (!text) return false;
            const guildId = await guildIdOf(context, channelId);
            if (!guildId) return "This works in the channels of a server.";
            const roles = await rolesOf(context, guildId);
            if (!roles) return "Discord did not give the roles of this server. Try again in a few seconds.";
            const role = findRole(roles, text.trim());
            if (!role) return "There is no such role in this server.";

            const { copyColor, roleIconFileFormat } = context.settings, hex = role.color ? hexOf(role.color) : null;
            if (hex && copyColor) await system.copy(hex);
            const url = role.icon && `https://cdn.discordapp.com/role-icons/${role.id}/${role.icon}.${roleIconFileFormat}?size=1024`;
            return {
                embeds: [{
                    type: "rich",
                    color: role.color || undefined,
                    description: [
                        `<@&${role.id}>`,
                        `Colour: ${hex ? `\`${hex}\`${copyColor ? " (copied)" : ""}` : "none"}`,
                        `ID: \`${role.id}\``,
                        `Position: ${role.position}`,
                        role.unicode_emoji && `Icon: ${role.unicode_emoji}`
                    ].filter(Boolean).join("\n"),
                    ...url && { image: { url, proxy_url: url, width: 128, height: 128 } }
                }]
            };
        }
    }]
});
