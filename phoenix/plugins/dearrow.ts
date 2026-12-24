/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { lateMessages } from "./shared/messages.ts";
import { remember } from "./shared/state.ts";

const EMBED_URL = /https:\/\/www\.youtube\.com\/embed\/([a-zA-Z0-9_-]{11})/;

interface Branding { title?: string; thumbnail?: string; }

const brandings = new Map<string, Branding>();

async function load(video: string) {
    const response = await fetch(`https://sponsor.ajay.app/api/branding?videoID=${video}`, { signal: AbortSignal.timeout(15_000) });
    // Dearrow answers 404 for videos that nobody has changed.
    if (!response.ok && response.status !== 404) return false;
    const { titles = [], thumbnails = [] } = response.ok ? await response.json() as any : {};
    const branding: Branding = {};
    if (titles[0]?.votes >= 0) branding.title = titles[0].title.replace(/(^|\s)>(\S)/g, "$1$2");
    if (thumbnails[0]?.votes >= 0 && !thumbnails[0].original)
        branding.thumbnail = `https://dearrow-thumb.ajay.app/api/v1/getThumbnail?videoID=${video}&time=${thumbnails[0].timestamp}`;
    remember(brandings, video, branding, 500);
    return !!(branding.title || branding.thumbnail);
}

const late = lateMessages((message, context) => {
    const { replaceElements } = context.settings as any;
    const missing = new Set<string>();
    for (const embed of message.embeds ?? []) {
        const video = embed.provider?.name === "YouTube" && EMBED_URL.exec(embed.video?.url)?.[1];
        if (!video) continue;
        const branding = brandings.get(video);
        if (!branding) missing.add(video);
        if (branding?.title && replaceElements !== "thumbnails") embed.title = branding.title;
        if (branding?.thumbnail && replaceElements !== "titles" && embed.thumbnail) embed.thumbnail.proxy_url = branding.thumbnail;
    }
    if (!missing.size) return;
    return Promise.all([...missing].map(load)).then(found => found.includes(true));
});

export default definePhoenixPlugin({
    name: "Dearrow",
    description: "Makes YouTube embed titles and thumbnails less sensationalist, powered by Dearrow",
    authors: ["V"],
    vencord: "Dearrow",
    settings: {
        replaceElements: {
            type: "select", description: "Choose which elements of the embed will be replaced", default: "all",
            options: [
                { label: "Everything (Titles & Thumbnails)", value: "all" },
                { label: "Titles", value: "titles" },
                { label: "Thumbnails", value: "thumbnails" }
            ]
        }
    },
    dispatches: ["READY", "MESSAGE_CREATE", "MESSAGE_UPDATE", "MESSAGE_DELETE"],
    responses: /^GET \/channels\/\d+\/messages$/,
    onDispatch: late.onDispatch,
    onResponse: late.onResponse
});
