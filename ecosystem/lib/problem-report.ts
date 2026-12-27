/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { homedir, release, userInfo, version } from "node:os";

const LOG_LINES = 40;

export interface ReportFacts {
    versions: Record<string, string>;
    phoenixPlugins: string[];
    /** Names of all plugins that come with N3kCord for Phoenix. */
    knownPlugins: string[];
    /** Every name of the person's own plugins, of which some have several. */
    ownNames: string[];
    ownCount: number;
    log: string;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Takes out what says who someone is, as errors can quote anything. */
export function scrub(text: string, ownNames: string[], home = homedir(), user = userInfo().username) {
    const replace = (all: string, name: string, by: string) => name.length < 3 ? all : all.replace(new RegExp(`(?<![\\w.-])${escape(name)}(?![\\w-])`, "gi"), by);
    const rest = "[^\\r\\n\"`<>|:]*";
    const clean = replace(text
        .replace(new RegExp(home.split(/[\\/]/).map(escape).join("[\\\\/]+"), "gi"), "%USERPROFILE%")
        // Below the home folder only the programs' own folders have names that say nothing
        .replace(new RegExp(`%USERPROFILE%(?![\\\\/]+AppData\\b)${rest}`, "g"), "(folder)"), user, "(user)")
        .replace(new RegExp(`(?<![\\w%])[a-z]:[\\\\/]${rest}`, "gi"), "(folder)")
        .replace(new RegExp(`(?<![\\w%:\\\\])\\\\{2,}${rest}`, "g"), "(folder)")
        .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "(email)")
        .replace(/[\w-]{20,}\.[\w-]{5,}\.[\w-]{20,}/g, "(token)")
        .replace(/\b\d{15,}\b/g, "(id)");
    // The longest first, as one name can be part of another
    return [...ownNames].sort((a, b) => b.length - a.length).reduce((all, name) => replace(all, name, "(own plugin)"), clean);
}

/** Lines of the log without those that are about own plugins, also ones that were removed since. What such a plugin writes can be anything. */
function shareable(log: string, { knownPlugins, ownCount }: ReportFacts) {
    // What the engine writes after a name, as an own plugin's name can begin like a known one
    const after = "(?:: | failed: | failed \\d+ times and is stopped$| took too long$| may not send | asks Discord nothing by itself )";
    const isKnown = new RegExp(`^(?:(?:${knownPlugins.map(escape).join("|")})${after}|Plugins ask Discord nothing for \\d+ seconds: |Plugins asked for members often enough for now$|Could not remember [A-Z_]+: )`);
    const hadOwn = ownCount > 0 || /^\S+ custom\//m.test(log);
    return log.split("\n").flatMap(line => {
        const [, time, text] = /^(\d{4}-\S+Z) (.+)$/.exec(line.trimEnd()) ?? [];
        // The other lines of a longer error
        if (!text) return [];
        if (/^[\w/]+ ok$/.test(text) || isKnown.test(text)) return [`${time} ${text}`];
        const failed = /^([\w/]+) failed: /.exec(text)?.[1];
        const isApp = failed && (failed === "build" || failed.includes("/") || ["state", "edition", "updates", "backup", "restore", "plugins", "activate", "test", "migration", "logs", "report"].includes(failed));
        if (isApp && !(hadOwn && /^(?:build|edition|browser\/|custom\/|update\/|phoenix\/remove)/.test(failed))) return [`${time} ${text}`];
        return [`${time} ${isApp ? `${failed} failed, but the reason may name own plugins and is left out` : "(about an own plugin)"}`];
    });
}

/** What helps to find a problem, as text that the person reads and sends by themselves. */
export function createReport(facts: ReportFacts) {
    const { versions, phoenixPlugins, knownPlugins, ownNames, ownCount, log } = facts;
    const lines = shareable(log, facts).slice(-LOG_LINES).join("\n"), shown = phoenixPlugins.filter(name => knownPlugins.includes(name));
    const list = { ...versions, Windows: `${version()} (${release()})`, "Phoenix plugins that are on": shown.join(", ") || "none", ...ownCount && { "Own plugins": `${ownCount}, names left out` } };
    return `${Object.entries(list).map(([name, value]) => `${name}: ${value}`).join("\n")}\n\nLast lines of the log:\n${scrub(lines, ownNames) || "The log is empty."}`;
}
