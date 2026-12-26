/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin } from "../engine/types.ts";
import { window } from "./shared/window.ts";

const VOICE = [2, 13];

/** One click still opens the channel that the user is in, unless another one has the same name. */
function follow(state: any, context: Context<any>) {
    if (context.selfId === null || String(state?.user_id) !== context.selfId) return;
    const isHere = String(state.session_id) === context.cache.sessionId;
    const channel = isHere && state.channel_id != null ? context.cache.channels.get(String(state.channel_id)) : null;
    const name = String(channel?.name ?? ""), same = [...context.cache.channels.values()].filter(other => VOICE.includes(other.type) && String(other.name).toLowerCase() === name.toLowerCase());
    window.set("joined", same.length === 1 ? name : "");
}

export default definePhoenixPlugin({
    name: "VoiceChatDoubleClick",
    description: "Join voice chats via double click instead of single click. While Phoenix is in front and the mouse rests on a voice channel, the first click does not reach Phoenix, so to drag a channel, click it first. It knows voice channels by the name that Phoenix gives to screen readers, so it needs Discord in English. Invites are as before. Not seen in Phoenix's main window yet",
    authors: ["n3k4a-Edu", "V", "D3SOX"],
    vencord: "VoiceChatDoubleClick",
    needsCache: true,
    dispatches: ["VOICE_STATE_UPDATE"],

    start(context) {
        window.start(context, "joins");
        follow(context.cache.voiceStates.get(context.selfId ?? ""), context);
    },
    stop(context) {
        window.set("joined", "");
        window.stop(context);
    },
    onDispatch: ({ d }, context) => follow(d, context)
});
