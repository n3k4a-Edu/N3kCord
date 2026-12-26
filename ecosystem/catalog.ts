/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Generates testing/catalog.json from the official plugin sources. Usage: node ecosystem/catalog.ts [--check]
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { CATALOG_FILE, REPO } from "./lib/paths.ts";

export interface CatalogEntry {
    id: string;
    description: string;
    authors: string[];
    /** "vencord" for official plugins, the others are in src/forkplugins: "arabic" from Vencord Arabic, "fork" by this fork. */
    origin: "vencord" | "arabic" | "fork";
    source: string;
    revision: string;
    dependencies: string[];
    target: string;
    required: boolean;
    enabledByDefault: boolean;
    hasPatches: boolean;
    hasCommands: boolean;
    hasNativeCode: boolean;
    phoenix: { classification: string; };
}

const git = (...args: string[]) => execFileSync("git", args, { cwd: REPO, encoding: "utf8" }).trim();

// The Vencord plugins that phoenix/plugins has a version of
const onPhoenix = new Set(readdirSync(join(REPO, "phoenix/plugins")).filter(f => f.endsWith(".ts") && !f.endsWith(".test.ts"))
    .map(f => /^ {4}vencord: "(.+?)"/m.exec(readFileSync(join(REPO, "phoenix/plugins", f), "utf8"))?.[1]));

function phoenixClass(id: string, target: string) {
    if (onPhoenix.has(id)) return "Included";
    return ["web", "vesktop", "browser", "dev"].includes(target) ? "Not needed" : "Not included";
}

export function generateCatalog(): CatalogEntry[] {
    const out = execFileSync(process.execPath, [join(REPO, "node_modules/tsx/dist/cli.mjs"), "scripts/generatePluginList.ts"],
        { cwd: REPO, encoding: "utf8", maxBuffer: 1 << 26 });
    const plugins: any[] = JSON.parse(out.slice(out.indexOf("[")));

    const official: CatalogEntry[] = plugins.map(p => {
        const source = `src/plugins/${p.filePath}`;
        const target = p.target ?? "all";
        return {
            id: p.name,
            origin: "vencord" as const,
            description: p.description,
            authors: p.authors.map((a: any) => a.name),
            source,
            revision: git("log", "-1", "--format=%h", "--abbrev=10", "--", source),
            dependencies: p.dependencies ?? [],
            target,
            required: p.required,
            enabledByDefault: p.enabledByDefault,
            hasPatches: p.hasPatches,
            hasCommands: p.hasCommands,
            hasNativeCode: ["native.ts", "native"].some(f => existsSync(join(REPO, source, f))),
            phoenix: { classification: phoenixClass(p.name, target) }
        };
    });
    return [...official, ...forkPlugins()].sort((a, b) => a.id.localeCompare(b.id, "en"));
}

function forkPlugins(): CatalogEntry[] {
    const root = join(REPO, "src/forkplugins"), devs = readFileSync(join(REPO, "src/utils/constants.ts"), "utf8");
    return readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory()).map(({ name }) => {
        const index = ["index.tsx", "index.ts"].map(f => join(root, name, f)).find(existsSync)!;
        const code = readFileSync(index, "utf8"), source = `src/forkplugins/${name}`, arabic = code.includes("// From Vencord Arabic, ");
        const text = (key: string) => {
            const value = new RegExp(`^ {4}${key}: "(.*)",$`, "m").exec(code)?.[1];
            if (!value) throw new Error(`${source} needs a literal ${key}`);
            return value;
        };
        const authors = [.../^ {4}authors: \[(.+)\]/m.exec(code)![1].matchAll(/Devs\.(\w+)|name: "(.+?)"/g)]
            .map(([, dev, author]) => author ?? new RegExp(`^ {4}${dev}: \\{\\s+name: "(.+?)"`, "m").exec(devs)![1]);
        return {
            id: text("name"), description: text("description"), authors: arabic ? authors : ["n3k4a-Edu"], origin: arabic ? "arabic" : "fork", source,
            // A commit cannot contain its own hash, so fork plugins have no revision here.
            revision: "this fork", dependencies: [...(/^ {4}dependencies: \[(.+)\]/m.exec(code)?.[1] ?? "").matchAll(/"(.+?)"/g)].map(m => m[1]), target: "all",
            required: /^ {4}required: true/m.test(code), enabledByDefault: /^ {4}enabledByDefault: true/m.test(code),
            hasPatches: /^ {4}patches: \[/m.test(code), hasCommands: /^ {4}commands: \[/m.test(code), hasNativeCode: existsSync(join(root, name, "native.ts")),
            phoenix: { classification: arabic ? phoenixClass(text("name"), "all") : "Not needed" }
        };
    });
}

if (import.meta.main) {
    const text = JSON.stringify(generateCatalog(), null, 2) + "\n";
    if (process.argv.includes("--check")) {
        if (!existsSync(CATALOG_FILE) || readFileSync(CATALOG_FILE, "utf8").replace(/\r\n/g, "\n") !== text) {
            console.error("testing/catalog.json is out of date. Run: node ecosystem/catalog.ts");
            process.exit(1);
        }
        console.log("Catalog is current");
    } else {
        mkdirSync(dirname(CATALOG_FILE), { recursive: true });
        writeFileSync(CATALOG_FILE, text);
        console.log(`${JSON.parse(text).length} plugins written`);
    }
}
