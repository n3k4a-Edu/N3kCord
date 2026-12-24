/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { addBioLine, PROFILE } from "./shared/profiles.ts";

interface Connection { type: string; id: unknown; name: string; verified?: boolean; }
type Link = (name: string, id: string) => string | undefined;

const at = (name: string) => name.replace(/^@/, "");
/** What Discord calls a service, and where its public profiles are. */
const SERVICES: Record<string, [label: string, link?: Link]> = {
    "amazon-music": ["Amazon Music"],
    battlenet: ["Battle.net"],
    bluesky: ["Bluesky", name => `https://bsky.app/profile/${at(name)}`],
    bungie: ["Bungie.net"],
    crunchyroll: ["Crunchyroll"],
    domain: ["Domain", name => /^[\w.-]+$/.test(name) ? `https://${name}` : undefined],
    ebay: ["eBay", name => `https://www.ebay.com/usr/${name}`],
    epicgames: ["Epic Games"],
    facebook: ["Facebook"],
    github: ["GitHub", name => `https://github.com/${name}`],
    instagram: ["Instagram", name => `https://www.instagram.com/${name}`],
    leagueoflegends: ["League of Legends"],
    mastodon: ["Mastodon", name => {
        const [, user, host] = /^@?([\w.-]+)@([\w.-]+)$/.exec(name) ?? [];
        return user && `https://${host}/@${user}`;
    }],
    paypal: ["PayPal"],
    playstation: ["PlayStation Network"],
    reddit: ["Reddit", name => `https://www.reddit.com/user/${name}`],
    riotgames: ["Riot Games"],
    roblox: ["Roblox", (_, id) => `https://www.roblox.com/users/${id}/profile`],
    skype: ["Skype"],
    spotify: ["Spotify", (_, id) => `https://open.spotify.com/user/${id}`],
    steam: ["Steam", (_, id) => `https://steamcommunity.com/profiles/${id}`],
    tiktok: ["TikTok", name => `https://www.tiktok.com/@${at(name)}`],
    twitch: ["Twitch", name => `https://www.twitch.tv/${name}`],
    twitter: ["X", name => `https://x.com/${name}`],
    xbox: ["Xbox"],
    youtube: ["YouTube", (_, id) => `https://www.youtube.com/channel/${id}`]
};

function describe({ type, id, name, verified }: Connection) {
    const [label, link] = SERVICES[type] ?? [type], text = String(name);
    // A name is chosen by its owner, so it must not look like anything else
    const shown = text.replace(/[[\]]/g, "").replace(/[\\*_~`|<>]/g, "\\$&"), url = link?.(text, String(id));
    const address = url && URL.canParse(url) && new URL(url).href.replace(/[()[\]]/g, char => `%${char.charCodeAt(0).toString(16)}`);
    return `${label}: ${address ? `[${shown}](${address})` : shown}${verified ? " ✓" : ""}`;
}

export default definePhoenixPlugin({
    name: "ShowConnections",
    description: "Show connected accounts in user popouts. They are links in About Me instead of icons, and services without public profiles only have the name. The DM sidebar has them if it shows About Me",
    authors: ["n3k4a-Edu", "TheKodeToad"],
    vencord: "ShowConnections",
    responses: PROFILE,

    onResponse(response, context) {
        const connections: Connection[] = response.body?.connected_accounts ?? [];
        if (connections.length) addBioLine(response, context, connections.map(describe).join(" · "));
    }
});
