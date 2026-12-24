/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { Item } from "../engine/cache.ts";
import { type Answer, type Command, type Context, definePhoenixPlugin } from "../engine/types.ts";
import { get, guildIdOf, idIn } from "./_shared.ts";
import { memberOf } from "./shared/roles.ts";

const CDN = "https://cdn.discordapp.com";
const NO_SERVER = "This works in the channels of a server.";

interface Picture { title: string; path: string; query?: string; }

const pictures = (context: Context<any>, list: (Picture | null | "" | undefined)[], missing: string): Answer => {
    const embeds = list.filter(picture => !!picture).map(({ title, path, query = "" }) => {
        const at = (size: string) => `${CDN}/${path}?size=${size}${query}`, url = at(String(context.settings.imgSize)), original = at("4096");
        return { type: "rich", title, url: original, description: `[Original](${original})`, image: { url, proxy_url: url } };
    });
    return embeds.length ? { embeds } : missing;
};
/** Animated pictures only move as webp. */
const picture = (context: Context<any>, title: string, path: string, hash?: string | null): Picture | null => {
    if (!hash) return null;
    const isAnimated = hash.startsWith("a_");
    return { title, path: `${path}/${hash}.${isAnimated ? "webp" : context.settings.format}`, query: isAnimated ? "&animated=true" : "" };
};

/** A command about a user, who is the author when nobody is named. */
const aboutUser = (name: string, what: string, show: (user: Item, context: Context<any>, channelId: string) => Answer | Promise<Answer>): Command => ({
    name,
    description: `Shows the ${what} of a user, or your own`,
    options: "[@user]",
    async run([word], context, { channelId }) {
        const id = word === undefined ? context.selfId : idIn(word);
        if (!id) return false;
        const user = await get(context, `/users/${id}`) ?? context.cache.users.get(id);
        return user ? show(user, context, channelId) : "Discord did not give this user. Try again in a few seconds.";
    }
});

const aboutServer = (name: string, what: string, path: string, key: "icon" | "banner"): Command => ({
    name,
    description: `Shows the ${what} of this server`,
    async run(_args, context, { channelId }) {
        const guildId = await guildIdOf(context, channelId);
        if (!guildId) return NO_SERVER;
        const guild = context.cache.guilds.get(guildId) ?? await get(context, `/guilds/${guildId}`);
        return pictures(context, [picture(context, `Server ${what}`, `${path}/${guildId}`, guild?.[key])], `This server has no ${what}.`);
    }
});

async function memberIn(context: Context<any>, channelId: string, userId: string) {
    const guildId = await guildIdOf(context, channelId), member = guildId && await memberOf(context, guildId, userId);
    return member ? { member, path: `guilds/${guildId}/users/${userId}` } : null;
}

export default definePhoenixPlugin({
    name: "ViewIcons",
    description: "See pictures in full size with .avatar, .banner and .decoration, for yourself or with a @user, and with .servericon, .serverbanner and .groupicon. Commands instead of a click on the picture and entries in menus",
    authors: ["n3k4a-Edu", "Ven", "TheKodeToad", "Nuckyz", "verticalsync."],
    vencord: "ViewIcons",
    needsCache: true,
    settings: {
        format: {
            type: "select",
            description: "Choose the image format to use for non-animated images. Animated images will always use .webp",
            options: ["webp", "png", "jpg"].map(value => ({ label: value, value })),
            default: "webp"
        },
        imgSize: {
            type: "select",
            description: "The image size to use",
            options: ["128", "256", "512", "1024", "2048", "4096"].map(value => ({ label: value, value })),
            default: "1024"
        }
    },

    commands: [
        aboutUser("avatar", "avatar", async (user, context, channelId) => {
            const here = await memberIn(context, channelId, user.id);
            // Discord's own pictures for those who have none
            const fallback = { title: "Avatar", path: `embed/avatars/${(BigInt(user.id) >> 22n) % 6n}.png` };
            return pictures(context, [picture(context, "Avatar", `avatars/${user.id}`, user.avatar) ?? fallback, here && picture(context, "Server avatar", `${here.path}/avatars`, here.member.avatar)], "");
        }),
        aboutUser("banner", "banner", async (user, context, channelId) => {
            const here = await memberIn(context, channelId, user.id);
            return pictures(context, [picture(context, "Banner", `banners/${user.id}`, user.banner), here && picture(context, "Server banner", `${here.path}/banners`, here.member.banner)], `<@${user.id}> has no banner.`);
        }),
        aboutUser("decoration", "avatar decoration", (user, context) => {
            const asset = user.avatar_decoration_data?.asset;
            // These only exist as png, which moves when it is passed through as it is
            return pictures(context, [asset && { title: "Avatar decoration", path: `avatar-decoration-presets/${asset}.png`, query: "&passthrough=true" }], `<@${user.id}> has no avatar decoration.`);
        }),
        aboutServer("servericon", "icon", "icons", "icon"),
        aboutServer("serverbanner", "banner", "banners", "banner"),
        {
            name: "groupicon",
            description: "Shows the icon of this group",
            run(_args, context, { channelId }) {
                const channel = context.cache.channels.get(channelId);
                if (channel?.guild_id !== null || channel.type !== 3) return "This works in a group.";
                return pictures(context, [picture(context, "Group icon", `channel-icons/${channelId}`, channel.icon)], "This group has no icon.");
            }
        }
    ]
});
