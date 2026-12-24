/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { guildIdOf, idIn } from "./_shared.ts";

const API = "https://manti.vendicated.dev/api/reviewdb";
const PER_PAGE = 5;
const WITHOUT_WARNING = 0b10;
/** What a field of an embed can hold. */
const MAX_FIELD = 1024;
const SYSTEM = 3;
const BLOCKED = 2;

interface Review { comment: string; score?: number; sender: { discordID: string; username: string; }; timestamp: number; type?: number; }
interface Reviews { reviews: Review[]; reviewCount: number; hasNextPage: boolean; hasOptedOut?: boolean; }

/** Strangers write the reviews, so nothing in them becomes a link, a mention or formatting. */
const escape = (text: string) => text.replace(/[!-/:-@[-`{-~]/g, "\\$&");

function cut(text: string, max: number) {
    if (text.length <= max) return text;
    // Not in the middle of an escaped character
    return `${text.slice(0, max - 3).replace(/\\$/, "")}...`;
}

export default definePhoenixPlugin({
    name: "ReviewDB",
    description: "Send .reviews @user or .reviews server to read what others wrote about a user or this server on ReviewDB, which gets the id you ask about. This only reads: writing, voting and blocking need ReviewDB's own sign-in. A command instead of a section in profiles",
    authors: ["n3k4a-Edu", "mantikafasi", "Ven"],
    vencord: "ReviewDB",
    needsCache: true,
    settings: {
        showWarning: {
            type: "boolean",
            description: "Display warning to be respectful at the top of the reviews list",
            default: true
        },
        hideTimestamps: {
            type: "boolean",
            description: "Hide timestamps on reviews",
            default: false
        },
        hideBlockedUsers: {
            type: "boolean",
            description: "Hide reviews from blocked users",
            default: true
        }
    },

    commands: [{
        name: "reviews",
        description: "Shows the reviews of a user or of this server",
        options: "<@user | server> [page]",
        async run([who, word = "1", ...rest], context, { channelId }) {
            const { cache, settings } = context;
            const isServer = who === "server", page = Number(word);
            if (rest.length || !Number.isInteger(page) || page < 1) return false;
            const id = isServer ? await guildIdOf(context, channelId) : idIn(who);
            if (!id) return isServer ? "This is not a server." : false;

            const query = new URLSearchParams({ limit: String(PER_PAGE), offset: String((page - 1) * PER_PAGE) });
            if (!settings.showWarning) query.set("flags", String(WITHOUT_WARNING));
            const response = await fetch(`${API}/users/${id}/reviews?${query}`, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
            if (response?.status === 429) return "You are sending requests too fast. Wait a few seconds and try again.";
            if (!response?.ok) return "ReviewDB could not be reached. Try again later.";
            const { reviews = [], reviewCount = 0, hasNextPage, hasOptedOut }: Partial<Reviews> = await response.json();
            if (hasOptedOut) return "This user opted out of reviews.";

            const shown = reviews
                .filter(({ sender }) => !settings.hideBlockedUsers || cache.relationships.get(String(sender.discordID))?.type !== BLOCKED)
                .sort((a, b) => Number(b.type === SYSTEM) - Number(a.type === SYSTEM));
            const fields = shown.map(({ sender, timestamp, comment, score, type }) => {
                const about = type === SYSTEM ? [] : [!settings.hideTimestamps && `<t:${timestamp}:D>`, score !== undefined && `Score: ${score}`].filter(Boolean);
                const first = about.length ? `-# ${about.join(" \xb7 ")}\n` : "";
                return { name: cut(escape(sender.username), 256), value: first + cut(escape(comment), MAX_FIELD - first.length), inline: false };
            });
            const what = isServer ? "server" : "user", subject = isServer ? cache.guilds.get(id)?.name ?? "This server" : `<@${id}>`;
            return {
                embeds: [{
                    type: "rich",
                    title: `Reviews (${reviewCount})`,
                    description: `${subject}${fields.length ? "" : `\n${reviews.length ? "Everyone who wrote one here is blocked." : page > 1 ? "There are no more reviews." : `Looks like nobody reviewed this ${what} yet.`}`}`,
                    fields,
                    ...hasNextPage && { footer: { text: `Send .reviews ${isServer ? "server" : `<@${id}>`} ${page + 1} for more` } }
                }]
            };
        }
    }]
});
