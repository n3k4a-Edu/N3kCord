/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated, ant0n, FieryFlames and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { perAccount } from "./_shared.ts";
import { listedMessages } from "./shared/messages.ts";
import { remember } from "./shared/state.ts";

const NORMAL = 0;
/** About as long as the effect of one plays. */
const PLAYING_MS = 5000;

const stateOf = perAccount(() => ({
    /** When the last ones began to play. */
    times: [] as number[],
    /** Those that the client believes to be normal ones. */
    calmed: new Map<string, true>(),
    /** The user's own that the client believes to be normal ones, until Discord confirms them. */
    raised: new Map<string, true>()
}));

const keyOf = ({ message_id, user_id, emoji }: any) => [message_id, user_id, emoji?.id ?? emoji?.name].map(String).join("/");

function calm(d: any) {
    d.burst = false;
    d.type = NORMAL;
    delete d.burst_colors;
}

export default definePhoenixPlugin({
    name: "SuperReactionTweaks",
    description: "Limits how many Super Reactions of others play at once. Further ones appear as normal reactions until the channel is loaded again. More than Discord's own limit is not possible. Can also make your reactions super by default if you have Nitro",
    authors: ["n3k4a-Edu", "Fiery", "ant0n"],
    vencord: "SuperReactionTweaks",
    settings: {
        superReactByDefault: { type: "boolean", description: "Reactions from the reaction picker are Super Reactions, if you have Nitro. The picker does not show it", default: false },
        superReactionPlayingLimit: { type: "number", description: "Max Super Reactions to play at once. 0 to disable playing Super Reactions", default: 5, min: 0, max: 20 }
    },
    needsCache: true,
    dispatches: ["MESSAGE_REACTION_ADD", "MESSAGE_REACTION_REMOVE"],
    responses: /^GET \/channels\/\d+\/messages$/,
    requests: /^PUT \/channels\/\d+\/messages\/\d+\/reactions\/[^/]+\/(?:@|%40)me$/,

    onDispatch({ t, d }, context) {
        if (!d.burst) return;
        const state = stateOf(context), key = keyOf(d);
        if (String(d.user_id) === context.selfId) {
            // Otherwise it would count as a normal one too
            if (t === "MESSAGE_REACTION_ADD" && state.raised.delete(key)) context.dispatch("MESSAGE_REACTION_REMOVE", { ...d, burst: false, type: NORMAL });
            return;
        }
        if (t === "MESSAGE_REACTION_REMOVE") {
            if (state.calmed.delete(key)) calm(d);
            return;
        }
        const now = Date.now();
        state.times = state.times.filter(time => time > now - PLAYING_MS);
        if (state.times.length < context.settings.superReactionPlayingLimit) return void state.times.push(now);
        remember(state.calmed, key, true, 1000);
        calm(d);
    },

    onResponse({ body }, context) {
        // The client shows them as they really are from now on
        const { calmed } = stateOf(context), loaded = new Set(listedMessages(body).map(({ id }) => String(id)));
        for (const key of calmed.keys()) if (loaded.has(key.split("/", 1)[0])) calmed.delete(key);
    },

    onRequest({ route, query }, context) {
        const { settings, cache, selfId } = context;
        if (!settings.superReactByDefault || !cache.me?.premium_type || query.get("type") !== "0" || !/Reaction Picker$/.test(query.get("location") ?? "")) return;
        query.set("type", "1");
        const [, , , , message_id, , emoji] = route.split("/"), [name, id] = decodeURIComponent(emoji).split(":");
        remember(stateOf(context).raised, keyOf({ message_id, user_id: selfId, emoji: { name, id } }), true, 100);
    }
});
