/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin } from "../engine/types.ts";
import { perAccount } from "./_shared.ts";
import { shownNames } from "./shared/names.ts";

/** Servers and their owners. */
const ownersOf = perAccount(() => new Map<string, string>());
const names = shownNames(({ name, guildId, userId }, { cache }) => guildId !== null && cache.guilds.get(guildId)?.owner_id === userId ? `${name} 👑` : undefined);

function learnOwners(context: Context<any>) {
    for (const { id, owner_id } of context.cache.guilds.values()) ownersOf(context).set(id, owner_id);
}

export default definePhoenixPlugin({
    name: "ForceOwnerCrown",
    description: "Shows a crown next to the name of a server's owner, even if the server is large. It is an emoji in the name instead of Discord's icon, so small servers can show both. Your own name has none",
    authors: ["n3k4a-Edu", "D3SOX", "Nickyux"],
    vencord: "ForceOwnerCrown",
    needsCache: true,
    ...names.hooks,
    dispatches: [...names.hooks.dispatches, "GUILD_UPDATE"],

    start(context) {
        names.hooks.start(context);
        learnOwners(context);
        for (const [guildId, ownerId] of ownersOf(context)) if (ownerId !== context.selfId) names.refresh(context, guildId, ownerId);
    },

    onDispatch(frame, context) {
        if (frame.t === "GUILD_UPDATE") {
            const id = String(frame.d.id), before = ownersOf(context).get(id), now = context.cache.guilds.get(id)?.owner_id;
            if (before && now && before !== now) for (const userId of [before, now]) names.refresh(context, id, userId);
        }
        if (["READY", "GUILD_CREATE", "GUILD_UPDATE"].includes(frame.t!)) learnOwners(context);
        names.hooks.onDispatch(frame, context);
    }
});
