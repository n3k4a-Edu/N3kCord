/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin } from "../engine/types.ts";
import { changeText, NEW_MESSAGE } from "./shared/messages.ts";

// Channel used for sharing rules, applying rules here would be messy
const RULES_CHANNEL = "1102784112584040479";

type Rule = (text: string) => string;

let source: string | undefined;
let rules: Rule[] = [];

function parseRule(line: string): Rule | undefined {
    const [, find, replacement] = /^(.+?) ?=> ?(.*)$/s.exec(line) ?? [];
    if (!find) return;
    const replace = replacement.replaceAll("\\n", "\n");
    const regex = /^\/(.+)\/([gimsuyv]*)$/.exec(find);
    if (regex) {
        const pattern = new RegExp(regex[1], regex[2] || "g");
        return text => text.replace(pattern, replace);
    }
    // The spaces around the text let a rule such as " brb " match at both ends of a message.
    return text => ` ${text} `.replaceAll(find, () => replace).replace(/^\s|\s$/g, "");
}

function readRules({ settings, log }: Pick<Context<any>, "settings" | "log">) {
    const text = String(settings.rules);
    if (text === source) return rules;
    source = text;
    rules = text.split(/\r?\n|;;/).flatMap((line, index) => {
        try {
            return parseRule(line) ?? [];
        } catch {
            log(`Rule ${index + 1} is not a valid regular expression.`);
            return [];
        }
    });
    return rules;
}

export default definePhoenixPlugin({
    name: "TextReplace",
    description: "Replace text in your messages",
    authors: ["AutumnVN", "TheKodeToad"],
    vencord: "TextReplace",
    settings: {
        rules: {
            type: "string",
            description: "One rule per line, or separated by ;; for example: brb => be right back. Write /pattern/flags => text for a regular expression, and \\n for a new line",
            default: ""
        }
    },
    requests: NEW_MESSAGE,

    onRequest(request, context) {
        if (request.route.split("/")[2] === RULES_CHANNEL) return;
        const active = readRules(context);
        // Discord refuses empty messages, so rules that remove everything are not applied.
        if (active.length) changeText(request, text => active.reduce((changed, rule) => rule(changed), text).trim() || text);
    }
});
