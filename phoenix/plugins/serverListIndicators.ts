/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Sofia Lima
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin, type Settings } from "../engine/types.ts";
import { perAccount } from "./_shared.ts";

const FRIEND = 1;

const settings = {
    mode: {
        type: "select",
        description: "Mode",
        default: "friends",
        options: [
            { label: "Only online friend count", value: "friends" },
            { label: "Only server count", value: "servers" },
            { label: "Both server and online friend counts", value: "both" }
        ]
    }
} satisfies Settings;
type IndicatorContext = Context<typeof settings>;

/** `online` has everyone who is, and is null until Discord said who. */
const accounts = perAccount(() => ({ online: null as Set<string> | null, text: "" }));

function draw(context: IndicatorContext) {
    const account = accounts(context), { cache, settings: { mode }, overlay } = context;
    const lines: string[] = [];
    if (mode !== "servers" && account.online) lines.push(`${[...account.online].filter(id => cache.relationships.get(id)?.type === FRIEND).length} online`);
    if (mode !== "friends" && cache.me) lines.push(`${cache.guilds.size} servers`);
    const text = lines.join("\n");
    if (text === account.text) return;
    account.text = text;
    if (text) overlay.show({ id: "counts", place: "top-left", text });
    else overlay.hide("counts");
}

function learn(presence: any, context: IndicatorContext) {
    const id = String(presence.user_id ?? presence.user?.id), { online } = accounts(context);
    if (presence.status === "offline") online?.delete(id);
    else online?.add(id);
}

export default definePhoenixPlugin({
    name: "ServerListIndicators",
    description: "Shows your online friend count or server count in the top left corner over the server list. It does not scroll with the list. Restart Discord after switching it on to see the friend count",
    authors: ["n3k4a-Edu", "rini"],
    vencord: "ServerListIndicators",
    settings,
    needsCache: true,
    dispatches: ["READY", "READY_SUPPLEMENTAL", "PRESENCE_UPDATE", "RELATIONSHIP_ADD", "RELATIONSHIP_UPDATE", "RELATIONSHIP_REMOVE", "GUILD_CREATE", "GUILD_DELETE"],

    start: draw,
    onSettingsChange: draw,

    onDispatch({ t, d }, context) {
        if (t === "READY_SUPPLEMENTAL") {
            accounts(context).online = new Set();
            for (const presence of d.merged_presences?.friends ?? []) learn(presence, context);
        } else if (t === "PRESENCE_UPDATE") {
            // Those with a server are of its members, and friends get one without
            if (d.guild_id != null) return;
            learn(d, context);
        }
        draw(context);
    }
});
