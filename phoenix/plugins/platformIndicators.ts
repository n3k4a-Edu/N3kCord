/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin, type Frame } from "../engine/types.ts";
import { perAccount } from "./_shared.ts";
import { PEOPLE_RESPONSES } from "./shared/members.ts";
import { markedNames } from "./shared/names.ts";
import { addBioLine, PROFILE } from "./shared/profiles.ts";
import { remember } from "./shared/state.ts";

const PLATFORMS: Record<string, string> = { desktop: "🖥️ Desktop", web: "🌐 Web", mobile: "📱 Mobile", embedded: "🎮 Embedded (Console or Game)", vr: "🥽 VR" };

const platformsOf = perAccount(() => new Map<string, string[]>());
const names = markedNames((userId, guildId, context) => {
    if (guildId === null || !context.settings.names || context.cache.users.get(userId)?.bot) return "";
    return (platformsOf(context).get(userId) ?? []).map(platform => PLATFORMS[platform].split(" ")[0]).join("");
}, { showsSelf: () => true });

/** Returns those whose devices changed. */
function learn({ t, d }: Frame, context: Context<any>) {
    const known = platformsOf(context), changed: string[] = [];
    function set(id: unknown, status: object) {
        const userId = String(id), platforms = Object.keys(PLATFORMS).filter(platform => platform in status);
        if (id == null || platforms.join() === (known.get(userId) ?? []).join()) return;
        if (platforms.length) remember(known, userId, platforms, 20_000);
        else known.delete(userId);
        changed.push(userId);
    }
    const add = (presence: any) => { if (presence?.client_status) set(presence.user?.id ?? presence.user_id, presence.client_status); };

    switch (t) {
        case "PRESENCE_UPDATE":
            add(d);
            break;
        case "READY":
        case "SESSIONS_REPLACE": {
            const sessions = t === "READY" ? d.sessions : d;
            if (Array.isArray(sessions)) set(context.selfId, Object.fromEntries(sessions.map(session => [session.client_info?.client, session.status])));
            break;
        }
        case "READY_SUPPLEMENTAL":
            for (const list of [d.merged_presences?.friends, ...d.merged_presences?.guilds ?? []]) list?.forEach(add);
            break;
        case "GUILD_CREATE":
        case "GUILD_MEMBERS_CHUNK":
            d.presences?.forEach(add);
            break;
        case "GUILD_MEMBER_LIST_UPDATE":
            for (const { items = [], item } of d.ops ?? []) for (const entry of [...items, item]) if (entry?.member?.presence) add({ user: entry.member.user, ...entry.member.presence });
    }
    return changed;
}

export default definePhoenixPlugin({
    name: "PlatformIndicators",
    description: "Adds platform indicators (Desktop, Mobile, Web...) to users in servers and in profiles. They are emojis behind the name and a line in About Me instead of icons in the color of the status. The member list and messages always have the same names",
    authors: ["n3k4a-Edu", "kemo", "sunnie", "Nuckyz", "V"],
    vencord: "PlatformIndicators",
    settings: {
        names: { type: "boolean", description: "Show indicators in the member list and inside messages", default: true },
        badges: { type: "boolean", description: "Show indicators in user profiles", default: true }
    },
    needsCache: true,
    ...names.hooks,
    dispatches: [...names.hooks.dispatches, "PRESENCE_UPDATE", "SESSIONS_REPLACE"],
    responses: PEOPLE_RESPONSES,

    onDispatch(frame, context) {
        const changed = learn(frame, context);
        names.hooks.onDispatch(frame, context);
        for (const userId of changed) names.update(context, userId);
    },

    onResponse(response, context) {
        names.hooks.onResponse(response, context);
        if (!context.settings.badges || !PROFILE.test(`${response.method} ${response.route}`)) return;
        const platforms = platformsOf(context).get(response.route.split("/")[2]);
        if (platforms) addBioLine(response, context, `On: ${platforms.map(platform => PLATFORMS[platform]).join(", ")}`);
    },

    onSettingsChange(context) {
        for (const userId of names.seen(context)) names.update(context, userId);
    }
});
