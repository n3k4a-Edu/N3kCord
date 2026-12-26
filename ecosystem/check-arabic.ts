/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Says what changed in Vencord Arabic since somebody read it. Usage: node ecosystem/check-arabic.ts [--seen <commit>]
// With --seen it records the state at the commit that was read in ecosystem/arabic.json, whatever came after it.
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { checkArabic, readSeen } from "./lib/arabic-source.ts";
import { ARABIC_FILE, REPO } from "./lib/paths.ts";

const read = process.argv.includes("--seen") ? process.argv[process.argv.indexOf("--seen") + 1] ?? "" : null;
if (read !== null && !/^[0-9a-f]{40}$/.test(read)) throw new Error("Give the whole id of the commit that you read");

const seen = readSeen(), { revision, changed, added, now, folders } = await checkArabic(join(REPO, "src/plugins"), read ?? undefined);
const isNewText = now.text !== seen.text;
if (!changed.length && !added.length && !isNewText) console.log("up-to-date");
else {
    console.log(`changes=${revision}`);
    console.log(`Changed plugins: ${changed.join(", ") || "none"}\nNew plugins: ${added.join(", ") || "none"}\nNew Arabic text: ${isNewText ? "yes, the app can already update it" : "no"}\nhttps://github.com/${seen.repo}/compare/${seen.revision}...${revision}
After reading them and bringing over what is safe: node ecosystem/check-arabic.ts --seen ${revision}`);
}
if (read !== null) {
    const plugins = Object.fromEntries(Object.entries(seen.plugins).map(([folder, { id }]) => [folder, { id, tree: folders[folder] }]));
    writeFileSync(ARABIC_FILE, `${JSON.stringify({ ...seen, revision, ...now, plugins, others: [...new Set([...seen.others, ...added])].sort() }, null, 4)}\n`);
}
