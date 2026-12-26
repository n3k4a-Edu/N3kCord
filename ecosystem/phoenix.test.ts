/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { groups } from "../phoenix/plugins/groups.ts";
import { plugins } from "../phoenix/plugins/index.ts";
import type { CatalogEntry } from "./catalog.ts";
import { CATALOG_FILE, REPO } from "./lib/paths.ts";
import { phoenixState } from "./lib/phoenix.ts";

const names = plugins.map(({ name }) => name).sort();

test("every plugin file is in the list", () => {
    const files = readdirSync(join(REPO, "phoenix/plugins")).filter(file => /^[a-z]\w*\.ts$/i.test(file) && !["index.ts", "groups.ts"].includes(file));
    assert.equal(names.length, files.length);
});

test("every plugin is in one group", () => {
    assert.deepEqual(Object.values(groups).flat().sort(), names);
    for (const { name, group } of phoenixState().plugins) if (names.includes(name)) assert.ok(group && group in groups, name);
});

test("docs/PHOENIX.md has every plugin in its group, every command and the right number", () => {
    const text = readFileSync(join(REPO, "docs/PHOENIX.md"), "utf8");
    const rows = new Map([...text.matchAll(/^\| ([^|]+?) +\| ([^|]+?) +\|/gm)].map(([, about, list]) => [about, list]));
    for (const [group, members] of Object.entries(groups)) assert.equal(rows.get(group), members.join(", "));
    const catalog: CatalogEntry[] = JSON.parse(readFileSync(CATALOG_FILE, "utf8"));
    const ported = (origin: CatalogEntry["origin"]) => catalog.filter(p => p.origin === origin && p.phoenix.classification === "Included").length;
    assert.equal(ported("vencord") + ported("arabic"), names.length);
    assert.ok(text.includes(`${ported("vencord")} of Vencord's plugins and ${ported("arabic")} from Vencord Arabic`));
    const missing = catalog.filter(({ phoenix }) => phoenix.classification === "Not included").map(({ id }) => id);
    const explained = [...rows.values()].flatMap(list => list.split(", ")).filter(name => missing.includes(name));
    assert.deepEqual(explained.sort(), missing.sort(), "every plugin that is not here has a reason");
    for (const { commands = [] } of plugins) for (const { name } of commands) assert.ok(text.includes(`\`.${name}\``), `.${name} is missing`);
});
