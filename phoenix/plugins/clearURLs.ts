/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { changeText, NEW_OR_EDITED_MESSAGE } from "./shared/messages.ts";

const RULES_URL = "https://raw.githubusercontent.com/ClearURLs/Rules/master/data.min.json";

interface Provider { urlPattern: string; rules?: string[]; rawRules?: string[]; exceptions?: string[]; }
interface RuleSet { urlPattern: RegExp; rules: RegExp[]; rawRules: RegExp[]; exceptions: RegExp[]; }

let ruleSets: RuleSet[] = [];

const compile = (patterns: string[] = [], wrap = (pattern: string) => pattern) => patterns.map(pattern => new RegExp(wrap(pattern), "i"));

async function loadRules() {
    const response = await fetch(RULES_URL, { signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`status ${response.status}`);
    const { providers } = await response.json() as { providers: Record<string, Provider>; };
    ruleSets = Object.values(providers).map(provider => ({
        urlPattern: new RegExp(provider.urlPattern, "i"),
        // ClearURLs matches whole parameter names. Without the anchors its rule "s" for x.com would remove every name with an s.
        rules: compile(provider.rules, rule => `^(?:${rule})$`),
        rawRules: compile(provider.rawRules),
        exceptions: compile(provider.exceptions)
    }));
}

function clean(link: string) {
    if (!URL.canParse(link)) return link;
    let url = new URL(link);
    if (!url.search) return link;
    const before = url.href;

    for (const { urlPattern, rules, rawRules, exceptions } of ruleSets) {
        if (!urlPattern.test(url.href) || exceptions.some(exception => exception.test(url.href))) continue;
        for (const name of [...url.searchParams.keys()])
            if (rules.some(rule => rule.test(name))) url.searchParams.delete(name);
        const cleaned = rawRules.reduce((href, rule) => href.replace(rule, ""), url.href);
        if (URL.canParse(cleaned)) url = new URL(cleaned);
    }

    return url.href === before ? link : url.href;
}

export default definePhoenixPlugin({
    name: "ClearURLs",
    description: "Automatically removes tracking elements from URLs you send",
    authors: ["adryd", "thororen"],
    vencord: "ClearURLs",
    requests: NEW_OR_EDITED_MESSAGE,

    start(context) {
        if (ruleSets.length) return;
        const load = () => void loadRules().catch(() => {
            context.log("The list of tracking parameters could not be downloaded. Trying again in five minutes.");
            context.after(300_000, load);
        });
        load();
    },

    onRequest(request) {
        changeText(request, text => text.replace(/https?:\/\/[^\s<]+[^<.,:;"'>)|\]\s]/g, clean));
    }
});
