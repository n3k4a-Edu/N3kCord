/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { Item } from "../engine/cache.ts";
import { type Context, definePhoenixPlugin } from "../engine/types.ts";
import { perAccount } from "./_shared.ts";

/** The lists that Discord sent, to bring them back when the plugin is switched off. */
const emojisOf = perAccount(() => new Map<string, Item[]>());

function hideEmojis(guild: any, context: Context<any>) {
    if (!guild?.emojis?.length) return;
    emojisOf(context).set(String(guild.id), guild.emojis);
    guild.emojis = [];
}

// Emojis in messages and reactions still show, as they carry their id. The server settings load their own list.
export default definePhoenixPlugin({
    name: "NoServerEmojis",
    description: "Do not show server emojis in the autocomplete menu, only unicode emojis. Unlike in Vencord, they are also gone from the emoji picker, and there is no choice for those of the current server only. Restart Discord after switching it on",
    authors: ["n3k4a-Edu", "UlyssesZhan"],
    vencord: "NoServerEmojis",
    dispatches: ["READY", "GUILD_CREATE", "GUILD_UPDATE", "GUILD_EMOJIS_UPDATE", "GUILD_DELETE"],

    stop(context) {
        for (const [guild_id, emojis] of emojisOf(context)) context.dispatch("GUILD_EMOJIS_UPDATE", { guild_id, emojis });
    },

    onDispatch({ t, d }, context) {
        if (t === "READY") for (const guild of d.guilds ?? []) hideEmojis(guild, context);
        else if (t === "GUILD_CREATE" || t === "GUILD_UPDATE") hideEmojis(d, context);
        else if (t === "GUILD_DELETE") emojisOf(context).delete(String(d.id));
        else {
            emojisOf(context).set(String(d.guild_id), d.emojis);
            return false;
        }
    }
});
