/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin } from "../engine/types.ts";
import { perAccount } from "./_shared.ts";
import { lateMessages } from "./shared/messages.ts";
import { idList, remember } from "./shared/state.ts";

const LINK = /(?<!<)https?:\/\/(?:\w+\.)?discord(?:app)?\.com\/channels\/(\d{17,20}|@me)\/(\d{17,20})\/(\d{17,20})/g;

interface State {
    /** Servers and DMs of the account. Links to anything else are not worth a request that Discord will refuse. */
    places: Set<string>;
    /** Embeds by message id. Null means that the message could not be loaded. */
    embeds: Map<string, any>;
    queue: Promise<unknown>;
    /** When Discord allows more requests. */
    pausedUntil: number;
}

const stateOf = perAccount<State>(() => ({ places: new Set(), embeds: new Map(), queue: Promise.resolve(), pausedUntil: 0 }));

function createEmbed(link: string, message: any) {
    const { author, content, attachments = [], embeds = [] } = message;
    const image = attachments.find((file: any) => file.content_type?.startsWith("image/"));
    const others = [
        attachments.length - (image ? 1 : 0) && `${attachments.length - (image ? 1 : 0)} more attachment(s)`,
        embeds.length && `${embeds.length} embed(s)`
    ].filter(Boolean).join(", ");
    return {
        type: "rich",
        url: link,
        author: {
            name: author.global_name ?? author.username,
            ...author.avatar && { icon_url: `https://cdn.discordapp.com/avatars/${author.id}/${author.avatar}.webp?size=64` }
        },
        description: [content, others && `-# ${others}`, `-# <#${message.channel_id}>`].filter(Boolean).join("\n"),
        timestamp: message.timestamp,
        ...image && { image: { url: image.url, proxy_url: image.proxy_url, width: image.width, height: image.height } }
    };
}

async function load(link: string, channel: string, id: string, context: Context<any>) {
    const state = stateOf(context), { embeds } = state;
    if (embeds.has(id)) return !!embeds.get(id);
    if (Date.now() < state.pausedUntil) return false;
    const { status, body } = await context.rest("GET", `/channels/${channel}/messages?limit=1&around=${id}`);
    if (status === 429) state.pausedUntil = Date.now() + (body?.retry_after ?? 5) * 1000;
    // These say nothing about the message, so the next link to it tries again.
    if (status === 429 || status >= 500) return false;
    const message = status === 200 && body?.[0]?.id === id ? body[0] : null;
    remember(embeds, id, message && createEmbed(link, message), 300);
    return !!message;
}

const late = lateMessages((message, context) => {
    if (!message.content) return;
    const { listMode, idList: listed } = context.settings as any, ids = idList(listed), state = stateOf(context);
    const missing: (() => Promise<boolean>)[] = [], seen = new Set<string>();

    for (const [link, guild, channel, id] of message.content.matchAll(LINK)) {
        if (seen.has(id) || seen.size >= 5 || !state.places.has(guild === "@me" ? channel : guild)) continue;
        if ([guild, channel, String(message.author.id)].some(place => ids.has(place)) !== (listMode === "whitelist")) continue;
        seen.add(id);
        const embed = state.embeds.get(id);
        if (embed === undefined) missing.push(() => load(link, channel, id, context));
        else if (embed && !message.embeds?.some((other: any) => other.url === embed.url)) message.embeds = [...message.embeds ?? [], embed];
    }
    if (!missing.length) return;

    // One request at a time, so that a channel full of links does not run into Discord's rate limit.
    const run = async () => {
        let found = false;
        for (const next of missing) found = await next() || found;
        return found;
    };
    const result = state.queue.then(run);
    state.queue = result.catch(() => { });
    return result;
});

export default definePhoenixPlugin({
    name: "MessageLinkEmbeds",
    description: "Adds a preview to messages that link another message. Restart Discord after switching it on",
    authors: ["sunnie", "V", "RyanCaoDev"],
    vencord: "MessageLinkEmbeds",
    settings: {
        listMode: {
            type: "select", description: "Whether to use ID list as blacklist or whitelist", default: "blacklist",
            options: [{ label: "Blacklist", value: "blacklist" }, { label: "Whitelist", value: "whitelist" }]
        },
        idList: { type: "string", description: "Guild/channel/user IDs to blacklist or whitelist (separate with comma)", default: "" }
    },
    dispatches: ["READY", "GUILD_CREATE", "CHANNEL_CREATE", "MESSAGE_CREATE", "MESSAGE_UPDATE", "MESSAGE_DELETE"],
    responses: /^GET \/channels\/\d+\/messages$/,

    onDispatch(frame, context) {
        const { t, d } = frame, { places } = stateOf(context);
        if (t === "READY") {
            for (const { id } of [...d.guilds ?? [], ...d.private_channels ?? []]) places.add(String(id));
            late.onDispatch(frame, context);
        }
        else if (t === "GUILD_CREATE" || t === "CHANNEL_CREATE") places.add(String(d.id));
        else late.onDispatch(frame, context);
    },
    onResponse: late.onResponse
});
