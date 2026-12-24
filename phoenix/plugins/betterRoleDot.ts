/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { guildIdOf, idIn } from "./_shared.ts";
import { colorRoleOf, hexOf, memberOf, rolesOf } from "./shared/roles.ts";
import { system } from "./shared/system.ts";

export default definePhoenixPlugin({
    name: "BetterRoleDot",
    description: "Send .rolecolor @user to copy the colour that their roles give them. A command instead of a click on the role dot. Role dots and coloured names at the same time are not possible here",
    authors: ["n3k4a-Edu", "Ven", "AutumnVN"],
    vencord: "BetterRoleDot",
    needsCache: true,

    commands: [{
        name: "rolecolor",
        description: "Copies the role colour of someone in this server",
        options: "<@user>",
        async run([word], context, { channelId }) {
            const userId = idIn(word);
            if (!userId) return false;
            const guildId = await guildIdOf(context, channelId);
            if (!guildId) return "This works in the channels of a server.";
            const [roles, member] = await Promise.all([rolesOf(context, guildId), memberOf(context, guildId, userId)]);
            if (!roles) return "Discord did not give the roles of this server. Try again in a few seconds.";
            if (!member) return "This person is not in this server.";
            const role = colorRoleOf(roles, member);
            if (!role) return `<@${userId}> has no role with a colour.`;

            const hex = hexOf(role.color);
            await system.copy(hex);
            return { embeds: [{ type: "rich", color: role.color, description: `Copied \`${hex}\`, which <@${userId}> has from <@&${role.id}>` }] };
        }
    }]
});
