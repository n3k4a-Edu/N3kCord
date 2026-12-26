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
    /** Names of the person's own plugins. Only their number gets into the report. */
    ownPlugins: string[];
    log: string;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Takes out what says who someone is. The log has names of folders, and errors can quote anything. */
export function scrub(text: string, ownPlugins: string[], home = homedir(), user = userInfo().username) {
    const replace = (all: string, name: string, by: string) => name.length < 3 ? all : all.replace(new RegExp(`(?<![\\w.-])${escape(name)}(?![\\w-])`, "gi"), by);
    // The longest first, as one name can be part of another
    const own = [...ownPlugins].sort((a, b) => b.length - a.length);
    return own.reduce((all, name) => replace(all, name, "(own plugin)"), replace(text
        .replace(new RegExp(home.split(/[\\/]/).map(escape).join("[\\\\/]+"), "gi"), "%USERPROFILE%")
        // Below the home folder only the programs' own folders have names that say nothing
        .replace(/%USERPROFILE%(?![\\/]+AppData\b)[^\r\n"'`<>|:]*/g, "(folder)"), user, "(user)")
        .replace(/(?<![\w%])[a-z]:[\\/][^\r\n"'`<>|:]*/gi, "(folder)")
        .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "(email)")
        .replace(/[\w-]{20,}\.[\w-]{5,}\.[\w-]{20,}/g, "(token)")
        .replace(/\b\d{15,}\b/g, "(id)"));
}

/** What helps to find a problem, as text that the person reads and sends by themselves. */
export function createReport({ versions, phoenixPlugins, ownPlugins, log }: ReportFacts) {
    const lines = log.trimEnd().split("\n").slice(-LOG_LINES).join("\n"), own = ownPlugins.length, shown = phoenixPlugins.filter(name => !ownPlugins.includes(name));
    const facts = { ...versions, Windows: `${version()} (${release()})`, "Phoenix plugins that are on": shown.join(", ") || "none", ...own && { "Own plugins": `${own}, names left out` } };
    return `${Object.entries(facts).map(([name, value]) => `${name}: ${value}`).join("\n")}\n\nLast lines of the log:\n${scrub(lines, ownPlugins) || "The log is empty."}`;
}
