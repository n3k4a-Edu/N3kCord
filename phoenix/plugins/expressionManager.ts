/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { Item } from "../engine/cache.ts";
import { type Context, definePhoenixPlugin } from "../engine/types.ts";
import { guildIdOf, perAccount, refusalOf } from "./_shared.ts";
import { drawnParts, loadMessage, NOT_LOADED } from "./shared/messages.ts";
import { loadFile, system } from "./shared/system.ts";

interface Emoji { id: string; name: string; animated: boolean; }

const CDN = "https://cdn.discordapp.com", MEDIA = "https://media.discordapp.net";
const EMOJI = /<(a?):(\w+):(\d+)>/;
const NAME = /^\w{2,32}$/;
const MAX_EMOJI = 256 * 1024;
/** How long a question to delete something can be confirmed. */
const CONFIRM_MS = 60_000;
/** By the format of a sticker. The missing one is Lottie, which is not a picture. */
const STICKER_TYPES: Record<number, string> = { 1: "png", 2: "png", 4: "gif" };

const NO_SERVER = "Send this in the server that the emoji is from.";
const BAD_NAME = "The name of an emoji has 2 to 32 letters, digits or underscores.";

const questions = perAccount(() => ({ emoji: null as Emoji | null, guildId: "", until: 0 }));

function readEmoji(text: string): Emoji | null {
    const [, animated, name, id] = EMOJI.exec(text) ?? [];
    return id ? { id, name, animated: animated === "a" } : null;
}

/** The first emoji of a server in a message, or else in its reactions. */
function emojiIn(message: any): Emoji | null {
    for (const { content } of drawnParts(message)) {
        const emoji = readEmoji(content ?? "");
        if (emoji) return emoji;
    }
    const emoji = message.reactions?.find((reaction: any) => reaction.emoji?.id)?.emoji;
    return emoji ? { id: String(emoji.id), name: emoji.name, animated: !!emoji.animated } : null;
}

/** The server that the words begin with, and the words after it. A name does not need quotes. */
function findGuild({ cache }: Context<any>, words: string[]): [Item, string[]] | null {
    const guilds = [...cache.guilds.values()];
    for (let size = words.length; size > 0; size--) {
        const text = words.slice(0, size).join(" ").toLowerCase();
        const found = guilds.filter(({ id, name }) => id === text || name?.toLowerCase() === text);
        if (found.length === 1) return [found[0], words.slice(size)];
    }
    return null;
}

export default definePhoenixPlugin({
    name: "ExpressionManager",
    description: "Reply to a message with .clone <server> [new name] to copy its emoji to a server of yours, or with .stickerlink to copy the link to its sticker. .emojirename and .emojidelete change the emojis of the server you are in. Discord checks your permissions. Commands instead of menus. Stickers cannot be cloned or changed here, and nothing can be taken out of the frequently used ones",
    authors: ["n3k4a-Edu", "Ven", "Nuckyz", "Amelia", "sadan"],
    vencord: "ExpressionManager",
    needsCache: true,

    commands: [
        {
            name: "clone",
            description: "Copies the first emoji of the message to a server of yours",
            options: "<server> [new name]",
            needsReply: true,
            async run(words, context, { channelId, replyTo }) {
                if (!words.length) return false;
                const [guild, [newName, ...rest]] = findGuild(context, words) ?? [null, []];
                if (!guild) return "You are in no server with this name, or in more than one. Write the whole name, or the id of the server.";
                if (rest.length || newName !== undefined && !NAME.test(newName)) return BAD_NAME;
                const message = await loadMessage(context, channelId, replyTo!);
                if (!message) return NOT_LOADED;
                const emoji = emojiIn(message);
                if (!emoji) return "There is no emoji of a server in this message.";

                const type = emoji.animated ? "gif" : "png", name = newName ?? emoji.name;
                const picture = await loadFile(`${CDN}/emojis/${emoji.id}.${type}?size=128`, MAX_EMOJI).catch(() => null);
                if (!picture) return "The emoji could not be loaded, or it has more than 256 KB.";
                const reply = await context.rest("POST", `/guilds/${guild.id}/emojis`, { name, image: `data:image/${type};base64,${picture.toString("base64")}` });
                return refusalOf(reply) ?? `Cloned \`:${name}:\` to **${guild.name}**.`;
            }
        },
        {
            name: "emojirename",
            description: "Gives an emoji of this server another name",
            options: "<emoji> <new name>",
            async run([word = "", name = "", ...rest], context, { channelId }) {
                const emoji = readEmoji(word);
                if (!emoji || rest.length) return false;
                if (!NAME.test(name)) return BAD_NAME;
                const guildId = await guildIdOf(context, channelId);
                if (!guildId) return NO_SERVER;
                return refusalOf(await context.rest("PATCH", `/guilds/${guildId}/emojis/${emoji.id}`, { name })) ?? `\`:${emoji.name}:\` is now called \`:${name}:\`.`;
            }
        },
        {
            name: "emojidelete",
            description: "Deletes an emoji of this server, after you confirmed it",
            options: "<emoji>, and then confirm",
            async run([word = "", ...rest], context, { channelId }) {
                const question = questions(context);
                if (word === "confirm" && !rest.length) {
                    const { emoji, guildId, until } = question;
                    question.emoji = null;
                    if (!emoji || Date.now() > until) return "There is nothing to confirm. Send `.emojidelete <emoji>` first.";
                    return refusalOf(await context.rest("DELETE", `/guilds/${guildId}/emojis/${emoji.id}`)) ?? `Deleted \`:${emoji.name}:\`.`;
                }
                const emoji = readEmoji(word);
                if (!emoji || rest.length) return false;
                const guildId = await guildIdOf(context, channelId);
                if (!guildId) return NO_SERVER;
                Object.assign(question, { emoji, guildId, until: Date.now() + CONFIRM_MS });
                return `This deletes \`:${emoji.name}:\` for everyone in this server, and it cannot be undone. Send \`.emojidelete confirm\` within a minute to do it.`;
            }
        },
        {
            name: "stickerlink",
            description: "Copies the link to the sticker of the message",
            needsReply: true,
            async run(_args, context, { channelId, replyTo }) {
                const message = await loadMessage(context, channelId, replyTo!);
                if (!message) return NOT_LOADED;
                const sticker = drawnParts(message).flatMap(part => part.sticker_items ?? [])[0];
                if (!sticker) return "There is no sticker in this message.";
                const type = STICKER_TYPES[sticker.format_type];
                if (!type) return "This sticker is an animation without a picture, so there is no link to it.";
                const url = `${MEDIA}/stickers/${sticker.id}.${type}?size=512&lossless=true&animated=true`;
                await system.copy(url);
                return `Link copied: ${url}`;
            }
        }
    ]
});
