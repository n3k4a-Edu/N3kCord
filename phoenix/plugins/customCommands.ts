/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { parseCommand, SENT_MESSAGES } from "../engine/commands.ts";
import { type Context, definePhoenixPlugin } from "../engine/types.ts";
import { answerPrivately } from "./_shared.ts";

const ARGUMENT = /{{([^]+?)}}/g;
const PRIVATE = /(?:^|\s)--private$/;

interface Custom { name: string; message: string; args: { name: string; fallback: string | null; }[]; }

function readArgument(text: string) {
    const [name, fallback] = text.split("=").map(part => part.trim());
    return { name: name.toLowerCase(), fallback: fallback ?? null };
}

function readCommands(text: string): Custom[] {
    return text.split(/\r?\n|;;/).flatMap(line => {
        const [, name, response] = /^\s*[./]?([^\s=]+)\s*=\s*(.+?)\s*$/.exec(line) ?? [];
        if (!name) return [];
        const message = response.replaceAll("\\n", "\n"), args: Custom["args"] = [];
        for (const [, inner] of message.matchAll(ARGUMENT)) {
            const argument = readArgument(inner);
            if (argument.name && !args.some(({ name }) => name === argument.name)) args.push(argument);
        }
        return [{ name: name.toLowerCase(), message, args }];
    });
}

/** Why a command cannot be used, or null. */
function problemOf({ name }: Custom, { engine }: Context<any>) {
    if (parseCommand(`.${name}`)?.name !== name) return "a name can only have the letters a to z and digits, and starts with a letter";
    const owner = engine.plugins().find(({ running, commands }) => running && commands.some(command => command.name === name));
    return owner ? `${owner.name} already has a command with this name` : null;
}

const usageOf = ({ name, args }: Custom) =>
    ["`." + name, ...args.map(({ name, fallback }) => fallback === null ? `<${name}>` : `[${name}]`)].join(" ") + "`";

/** The value of each argument: those written as name=value, and then the others in their order. The last one takes all text that is left, as it was written. */
function readValues(text: string, args: Custom["args"]) {
    const values = new Map<string, string>(), words: { value: string; start: number; }[] = [];
    let unnamed = "", end = 0;
    for (const { 0: word, 1: name, 2: quoted, 3: plain, index } of text.matchAll(/(?:([^\s="]+)=)?(?:"([^"]*)"|(\S+))/g)) {
        const isNamed = name !== undefined && args.some(argument => argument.name === name.toLowerCase());
        if (isNamed) {
            values.set(name.toLowerCase(), quoted ?? plain);
            unnamed += text.slice(end, index).trimEnd();
            end = index + word.length;
        } else words.push({ value: name === undefined ? quoted ?? plain : word, start: unnamed.length + index - end });
    }
    unnamed += text.slice(end);
    const open = args.filter(({ name }) => !values.has(name));
    if (words.length && !open.length) return null;
    open.forEach(({ name }, i) => {
        const isRest = i === open.length - 1 && words.length > open.length;
        const value = isRest ? unnamed.slice(words[i].start).trim() : words[i]?.value;
        if (value) values.set(name, value);
    });
    return values;
}

export default definePhoenixPlugin({
    name: "CustomCommands",
    description: "Make commands of your own in the settings, for example: hello = Hello {{user}}! I am feeling {{mood=great}}. Then .hello Ann, or .hello user=Ann mood=\"very good\", sends the finished text. With --private at the end only you see it. .commands lists them. Typed as messages, so there is no list while you type",
    authors: ["n3k4a-Edu", "Ven", "Luny"],
    vencord: "CustomCommands",
    settings: {
        commands: {
            type: "string",
            description: "One command per line, or separated by ;; as name = text. Write {{argument}} or {{argument=default}} for what you add when you use it, and \\n for a new line",
            default: ""
        }
    },
    requests: SENT_MESSAGES,

    onRequest(request, context) {
        const { body } = request, sent = parseCommand(body?.content);
        const command = sent && readCommands(context.settings.commands).find(({ name }) => name === sent.name);
        if (!command) return;
        // The engine only answers this for its own commands
        if (sent!.text === "--help") return answerPrivately(request, `Use it as ${usageOf(command)}`);
        const isPrivate = PRIVATE.test(sent.text), values = readValues(sent.text.replace(PRIVATE, ""), command.args);
        // Never sends a text that is not finished
        const isFinished = values && command.args.every(({ name, fallback }) => fallback !== null || values.has(name));
        if (!isFinished) return answerPrivately(request, `Nothing was sent. Use it as ${usageOf(command)}`);

        const text = command.message.replace(ARGUMENT, (all, inner) => {
            const { name, fallback } = readArgument(inner);
            return values.get(name) ?? fallback ?? all;
        });
        if (isPrivate) return answerPrivately(request, text);
        body.content = text;
    },

    commands: [{
        name: "commands",
        description: "Lists the commands you made",
        run(_args, context) {
            const commands = readCommands(context.settings.commands);
            if (!commands.length) return "There are no commands yet. Add them in the settings of CustomCommands on N3kCord's Phoenix page.";
            return commands.map((command, i) => {
                const problem = commands.findIndex(({ name }) => name === command.name) < i ? "the name is there twice, and the first one is used" : problemOf(command, context);
                if (problem) return `\`${command.name}\` does not work: ${problem}`;
                const text = command.message.replaceAll("\n", " ");
                return `${usageOf(command)}: ${text.slice(0, 72)}${text.length > 72 ? "..." : ""}`;
            }).join("\n");
        }
    }]
});
