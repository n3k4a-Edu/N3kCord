/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { parseCommand } from "../engine/commands.ts";
import { definePhoenixPlugin } from "../engine/types.ts";
import { answerPrivately, answerUnsent, hidesCommand, inTime, LOOKUP_MS, SENT_MESSAGES } from "./_shared.ts";
import { loadMessage, NOT_LOADED } from "./shared/messages.ts";

const USAGE = "Reply to a message with `.mention <text>` to send your text with a mention of its author instead of a reply.";

export default definePhoenixPlugin({
    name: "QuickMention",
    description: "Reply to a message with .mention and your text to mention its author without replying. The text is sent at once, as there is no button that puts the mention into the message box",
    authors: ["n3k4a-Edu", "kemo"],
    vencord: "QuickMention",
    // Not one of the engine's commands, because the message goes on to Discord with the mention in it
    requests: SENT_MESSAGES,

    async onRequest(request, context) {
        const { body, route } = request, command = parseCommand(body?.content), replyTo = body?.message_reference?.message_id;
        if (command?.name !== "mention") return;
        // The engine only answers this for its own commands
        if (command.text === "--help" || !command.text && !(body.attachments?.length && replyTo != null)) return answerPrivately(request, USAGE);
        if (replyTo == null) return answerUnsent(request, context, USAGE, command.text);
        if (hidesCommand(command.text)) return answerUnsent(request, context, "The text cannot begin with another command.", command.text);

        const message = await inTime(context, LOOKUP_MS, loadMessage(context, route.split("/")[2], String(replyTo)), null);
        // What an app answers to a command has its own id there, and the app can be mentioned
        const isWebhook = message?.webhook_id && String(message.webhook_id) !== String(message.application_id);
        const problem = !message ? NOT_LOADED : isWebhook ? "Webhooks cannot be mentioned." : null;
        if (problem) return answerUnsent(request, context, problem, command.text);
        body.content = `<@${message.author.id}> ${command.text}`.trim();
        delete body.message_reference;
        // It says whether the reply pings
        delete body.allowed_mentions;
    }
});
