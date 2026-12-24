/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin, type Frame } from "../engine/types.ts";
import { markedNames } from "./shared/names.ts";
import { addBioLine, PROFILE } from "./shared/profiles.ts";
import { can } from "./shared/roles.ts";

/** The voice channel of someone in a server, if the user can see it. */
function channelOf(userId: string, context: Context<any>) {
    const { cache } = context, channel = cache.channels.get(cache.voiceStates.get(userId)?.channel_id);
    return channel?.guild_id && can(context, "VIEW_CHANNEL", channel.guild_id, channel.id) ? channel : null;
}

const names = markedNames((userId, guildId, context) => guildId !== null && context.settings.showInNames && channelOf(userId, context) ? "🔊" : "");

function usersIn({ t, d }: Frame): unknown[] {
    switch (t) {
        case "VOICE_STATE_UPDATE": return [d.user_id];
        case "VOICE_STATE_UPDATE_BATCH": return (d.voice_states ?? []).map((state: any) => state.user_id);
        case "PASSIVE_UPDATE_V2": return [...(d.updated_voice_states ?? []).map((state: any) => state.user_id), ...d.removed_voice_states ?? []];
    }
    return [];
}

export default definePhoenixPlugin({
    name: "UserVoiceShow",
    description: "Shows an indicator when a user is in a Voice Channel of a server. It is an emoji behind the name and a link in About Me instead of an icon that you can click. The friends and DM lists do not have it, and neither has your own name",
    authors: ["n3k4a-Edu", "Nuckyz", "LordElias"],
    vencord: "UserVoiceShow",
    settings: {
        showInUserProfileModal: { type: "boolean", description: "Show a user's Voice Channel in their profile", default: true },
        showInNames: { type: "boolean", description: "Show a user's Voice Channel indicator in the member list and in messages", default: true }
    },
    needsCache: true,
    ...names.hooks,
    dispatches: [...names.hooks.dispatches, "VOICE_STATE_UPDATE_BATCH", "PASSIVE_UPDATE_V2"],

    onDispatch(frame, context) {
        const guildId = frame.d?.guild_id == null ? null : String(frame.d.guild_id);
        // Before the names in the event itself, which the client may not use
        for (const userId of usersIn(frame)) names.update(context, String(userId), guildId);
        names.hooks.onDispatch(frame, context);
    },

    onResponse(response, context) {
        names.hooks.onResponse(response, context);
        if (!context.settings.showInUserProfileModal || !PROFILE.test(`${response.method} ${response.route}`)) return;
        const channel = channelOf(response.route.split("/")[2], context);
        if (channel) addBioLine(response, context, `In voice: <#${channel.id}>`);
    },

    onSettingsChange(context) {
        for (const userId of names.seen(context)) names.update(context, userId);
    }
});
