/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Writes docs/plugins.json, which the plugin page of the website shows. Usage: node ecosystem/site.ts [--check]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { groups } from "../phoenix/plugins/groups.ts";
import { plugins } from "../phoenix/plugins/index.ts";
import type { CatalogEntry } from "./catalog.ts";
import { CATALOG_FILE, REPO } from "./lib/paths.ts";

interface Arabic { description: string; automatic?: string; commands?: Record<string, string>; }

const OUT = join(REPO, "docs/plugins.json"), LOCALES = join(REPO, "src/forkplugins/arabicUi/locales/plugins");
const read = (file: string) => JSON.parse(readFileSync(file, "utf8"));

const catalog: CatalogEntry[] = read(CATALOG_FILE);
const arabic: { discord: Record<string, string>; phoenix: Record<string, Arabic>; reasons: Record<string, string>; } = read(join(REPO, "ecosystem/site/arabic.json"));
const onPhoenix = new Set(plugins.map(({ name }) => name));

/** The words under which Vencord lists a plugin itself. */
function tagsOf({ source }: CatalogEntry) {
    const file = ["", "/index.tsx", "/index.ts"].map(end => join(REPO, source + end)).find(path => /\.tsx?$/.test(path) && existsSync(path));
    const list = file && /^ {4}tags: \[(.*?)\]/ms.exec(readFileSync(file, "utf8"))?.[1];
    return [...(list ?? "").matchAll(/"(.+?)"/g)].map(([, tag]) => tag);
}

/** ArabicUI already has most descriptions in Arabic. */
function arabicOf(id: string) {
    const file = join(LOCALES, `${id}.json`);
    return arabic.discord[id] ?? (existsSync(file) ? read(file).description as string | undefined : undefined);
}

const forDiscord = catalog.filter(({ target, required, origin }) => ["all", "desktop", "discordDesktop"].includes(target) && !required && origin !== "fork")
    .map(plugin => ({
        name: plugin.id, description: plugin.description, ar: arabicOf(plugin.id), authors: plugin.authors, tags: tagsOf(plugin),
        source: plugin.source, arabic: plugin.origin === "arabic" || undefined, phoenix: onPhoenix.has(plugin.id) || undefined
    }));

const group = (name: string) => Object.entries(groups).find(([, names]) => names.includes(name))![0];
const forPhoenix = plugins.map(({ name, description, authors, automatic, commands = [], settings = {} }) => {
    const ar = arabic.phoenix[name];
    if (!ar) throw new Error(`ecosystem/site/arabic.json has no ${name}`);
    return {
        name, description, ar: ar.description, authors, group: group(name), settings: Object.keys(settings).length,
        automatic: automatic && { en: automatic, ar: ar.automatic ?? automatic },
        commands: commands.map(command => ({ name: command.name, options: command.options, description: command.description, ar: ar.commands?.[command.name] ?? command.description })),
        arabic: catalog.find(({ id }) => id === name)?.origin === "arabic" || undefined
    };
}).sort((a, b) => a.name.localeCompare(b.name, "en"));

/** Why the others are not on Phoenix, from its documentation. */
const reasons = [...readFileSync(join(REPO, "docs/PHOENIX.md"), "utf8").split("### What cannot be done")[1].split("\n## ")[0].matchAll(/^\| ([^|]+?) +\| ([^|]+?) +\|$/gm)]
    .filter(([, why]) => why !== "Why" && !/^-+$/.test(why)).map(([, why, names]) => {
        const text = why.replaceAll("**", ""), ar = arabic.reasons[text];
        if (!ar) throw new Error(`ecosystem/site/arabic.json has no reason "${text}"`);
        return { why: text, ar, names: names.split(", ") };
    });

const text = `${JSON.stringify({ groups: Object.keys(groups), discord: forDiscord, phoenix: forPhoenix, reasons }, null, 4)}\n`;
if (process.argv.includes("--check")) {
    // The formatter changes how the file looks
    if (!existsSync(OUT) || JSON.stringify(read(OUT)) !== JSON.stringify(JSON.parse(text))) {
        console.error("docs/plugins.json is out of date. Run: node ecosystem/site.ts");
        process.exit(1);
    }
    console.log("The website's plugin list is current");
} else {
    writeFileSync(OUT, text);
    console.log(`${forDiscord.length} plugins for Discord, ${forPhoenix.length} for Phoenix`);
}
