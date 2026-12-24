/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { parseCommand } from "../engine/commands.ts";
import { type Context, definePhoenixPlugin, type Settings, type Values } from "../engine/types.ts";
import { answerPrivately, SENT_MESSAGES, splitText } from "./_shared.ts";
import { addNote, isOwn, loadMessage, NOT_LOADED, showLoaded } from "./shared/messages.ts";

const NAMES = { google: "Google Translate", deepl: "DeepL", "deepl-pro": "DeepL", kagi: "Kagi Translate" } as const;
/** The engine sends a message as it is after 10 seconds, so everything has to be done before. */
const TIMEOUT_MS = 8000;
const USAGE = "Reply to a message with `.translate` to translate it, or send `.translate <text>` to send the translation of your text.";

const settings = {
    service: {
        type: "select", description: "Translation provider. It gets the text of every message you translate", default: "google",
        options: [
            { label: "Google Translate", value: "google" },
            { label: "DeepL Free — API key required", value: "deepl" },
            { label: "DeepL Pro — API key required", value: "deepl-pro" },
            { label: "Kagi Translate — API key required", value: "kagi" }
        ]
    },
    receivedInput: { type: "string", description: "Language incoming messages are translated from, such as en, ar or zh-CN. auto detects it", default: "auto" },
    receivedOutput: { type: "string", description: "Language incoming messages are translated to", default: "en" },
    sentInput: { type: "string", description: "Language your messages are translated from", default: "auto" },
    sentOutput: { type: "string", description: "Language your messages are translated to", default: "en" },
    deeplApiKey: { type: "string", description: "Your DeepL API key (from deepl.com/your-account)", default: "", secret: true },
    kagiSession: { type: "string", description: "Your Kagi session token (from kagi.com/settings?p=user_details)", default: "", secret: true },
    autoTranslate: { type: "boolean", description: "Automatically translate your messages before sending", default: false }
} satisfies Settings;

type Options = Values<typeof settings>;
interface Translation { text: string; language: string; }
/** A text says what went wrong, without the message in it. */
type Result = Translation | string;

const isAuto = (language: string) => !language || language === "auto";

function nameOf(language: string) {
    try {
        return new Intl.DisplayNames(["en"], { type: "language" }).of(language) ?? language;
    } catch {
        return language;
    }
}

async function google(text: string, from: string, to: string): Promise<Result> {
    const response = await fetch("https://translate-pa.googleapis.com/v1/translate?" + new URLSearchParams({
        "params.client": "gtx",
        dataTypes: "TRANSLATION",
        key: "AIzaSyDLEeFI5OtFBwYBIoK_jj5m32rZK5CkCXA", // some google API key
        "query.sourceLanguage": isAuto(from) ? "auto" : from,
        "query.targetLanguage": to,
        "query.text": text
    }), { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) return `Google Translate refused this (${response.status}). Check the languages in the settings.`;
    const { translation, sourceLanguage } = await response.json() as any;
    return { text: translation, language: nameOf(sourceLanguage) };
}

/** DeepL has other names for some languages. */
const DEEPL_TARGETS: Record<string, string> = { en: "en-us", pt: "pt-br", no: "nb", "zh-cn": "zh-hans", "zh-tw": "zh-hant" };

async function deepl(text: string, from: string, to: string, { service, deeplApiKey }: Options): Promise<Result> {
    if (!deeplApiKey) return "Add your DeepL API key in the settings of Translate first.";
    const source = from.toLowerCase().split("-")[0];
    const response = await fetch(`https://${service === "deepl-pro" ? "api" : "api-free"}.deepl.com/v2/translate`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `DeepL-Auth-Key ${deeplApiKey}` },
        body: JSON.stringify({ text: [text], target_lang: DEEPL_TARGETS[to.toLowerCase()] ?? to, ...!isAuto(from) && { source_lang: source === "no" ? "nb" : source } }),
        signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (response.status === 403) return "Invalid DeepL API key or version.";
    if (response.status === 456) return "Your DeepL quota is used up. You can choose Google Translate in the settings.";
    if (!response.ok) return `DeepL refused this (${response.status}). Check the languages in the settings.`;
    const { translations: [translation] } = await response.json() as any;
    return { text: translation.text, language: nameOf(translation.detected_source_language) };
}

async function kagi(text: string, from: string, to: string, { kagiSession }: Options): Promise<Result> {
    if (!kagiSession) return "Add your Kagi session token in the settings of Translate first.";
    const response = await fetch("https://translate.kagi.com/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: `kagi_session=${kagiSession}` },
        body: JSON.stringify({ text, from: isAuto(from) ? "auto" : from, to, model: "standard" }),
        signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (response.status === 401) return "Invalid or expired Kagi session token.";
    if (!response.ok) return `Kagi Translate refused this (${response.status}). Check the languages in the settings.`;
    const { translation, detected_language } = await response.json() as any;
    return { text: translation, language: detected_language.label };
}

async function translate(kind: "received" | "sent", text: string, options: Options): Promise<Result> {
    const { service } = options, run = service === "google" ? google : service === "kagi" ? kagi : deepl;
    try {
        const result = await run(text, options[`${kind}Input`], options[`${kind}Output`], options);
        return typeof result === "string" || result.text ? result : `${NAMES[service as keyof typeof NAMES]} gave no translation.`;
    } catch {
        return `${NAMES[service as keyof typeof NAMES]} could not be reached.`;
    }
}

/** Shows the translation of someone's message below it. Returns what the user is told. */
async function translateShown(context: Context<typeof settings>, channelId: string, id: string) {
    const message = await loadMessage(context, channelId, id);
    if (!message) return NOT_LOADED;
    const text = message.content || message.message_snapshots?.[0]?.message.content
        || message.embeds?.find(({ type }: any) => type === "auto_moderation_message")?.description;
    if (!text) return "This message has no text.";
    const result = await translate("received", text, context.settings);
    if (typeof result === "string") return result;

    const { service, receivedOutput } = context.settings;
    const source = `Translated from ${result.language} to ${nameOf(receivedOutput)} by ${NAMES[service as keyof typeof NAMES]}`;
    // Editing starts from the text that is shown
    if (isOwn(message, context)) return `${result.text}\n-# ${source}`;
    // A code block cannot be small
    const lines = result.text.replaceAll("```", "").split("\n").filter(line => line.trim());
    addNote(message, [...lines, source].join("\n"));
    showLoaded(context, message);
    return "The translation is below the message.";
}

/** Settles in time, whatever Discord and the service do. */
const inTime = <T>(context: Context<any>, work: Promise<T>, late: T) =>
    Promise.race([work, new Promise<T>(resolve => context.after(TIMEOUT_MS, () => resolve(late)))]);

export default definePhoenixPlugin({
    name: "Translate",
    description: "Reply to a message with .translate to see its translation below it until the channel is loaded again, or send .translate and your text to send the translation. Google Translate, DeepL or Kagi gets the text, whichever you choose",
    authors: ["n3k4a-Edu", "V", "AshtonMemer", "koish1"],
    vencord: "Translate",
    settings,
    // Not one of the engine's commands, because the message goes on to Discord with another text
    requests: SENT_MESSAGES,

    onRequest(request, context) {
        const { route, body } = request, content = body?.content;
        if (typeof content !== "string" || !content.trim()) return;
        const command = parseCommand(content), isCommand = command?.name === "translate";
        if (!isCommand && !context.settings.autoTranslate) return;

        // The engine only answers this for its own commands
        if (isCommand && command.text === "--help") return answerPrivately(request, USAGE);
        if (isCommand && !command.text) {
            const replyTo = body.message_reference?.message_id;
            if (replyTo == null) return answerPrivately(request, USAGE);
            return inTime(context, translateShown(context, route.split("/")[2], String(replyTo)), "The translation took too long. Try again in a few seconds.")
                .then(answer => answerPrivately(request, answer));
        }

        const text = isCommand ? command.text : content;
        return inTime<Result>(context, translate("sent", text, context.settings), "The translation took too long.").then(result => {
            if (typeof result !== "string") return void (body.content = result.text);
            const [first, ...others] = splitText(`${result} Your message was not sent:\n${text}`);
            for (const other of others) {
                const { nonce, ...message } = answerPrivately(request, other).body;
                context.dispatch("MESSAGE_CREATE", message);
            }
            return answerPrivately(request, first);
        });
    }
});
