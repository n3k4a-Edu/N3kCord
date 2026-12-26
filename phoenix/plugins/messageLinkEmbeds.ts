/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin } from "../engine/types.ts";
import { lookups } from "./shared/lookups.ts";
import { lateMessages, listedMessages, originalOf } from "./shared/messages.ts";
import { can } from "./shared/roles.ts";
import { idList } from "./shared/state.ts";

const LINK = /(?<!<)https?:\/\/(?:\w+\.)?discord(?:app)?\.com\/channels\/(\d{17,20}|@me)\/(\d{17,20})\/(\d{17,20})/g;

/** Embeds without their link, by "channel/id". Null means that the message could not be loaded. */
const embeds = lookups<any>(async (key, context, refused) => {
    const [channel, id] = key.split("/");
    const reply = await context.rest("GET", `/channels/${channel}/messages?limit=1&around=${id}`);
    if (reply.status === 404) return null;
    if (reply.status !== 200 || !Array.isArray(reply.body)) return refused(reply);
    return reply.body[0]?.id === id ? createEmbed(reply.body[0]) : null;
}, { limit: 300 });

/** Whether the user can read the linked channel. Discord decides when that is not known. */
function canRead(context: Context<any>, guild: string, channel: string) {
    const { cache, selfId } = context, { guilds, channels } = cache, known = guilds.get(guild);
    if (guild === "@me") return channels.get(channel)?.guild_id === null;
    // A link can name a server that its channel is not in
    if (channels.has(channel) && channels.get(channel)!.guild_id !== guild) return false;
    return !!known && (!known.isComplete || !cache.member(guild, selfId!) || can(context, "VIEW_CHANNEL", guild, channel) && can(context, "READ_MESSAGE_HISTORY", guild, channel));
}

function createEmbed(message: any) {
    const { author, content, attachments = [], embeds = [] } = message;
    const image = attachments.find((file: any) => file.content_type?.startsWith("image/"));
    const others = [
        attachments.length - (image ? 1 : 0) && `${attachments.length - (image ? 1 : 0)} more attachment(s)`,
        embeds.length && `${embeds.length} embed(s)`
    ].filter(Boolean).join(", ");
    return {
        type: "rich",
        author: {
            name: author.global_name ?? author.username,
            ...author.avatar && { icon_url: `https://cdn.discordapp.com/avatars/${author.id}/${author.avatar}.webp?size=64` }
        },
        description: [content, others && `-# ${others}`, `-# <#${message.channel_id}>`].filter(Boolean).join("\n"),
        timestamp: message.timestamp,
        ...image && { image: { url: image.url, proxy_url: image.proxy_url, width: image.width, height: image.height } }
    };
}

const late = lateMessages((message, context) => {
    if (!message.content) return;
    const { listMode, idList: listed } = context.settings as any, ids = idList(listed);
    const missing: string[] = [], seen = new Set<string>();

    // Not what AlwaysTrust made of a link, which is one without a preview
    for (const [link, guild, channel, id] of (originalOf(message).content ?? message.content).matchAll(LINK)) {
        if (seen.has(id) || seen.size >= 5 || !canRead(context, guild, channel)) continue;
        if ([guild, channel, String(message.author.id)].some(place => ids.has(place)) !== (listMode === "whitelist")) continue;
        seen.add(id);
        const key = `${channel}/${id}`, embed = embeds.known(key, context);
        if (embed === undefined) missing.push(key);
        else if (embed && !message.embeds?.some((other: any) => other.url === link)) message.embeds = [...message.embeds ?? [], { ...embed, url: link }];
    }
    if (missing.length) return Promise.all(missing.map(key => embeds.find(key, context))).then(found => found.includes(true));
});

export default definePhoenixPlugin({
    name: "MessageLinkEmbeds",
    description: "Adds a preview to messages that link another message. It happens by itself in channels you open, and for up to 10 messages in a minute. Restart Discord after switching it on",
    authors: ["sunnie", "V", "RyanCaoDev"],
    vencord: "MessageLinkEmbeds",
    automatic: "Loads linked messages in channels you open",
    settings: {
        listMode: {
            type: "select", description: "Whether to use ID list as blacklist or whitelist", default: "blacklist",
            options: [{ label: "Blacklist", value: "blacklist" }, { label: "Whitelist", value: "whitelist" }]
        },
        idList: { type: "string", description: "Guild/channel/user IDs to blacklist or whitelist (separate with comma)", default: "" }
    },
    needsCache: true,
    dispatches: ["READY", "MESSAGE_CREATE", "MESSAGE_UPDATE", "MESSAGE_DELETE"],
    responses: /^GET \/channels\/\d+\/messages$/,

    onDispatch(frame, context) {
        const { t, d } = frame, key = `${d.channel_id}/${d.id}`;
        if (embeds.known(key, context)) {
            if (t === "MESSAGE_DELETE") embeds.add(key, null, context);
            if (t === "MESSAGE_UPDATE" && d.author) embeds.add(key, createEmbed(d), context);
        }
        late.onDispatch(frame, context);
    },
    onResponse(response, context) {
        // Links often lead to a message in the same list
        if (response.status === 200) for (const message of listedMessages(response.body)) if (message.author) embeds.add(`${message.channel_id}/${message.id}`, createEmbed(message), context);
        late.onResponse(response, context);
    }
});
