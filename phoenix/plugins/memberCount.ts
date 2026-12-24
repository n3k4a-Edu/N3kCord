/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin, type Settings } from "../engine/types.ts";
import { perAccount } from "./_shared.ts";
import { openedChannel } from "./shared/opened.ts";
import { can } from "./shared/roles.ts";

const settings = {
    voiceActivity: {
        type: "boolean",
        description: "Show voice activity with member count",
        default: true
    }
} satisfies Settings;
type CountContext = Context<typeof settings>;

const accounts = perAccount(() => ({ counts: new Map<string, { online: number | null; total: number | null; }>(), text: null as string | null }));
const { format } = new Intl.NumberFormat("en");

function inVoice(context: CountContext, guildId: string) {
    const { cache } = context;
    // Which channels the user may see is only known with all roles
    const isKnown = cache.guilds.get(guildId)?.isComplete;
    return cache.voiceStates.values().filter(state => state.guild_id === guildId && (!isKnown || can(context, "VIEW_CHANNEL", guildId, state.channel_id))).toArray().length;
}

function draw(context: CountContext) {
    const account = accounts(context), guildId = opened.current(context)?.guildId;
    const counts = guildId ? account.counts.get(guildId) : undefined;
    const total = counts?.total ?? (guildId ? context.cache.guilds.get(guildId)?.member_count : null);
    let text: string | null = null;
    if (guildId && total != null) {
        const voice = context.settings.voiceActivity ? inVoice(context, guildId) : 0;
        text = [`${counts?.online == null ? "?" : format(counts.online)} online`, `${format(Number(total))} members`, ...voice ? [`${format(voice)} in voice`] : []].join(" · ");
    }
    if (text === account.text) return;
    account.text = text;
    if (text === null) context.overlay.hide("count");
    else context.overlay.show({ id: "count", place: "top-right", text });
}

const opened = openedChannel((_opened, context) => draw(context));

function onList({ guild_id, member_count, online_count, groups }: any, context: CountContext) {
    const isOnline = ({ id }: any) => id !== "offline";
    const online = online_count ?? (Array.isArray(groups) ? groups.filter(isOnline).reduce((sum, { count }) => sum + Number(count), 0) : null);
    accounts(context).counts.set(String(guild_id), { online: online === null ? null : Number(online), total: member_count == null ? null : Number(member_count) });
}

export default definePhoenixPlugin({
    name: "MemberCount",
    description: "Shows the number of online members, total members, and users in voice channels of the server you look at, in the top right corner above the member list. There are no numbers in the server tooltip. Starts with the next channel you open",
    authors: ["n3k4a-Edu", "Ven", "Commandtechno", "Apexo"],
    vencord: "MemberCount",
    settings,
    needsCache: true,
    ...opened.hooks,
    dispatches: ["GUILD_MEMBER_LIST_UPDATE", "READY_SUPPLEMENTAL", "GUILD_CREATE", "GUILD_UPDATE", "GUILD_DELETE", "VOICE_STATE_UPDATE", "VOICE_STATE_UPDATE_BATCH", "PASSIVE_UPDATE_V2"],

    onDispatch({ t, d }, context) {
        if (t === "GUILD_MEMBER_LIST_UPDATE") onList(d, context);
        draw(context);
    },
    onSettingsChange: draw
});
