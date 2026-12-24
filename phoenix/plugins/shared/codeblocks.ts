/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

function trimIndent(code: string) {
    // Users cannot send tabs, they get converted to spaces. However, a bot may send tabs, so convert them to 4 spaces first
    const spaced = code.replace(/\t/g, "    ");
    const indents = spaced.match(/^ *(?=\S)/gm)?.map(indent => indent.length) ?? [];
    const smallest = indents.reduce((a, b) => Math.min(a, b), Infinity);
    return indents.length && smallest ? spaced.replace(new RegExp(`^ {${smallest}}`, "gm"), "") : code;
}

/** Removes the indentation that all lines of a code block share. */
export function unindent(text: string) {
    return text.replace(/```[^]*?```/g, block => {
        const lines = block.split("\n");
        if (lines.length < 2) return block; // Do not affect inline codeblocks
        const end = lines.at(-1) === "```" ? lines.splice(-1) : [];
        return [lines[0], ...lines.length > 1 ? [trimIndent(lines.slice(1).join("\n"))] : [], ...end].join("\n");
    });
}
