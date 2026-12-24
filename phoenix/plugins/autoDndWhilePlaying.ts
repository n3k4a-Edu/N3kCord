/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { perAccount } from "./_shared.ts";

const PLAYING = 0;

const accounts = perAccount(() => ({
    /** The status the user had when the game was first seen. */
    own: null as string | null,
    /** The user picked a status during the game, or is invisible, so theirs stays. */
    hasChosen: false
}));

// Vencord changes the status setting and puts it back after the game. Here only the presence sent to Discord changes,
// so there is nothing to put back and the client keeps showing your own status. The presence only names a game when the
// client shares it.
export default definePhoenixPlugin({
    name: "AutoDNDWhilePlaying",
    description: "Shows another status, such as Do Not Disturb, while you play a game. Activity sharing has to be on in Discord's settings. There are no rules for single games",
    authors: ["n3k4a-Edu", "thororen", "Guliveer"],
    vencord: "AutoDNDWhilePlaying",
    settings: {
        statusToSet: {
            type: "select",
            description: "Status to show while playing a game",
            default: "dnd",
            options: [
                { label: "Online", value: "online" },
                { label: "Idle", value: "idle" },
                { label: "Do Not Disturb", value: "dnd" },
                { label: "Invisible", value: "invisible" }
            ]
        }
    },
    sends: [3],

    onSend({ d }, context) {
        if (typeof d?.status !== "string") return;
        const account = accounts(context);

        if (!["online", "idle", "dnd"].includes(d.status)) {
            // An invisible client may leave its games out, so this cannot count as the end of a game
            if (d.status === "invisible") account.hasChosen = true;
            return;
        }
        if (!Array.isArray(d.activities) || !d.activities.some((activity: any) => activity?.type === PLAYING)) {
            account.own = null;
            account.hasChosen = false;
            return;
        }

        // While away the client itself turns online into idle, which is not a choice
        const isAway = !!d.since;
        if (!isAway) {
            if (account.own !== null && account.own !== d.status) account.hasChosen = true;
            account.own = d.status;
        }
        if (account.hasChosen) return;

        const { statusToSet } = context.settings;
        d.status = statusToSet === "online" && isAway ? "idle" : statusToSet;
    }
});
