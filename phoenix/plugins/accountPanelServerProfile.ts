/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { get, guildIdOf } from "./_shared.ts";

const CDN = "https://cdn.discordapp.com";
/** A field of an embed has room for about this many mentions. */
const MAX_ROLES = 40;

const image = (path: string, hash: string, size: number) => {
    const url = `${CDN}/${path}/${hash}.webp?size=${size}${hash.startsWith("a_") ? "&animated=true" : ""}`;
    return { url, proxy_url: url };
};

export default definePhoenixPlugin({
    name: "AccountPanelServerProfile",
    description: "Send .serverprofile in a server to see your profile as it is there. A command, because a right click on your account panel cannot be added here. Click your name in the answer to open the profile itself",
    authors: ["n3k4a-Edu", "Nuckyz", "Relitrix"],
    vencord: "AccountPanelServerProfile",
    needsCache: true,

    commands: [{
        name: "serverprofile",
        description: "Shows your profile in this server",
        async run(_args, context, { channelId }) {
            const guildId = await guildIdOf(context, channelId), { selfId } = context;
            if (!guildId) return "This works in the channels of a server.";
            const profile = await get(context, `/users/${selfId}/profile?guild_id=${guildId}&with_mutual_guilds=false`);
            if (!profile?.user) return "Discord did not give your profile. Try again in a few seconds.";

            const { user, user_profile: general, guild_member_profile: here } = profile;
            const member = { ...context.cache.member(guildId, selfId!), ...profile.guild_member };
            const ownBanner = member.banner ?? here?.banner;
            const avatar = member.avatar ? image(`guilds/${guildId}/users/${selfId}/avatars`, member.avatar, 256) : user.avatar && image(`avatars/${selfId}`, user.avatar, 256);
            const banner = ownBanner ? image(`guilds/${guildId}/users/${selfId}/banners`, ownBanner, 1024) : user.banner && image(`banners/${selfId}`, user.banner, 1024);
            const roles: string[] = (member.roles ?? []).map((id: unknown) => `<@&${id}>`);
            const fields = [
                ["Pronouns", here?.pronouns || general?.pronouns],
                ["Joined", member.joined_at && `<t:${Math.floor(Date.parse(member.joined_at) / 1000)}:D>`],
                [`Roles (${roles.length})`, roles.slice(0, MAX_ROLES).join(" ") + (roles.length > MAX_ROLES ? " ..." : "")]
            ].filter(([, value]) => value).map(([name, value]) => ({ name, value, inline: false }));
            return {
                content: `<@${selfId}>`,
                embeds: [{
                    type: "rich",
                    title: member.nick ?? user.global_name ?? user.username,
                    description: here?.bio || general?.bio || undefined,
                    fields,
                    ...avatar && { thumbnail: avatar },
                    ...banner && { image: banner }
                }]
            };
        }
    }]
});
