/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { fieldAt, VARINT, varint, withField, writeFields } from "../engine/proto.ts";
import { definePhoenixPlugin } from "../engine/types.ts";
import { get, refusalOf } from "./_shared.ts";
import { partOf, savePart, SHOW_CURRENT_GAME, STATUS } from "./shared/settings.ts";

const STATUSES = ["online", "idle", "dnd", "invisible"];
/** Discord does not publish the numbers of these fields, so nothing is written unless they are what they should be. */
function isStatus(part: Buffer) {
    try {
        return STATUSES.includes(String(fieldAt(part, 1, 1)));
    } catch {
        return false;
    }
}

const describe = (what: string, isShown: boolean) => `${what} is now **${isShown ? "on" : "off"}**.`;

export default definePhoenixPlugin({
    name: "GameActivityToggle",
    description: "Send .gameactivity to switch whether others see the game you play, and .spotifyactivity for what you hear on Spotify. This changes the settings of your account, as Discord's own switches do. Commands instead of a button next to mute and deafen",
    authors: ["n3k4a-Edu", "Nuckyz", "RuukuLada"],
    vencord: "GameActivityToggle",
    needsCache: true,

    commands: [
        {
            name: "gameactivity",
            description: "Switches game activity on or off",
            async run(_args, context) {
                const status = partOf(context, STATUS);
                if (!status || !isStatus(status)) return "Your account settings are not known or look different than expected, so nothing was changed.";
                const setting = fieldAt(status, SHOW_CURRENT_GAME);
                // It is on until someone switches it off, and an empty one means off
                const isShown = !setting || !!fieldAt(setting, 1)?.some(byte => byte & 0x7f);
                const next = isShown ? Buffer.alloc(0) : writeFields([{ no: 1, type: VARINT, value: varint(1) }]);
                return refusalOf(await savePart(context, STATUS, withField(status, [SHOW_CURRENT_GAME], next))) ?? describe("Game activity", !isShown);
            }
        },
        {
            name: "spotifyactivity",
            description: "Switches Spotify activity on or off",
            async run(_args, context) {
                const connections = await get(context, "/users/@me/connections");
                if (!Array.isArray(connections)) return "Discord did not give your connections. Try again in a few seconds.";
                const accounts = connections.filter(({ type, revoked }) => type === "spotify" && !revoked);
                if (accounts.length !== 1) return accounts.length ? "You have more than one Spotify account connected, so use Discord's settings." : "You have no Spotify account connected.";
                const [{ id, show_activity: isShown }] = accounts;
                return refusalOf(await context.rest("PATCH", `/users/@me/connections/spotify/${encodeURIComponent(id)}`, { show_activity: !isShown })) ?? describe("Spotify activity", !isShown);
            }
        }
    ]
});
