/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

import type { Highlighter, IShikiTheme, IThemedToken } from "@vap/shiki";
// The package's main file is a worker for browsers
// @ts-expect-error It has types only for the main file
import * as shiki from "@vap/shiki/dist/index.mjs";

const { getHighlighter, loadTheme, setOnigasmWASM } = shiki as typeof import("@vap/shiki");

// The same files as Vencord's ShikiCodeblocks
const REPO = "https://cdn.jsdelivr.net/gh/shikijs/textmate-grammars-themes@bc5436518111d87ea58eb56d97b3f9bec30e6b83/packages";
const LANGUAGES = "https://cdn.jsdelivr.net/gh/Vencord/ShikiPluginAssets@75d69df9fdf596a31eef8b7f6f891231a6feab44/grammars.json";
export const themeUrl = (name: string) => `${REPO}/tm-themes/themes/${name}.json`;

interface Language { name: string; displayName: string; scopeName: string; aliases?: string[]; }
export interface Highlighted { language: string; lines: IThemedToken[][]; background: string; foreground: string; }

const TIMEOUT_MS = 10_000;

/** Loads each address once, and again only if that failed. */
function once<T>(load: (url: string) => Promise<T>) {
    const loading = new Map<string, Promise<T>>();
    return (url: string) => {
        let result = loading.get(url);
        if (!result) {
            const { promise: late, reject } = Promise.withResolvers<never>(), timer = setTimeout(() => reject(new Error("It took too long")), TIMEOUT_MS);
            loading.set(url, result = Promise.race([load(url), late]).finally(() => clearTimeout(timer)));
            result.catch(() => loading.delete(url));
        }
        return result;
    };
}
const file = once(async (url): Promise<any> => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${response.status}`);
    return response.json();
});
// VS Code's themes can have comments, and build on another one
const themeAt = once(async (url): Promise<IShikiTheme> => ({ ...await loadTheme(url), name: url }));

/** There is only one, as what each takes outside of JavaScript's memory is never given back. */
let highlighter: Promise<Highlighter> | null = null;
function create(theme: IShikiTheme) {
    // The app brings the package for building Vencord
    const resources = process.env.VENCORD_FORK_RES, dir = resources ? join(resources, "source") : process.cwd();
    setOnigasmWASM(new Uint8Array(readFileSync(createRequire(join(dir, "package.json")).resolve("@vap/shiki/dist/onig.wasm"))).buffer);
    return getHighlighter({ theme, langs: [] });
}
const known = new Set<string>();

const plain = (code: string): IThemedToken[][] => code.split("\n").map(content => [{ content }]);

/** Colours code like VS Code does. Code in a language that is not known has no colours. */
export async function highlight(code: string, language: string, themeAddress: string): Promise<Highlighted> {
    const [theme, languages]: [IShikiTheme, Language[]] = await Promise.all([themeAt(themeAddress), language ? file(LANGUAGES) : []]);
    const found = languages.find(({ name, aliases }) => name === language || aliases?.includes(language));
    const grammar = found && await file(`${REPO}/tm-grammars/grammars/${found.name}.json`);
    const shared = await (highlighter ??= create(theme));
    await shared.loadTheme(theme);
    if (found && !known.has(found.name)) {
        known.add(found.name);
        await shared.loadLanguage({ id: found.name, scopeName: found.scopeName, grammar });
    }
    return {
        language: found?.displayName ?? language,
        lines: found ? shared.codeToThemedTokens(code, found.name, theme.name, { includeExplanation: false }) : plain(code),
        background: shared.getBackgroundColor(theme.name), foreground: shared.getForegroundColor(theme.name)
    };
}
