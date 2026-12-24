/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { OverlayItem } from "../../engine/types.ts";
import { remember } from "./state.ts";

const MAX_IMAGE = 200_000;

/** The corners of the overlay, for a setting. */
export const CORNERS = [
    { label: "Top left", value: "top-left" },
    { label: "Top right", value: "top-right" },
    { label: "Bottom left", value: "bottom-left" },
    { label: "Bottom right", value: "bottom-right" }
] satisfies { label: string; value: OverlayItem["place"]; }[];

/** Like Vencord's own, for example 1d 02:03:04 or 1d 2h 3m 4s. */
export function formatDuration(ms: number, isHuman = false) {
    const seconds = Math.floor(ms / 1000), days = Math.floor(seconds / 86_400);
    const parts = [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60];
    // Hours only when there are some, and minutes always on a stopwatch
    const from = days || parts[0] ? 0 : parts[1] || !isHuman ? 1 : 2;
    const texts = parts.map((part, i) => isHuman ? `${part}${"hms"[i]}` : String(part).padStart(2, "0")).slice(from);
    return `${days ? `${days}d ` : ""}${texts.join(isHuman ? " " : ":")}`;
}

/** Pictures that were loaded, or null for those that could not be. */
const images = new Map<string, string | null>();

/** Loads a small picture into a data URL, as the overlay loads nothing by itself. Null if that does not work. */
export async function loadImage(url: string) {
    const known = images.get(url);
    if (known !== undefined) return known;
    let image: string | null = null;
    try {
        const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(3000) });
        const type = /^image\/(?:png|jpeg|webp|gif)/.exec(response.headers.get("content-type") ?? "")?.[0];
        if (response.ok && type && !(Number(response.headers.get("content-length")) > MAX_IMAGE)) image = `data:${type};base64,${Buffer.from(await response.arrayBuffer()).toString("base64")}`;
    } catch {
        // Shown without it
    }
    remember(images, url, image, 200);
    return image;
}

/** Where a person's picture is, in the server if they have another one there. */
export function avatarUrl(user: any, size: number, guildId?: string | null, member?: any) {
    const base = "https://cdn.discordapp.com";
    if (guildId && member?.avatar) return `${base}/guilds/${guildId}/users/${user.id}/avatars/${member.avatar}.png?size=${size}`;
    if (user.avatar) return `${base}/avatars/${user.id}/${user.avatar}.png?size=${size}`;
    return `${base}/embed/avatars/${(BigInt(user.id) >> 22n) % 6n}.png`;
}

/**
 * A picture for the overlay's "window" place, with one line of XHTML at the bottom centre above the message box.
 * Pictures can hold more than an item's text, such as colours, and nothing in them can run or load.
 */
export function lineAtBottom(content: string, css = "") {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" class="page"><style>
        .page { box-sizing: border-box; height: 100%; padding: 0 12px 84px; display: flex; align-items: flex-end; justify-content: center; }
        .line { box-sizing: border-box; max-width: min(640px, 100%); padding: 3px 10px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #dbdee1; background: #2b2d31; border: 1px solid #3f4147; border-radius: 8px; font: 500 13px/20px "gg sans", "Noto Sans", "Segoe UI", "Segoe UI Emoji", Arial, sans-serif; }
        .line img { width: 16px; height: 16px; margin-right: 4px; border-radius: 50%; vertical-align: -3px; }
        ${css}
    </style><div class="line" dir="auto">${content}</div></div></foreignObject></svg>`;
    return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}
