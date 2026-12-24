/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { addBioLine, PROFILE } from "./shared/profiles.ts";

const GROUP_DM = 3;
/** More would make the profile very long. */
const MAX_GROUPS = 10;

export default definePhoenixPlugin({
    name: "MutualGroupDMs",
    description: "Shows mutual group DMs in profiles. They are links in a line of About Me instead of a tab, and there is no line when you have none in common",
    authors: ["n3k4a-Edu", "amia"],
    vencord: "MutualGroupDMs",
    needsCache: true,
    responses: PROFILE,

    onResponse(response, context) {
        const { channels, users, relationships } = context.cache, userId = response.route.split("/")[2];
        const nameOf = (id: string) => {
            const user = users.get(id);
            return relationships.get(id)?.nickname || user?.global_name || user?.username;
        };
        const lastUse = ({ id, last_message_id }: Record<string, any>) => BigInt(last_message_id ?? id);
        const groups = [...channels.values()].filter(({ type, recipient_ids }) => type === GROUP_DM && recipient_ids?.includes(userId))
            .sort((a, b) => lastUse(a) < lastUse(b) ? 1 : -1);
        if (!groups.length) return;

        const links = groups.slice(0, MAX_GROUPS).map(({ id, name, recipient_ids }) => {
            const text: string = name || recipient_ids.map(nameOf).filter(Boolean).join(", ") || "Unnamed";
            return `[${text.replace(/[[\]]/g, "")}](https://discord.com/channels/@me/${id})`;
        });
        if (groups.length > MAX_GROUPS) links.push(`${groups.length - MAX_GROUPS} more`);
        addBioLine(response, context, `${groups.length} Mutual Group${groups.length > 1 ? "s" : ""}: ${links.join(", ")}`);
    }
});
