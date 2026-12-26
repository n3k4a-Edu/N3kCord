/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Says what changed in Vencord Arabic since somebody read it. Usage: node ecosystem/check-arabic.ts [--seen]
// With --seen it records the present state in ecosystem/arabic.json. Only do that after reading the changes.
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { checkArabic, readSeen } from "./lib/arabic-source.ts";
import { ARABIC_FILE, REPO } from "./lib/paths.ts";

const seen = readSeen(), { revision, changed, added, text, folders } = await checkArabic(join(REPO, "src/plugins"));
if (!changed.length && !added.length) console.log("up-to-date");
else {
    console.log(`changes=${revision}`);
    console.log(`Changed plugins: ${changed.join(", ") || "none"}\nNew plugins: ${added.join(", ") || "none"}\nhttps://github.com/${seen.repo}/compare/${seen.revision}...${revision}`);
}
if (process.argv.includes("--seen")) {
    const plugins = Object.fromEntries(Object.entries(seen.plugins).map(([folder, { id }]) => [folder, { id, tree: folders[folder] }]));
    writeFileSync(ARABIC_FILE, `${JSON.stringify({ ...seen, revision, text: text?.sha ?? seen.text, plugins, others: [...seen.others, ...added].sort() }, null, 4)}\n`);
}
