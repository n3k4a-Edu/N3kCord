/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { Item } from "../engine/cache.ts";
import { parseCommand } from "../engine/commands.ts";
import { type Context, definePhoenixPlugin, type Settings } from "../engine/types.ts";
import { answerPrivately, answerUnsent, get, hidesCommand, inTime, LOOKUP_MS, refusalOf, SENT_MESSAGES } from "./_shared.ts";
import { loadMessage, NOT_LOADED } from "./shared/messages.ts";

const BLOCKED = 2;
const DEFAULT = 0, REPLY = 19;
/** Also what commands of apps answered. */
const REPLYABLE = [DEFAULT, REPLY, 20, 23];
const EPHEMERAL = 1 << 6, IS_VOICE_MESSAGE = 1 << 13;
const USAGE = "`.reply [^number] <text>` replies to the last message in this channel. With `^2` it is the one before it, and so on up to `^50`.";

const settings = {
    shouldMention: {
        type: "boolean",
        description: "Ping reply by default. NoReplyMention can still turn the ping off",
        default: true
    },
    ignoreBlockedAndIgnored: {
        type: "boolean",
        description: "Ignore messages by blocked/ignored users",
        default: true
    }
} satisfies Settings;
type ReplyContext = Context<typeof settings>;

/** Splits "^2 text" into which message is meant and the text for it. The number is 0 when it is none that can be meant. */
function readTarget(text: string) {
    const [, number, rest] = /^\^(\d{1,2})(?:\s+([^]*))?$/.exec(text) ?? [];
    return number === undefined ? { number: /^\^\d/.test(text) ? 0 : 1, rest: text } : { number: Number(number), rest: rest ?? "" };
}

/** The message with this number, counted from the newest. Undefined when there is none, and null when Discord does not say. */
async function findMessage(context: ReplyContext, channelId: string, number: number, isWanted: (message: Item) => boolean): Promise<Item | null | undefined> {
    const messages = await get(context, `/channels/${channelId}/messages?limit=50`);
    return Array.isArray(messages) ? messages.filter(isWanted)[number - 1] : null;
}

function isReplyable({ type, flags, author }: Item, { settings, cache }: ReplyContext) {
    const relationship = cache.relationships.get(String(author?.id));
    return REPLYABLE.includes(type) && !(flags & EPHEMERAL) && !(settings.ignoreBlockedAndIgnored && (relationship?.type === BLOCKED || relationship?.user_ignored));
}

export default definePhoenixPlugin({
    name: "QuickReply",
    description: "Send .reply and your text to reply to the last message in a channel, or .edit and a text to change your own last one. .reply ^2 and .edit ^2 take the one before it. Vencord has ctrl + up/down for this",
    authors: ["n3k4a-Edu", "fawn", "Ven", "pylix"],
    vencord: "QuickReply",
    settings,
    needsCache: true,
    // Not one of the engine's commands, because the message goes on to Discord as a reply
    requests: SENT_MESSAGES,

    async onRequest(request, context) {
        const { body, route } = request, command = parseCommand(body?.content);
        if (command?.name !== "reply") return;
        const { number, rest } = readTarget(command.text), channelId = route.split("/")[2];
        // The engine only answers this for its own commands
        if (command.text === "--help" || !rest && !body.attachments?.length) return answerPrivately(request, USAGE);
        if (!number) return answerUnsent(request, context, USAGE, rest);
        if (hidesCommand(rest)) return answerUnsent(request, context, "A reply cannot begin with another command.", rest);

        if (body.message_reference == null) {
            const target = await inTime(context, LOOKUP_MS, findMessage(context, channelId, number, message => isReplyable(message, context)), null);
            if (!target) return answerUnsent(request, context, target === null ? "The messages of this channel could not be loaded." : "There is no such message.", rest);
            body.message_reference = { channel_id: channelId, message_id: String(target.id) };
            // Without a "parse" list Discord would stop every other mention in the message too
            if (!context.settings.shouldMention) body.allowed_mentions = { parse: ["users", "roles", "everyone"], replied_user: false };
        }
        body.content = rest;
    },

    commands: [{
        name: "edit",
        description: "Changes the text of your last message in this channel. ^2 is the one before it. As a reply it changes that message",
        options: "[^number] <text>",
        async run(_args, context, { channelId, text, replyTo, edit }) {
            const { number, rest } = readTarget(text);
            if (!rest) return false;
            const unchanged = (problem: string) => `${problem} Your message was not changed:\n${rest}`;
            if (!number) return unchanged("Only `^1` to `^50` can be meant.");
            const isEditable = ({ type, flags, author }: Item) =>
                String(author?.id) === context.selfId && [DEFAULT, REPLY].includes(type) && !(flags & (EPHEMERAL | IS_VOICE_MESSAGE));
            const message = replyTo === null ? await findMessage(context, channelId, number, isEditable) : await loadMessage(context, channelId, replyTo);
            if (message === null) return unchanged(NOT_LOADED);
            if (message && !isEditable(message)) return unchanged("Only your own messages with text can be changed.");
            if (!message) return unchanged("You have no such message among the last 50 in this channel.");
            const refusal = refusalOf(await edit(String(message.id), { content: rest }).catch(() => ({ status: 500, body: { message: "it could not be reached" } })));
            return refusal === null ? "Your message is changed." : unchanged(refusal);
        }
    }]
});
