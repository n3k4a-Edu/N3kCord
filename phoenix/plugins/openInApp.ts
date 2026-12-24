/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { execFile } from "node:child_process";
import { join } from "node:path";

import { definePhoenixPlugin, type Settings } from "../engine/types.ts";
import { loadMessage, NOT_LOADED, withForwards } from "./shared/messages.ts";

interface Rule { match: RegExp; toApp(...parts: string[]): string; app: string; description: string; shortLink?: RegExp; }

const RULES: Record<string, Rule> = {
    spotify: {
        match: /^https:\/\/open\.spotify\.com\/(?:intl-[a-z]{2}\/)?(track|album|artist|playlist|user|episode|prerelease)\/([\w.%-]+)(?:[/?#]|$)/,
        toApp: (type, id) => `spotify://${type}/${id}`,
        app: "Spotify",
        description: "Open Spotify links in the Spotify app",
        shortLink: /^https:\/\/spotify\.link\/[\w-]+/
    },
    steam: {
        match: /^(https:\/\/(?:steamcommunity\.com|(?:help|store)\.steampowered\.com)\/.+)$/,
        toApp: address => `steam://openurl/${address}`,
        app: "Steam",
        description: "Open Steam links in the Steam app",
        shortLink: /^https:\/\/s\.team\/[\w/-]+/
    },
    epic: {
        match: /^https:\/\/store\.epicgames\.com\/([\w./%-]+)/,
        toApp: page => `com.epicgames.launcher://store/${page}`,
        app: "the Epic Games Launcher",
        description: "Open Epic Games links in the Epic Games Launcher"
    },
    tidal: {
        match: /^https:\/\/(?:listen\.)?tidal\.com\/(?:browse\/)?(track|album|artist|playlist|user|video|mix)\/([a-f\d-]+)/,
        toApp: (type, id) => `tidal://${type}/${id}`,
        app: "Tidal",
        description: "Open Tidal links in the Tidal app"
    },
    itunes: {
        match: /^https:\/\/(?:geo\.)?music\.apple\.com\/(?:[a-z]{2}\/)?((?:album|artist|playlist|song|curator)\/[^/?#]+(?:\/[^/?#]+)?)/,
        toApp: page => `itunes://music.apple.com/us/${page}`,
        app: "iTunes",
        description: "Open Apple Music links in the iTunes app"
    }
};

const settings: Settings = Object.fromEntries(Object.entries(RULES).map(([key, { description }]) => [key, { type: "boolean", description, default: true }]));

/** Starts the app of an address. Tests replace it. */
export const apps = {
    open(address: string) {
        // It needs the quotes for an address with "=", and Node only adds them for spaces. It ends with an error code even when it worked
        execFile(join(process.env.SystemRoot ?? "C:\\Windows", "explorer.exe"), [`"${address}"`], { windowsVerbatimArguments: true }, () => { });
    }
};

async function follow(address: string) {
    const { headers } = await fetch(address, { method: "HEAD", redirect: "manual", signal: AbortSignal.timeout(10_000) });
    const target = headers.get("location");
    return target && URL.canParse(target, address) ? new URL(target, address).href : address;
}

/** Turns a link into the address for its app, or returns null. */
async function find(link: string, rules: Rule[]) {
    // Also takes out ".." and quotes
    let { href } = new URL(link);
    if (rules.some(({ shortLink }) => shortLink?.test(href))) href = await follow(href);
    for (const { match, toApp, app } of rules) {
        const [, ...parts] = match.exec(href) ?? [];
        // explorer.exe takes a comma for the end of an address
        if (parts.length) return { app, address: toApp(...parts).replace(/[^\w:/?&=#%.~+@!-]/g, letter => `%${letter.charCodeAt(0).toString(16).padStart(2, "0")}`) };
    }
    return null;
}

export default definePhoenixPlugin({
    name: "OpenInApp",
    description: "Send .open with a link, or reply to a message that has one, to open it in its app instead of your browser. Works for Spotify, Steam, Epic Games, Tidal and Apple Music. Links that you click still open in the browser",
    authors: ["n3k4a-Edu", "V", "Chloe"],
    vencord: "OpenInApp",
    settings,
    commands: [{
        name: "open",
        description: "Opens a link in its app",
        options: "[link]",
        async run(_args, context, { channelId, text, replyTo }) {
            let source = text;
            if (!text) {
                if (!replyTo) return false;
                const message = await loadMessage(context, channelId, replyTo);
                if (!message) return NOT_LOADED;
                source = [...withForwards(message).map(({ content }) => content), ...message.embeds?.map((embed: any) => embed.url) ?? []].join("\n");
            }
            const rules = Object.entries(RULES).filter(([key]) => context.settings[key]).map(([, rule]) => rule);
            const links = source.match(/https:\/\/[^\s<>"')\]]+/g)?.filter(address => URL.canParse(address)) ?? [];
            for (const link of links.slice(0, 5)) {
                const found = await find(link, rules);
                if (!found) continue;
                apps.open(found.address);
                return `Opened in ${found.app}.`;
            }
            return "There is no link to one of the apps in it.";
        }
    }]
});
