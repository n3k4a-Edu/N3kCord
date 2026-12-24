/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin, type OverlayItem, type Settings } from "../engine/types.ts";
import { perAccount } from "./_shared.ts";
import { CORNERS, formatDuration } from "./shared/overlay.ts";

const settings = {
    format: {
        type: "select",
        description: "The timer format",
        default: "stopwatch",
        options: [
            { label: "30d 23:00:42", value: "stopwatch" },
            { label: "30d 23h 00m 42s", value: "human" }
        ]
    },
    corner: {
        type: "select",
        description: "Where to show the timer",
        default: "bottom-right",
        options: CORNERS
    }
} satisfies Settings;
type TimerContext = Context<typeof settings>;

const accounts = perAccount(() => ({ channelId: null as string | null, since: 0, cancel: () => { } }));

/** When someone joined, which Discord says in seconds. Null if it does not. */
function joinedAt({ connected_at }: any) {
    const time = Number(connected_at);
    return time > 0 ? time * 1000 : null;
}

function tick(context: TimerContext) {
    const account = accounts(context), { format, corner } = context.settings;
    account.cancel();
    if (account.channelId === null) return context.overlay.hide("timer");
    const elapsed = Math.max(0, Date.now() - account.since);
    context.overlay.show({ id: "timer", place: corner as OverlayItem["place"], text: `In voice for ${formatDuration(elapsed, format === "human")}` });
    account.cancel = context.after(1000 - elapsed % 1000, () => tick(context));
}

function follow(state: any, context: TimerContext) {
    if (context.selfId === null || String(state?.user_id) !== context.selfId) return;
    const account = accounts(context), isHere = String(state.session_id) === context.cache.sessionId;
    // An account is in one call at a time, so another device that joins takes the call from this one
    const channelId = isHere && state.channel_id != null ? String(state.channel_id) : null;
    if (!isHere && state.channel_id == null || channelId === account.channelId) return;
    account.channelId = channelId;
    account.since = joinedAt(state) ?? Date.now();
    tick(context);
}

export default definePhoenixPlugin({
    name: "CallTimer",
    description: "Shows how long you have been in a voice channel or call. It is in a corner of the window instead of the voice panel, and there is no time in other people's hover cards",
    authors: ["n3k4a-Edu", "Ven"],
    vencord: "CallTimer",
    settings,
    needsCache: true,
    dispatches: ["VOICE_STATE_UPDATE"],

    // Switched on during a call
    start: context => follow(context.cache.voiceStates.get(context.selfId ?? ""), context),
    onDispatch: ({ d }, context) => follow(d, context),
    onSettingsChange: tick
});
