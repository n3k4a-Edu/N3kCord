/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

import { type Edition, EDITIONS, versionFor } from "./editions.ts";

// A packaged app sets VENCORD_FORK_RES to its bundled files. From a checkout everything comes from the repository.
const RES = process.env.VENCORD_FORK_RES;
const LOCAL = process.env.LOCALAPPDATA ?? "", ROAMING = process.env.APPDATA ?? "";

export const REPO = RES ?? resolve(import.meta.dirname, "../..");
/** Per-user data: installed builds, backups, logs. */
export const HOME = process.env.VENCORD_FORK_HOME ?? join(LOCAL, "N3kCordManager");
export const DISCORD_ROOT = process.env.VENCORD_FORK_DISCORD_ROOT ?? join(LOCAL, "Discord");
/** Discord Classic, and its versions for testers, which are apps of their own with a folder of their own. */
export const CLASSICS = [
    { id: "classic", name: "Discord Classic", exe: "Discord", root: DISCORD_ROOT },
    { id: "ptb", name: "Discord PTB", exe: "DiscordPTB", root: `${DISCORD_ROOT}PTB` },
    { id: "canary", name: "Discord Canary", exe: "DiscordCanary", root: `${DISCORD_ROOT}Canary` }
];
export const VENCORD_SETTINGS_DIR = process.env.VENCORD_FORK_VENCORD_SETTINGS ?? join(ROAMING, "Vencord", "settings");

export const TESTENV = RES ? join(HOME, "testenv") : join(REPO, ".testenv");
export const REPORTS = RES ? join(HOME, "reports") : join(REPO, "testing/reports/plugins");
export const CATALOG_FILE = join(REPO, RES ? "catalog.json" : "testing/catalog.json");
/** Release build of each edition that gets installed, and the development build the tests need. */
export const RELEASE_BUILDS = Object.fromEntries(EDITIONS.map(edition => [edition, join(REPO, RES ? "" : "release/stage", versionFor("build", edition))])) as Record<Edition, string>;
/** Vencord's source and what it needs to build, for people who add their own plugins. */
export const SOURCE = join(REPO, RES ? "source" : "release/stage/source");
/** The launcher and the hook that start Discord Phoenix, see phoenix/. */
export const PHOENIX_PROGRAMS = join(REPO, RES ? "phoenix" : "phoenix/target/release");
export const TEST_BUILD = join(REPO, RES ? "testbuild" : "dist");
export const PRODUCT_FILE = join(REPO, RES ? "product.json" : "ecosystem/product.json");
/** What was read of Vencord Arabic, see arabic-source.ts. */
export const ARABIC_FILE = join(REPO, RES ? "arabic.json" : "ecosystem/arabic.json");
export const MANAGER_ASSETS = join(REPO, RES ? "manager" : "ecosystem/manager");
/** Written by ecosystem/stage.ts. */
export const LICENSES = join(REPO, RES ? "" : "release/stage", "THIRD_PARTY_LICENSES.txt");
/** The logo as a picture, for the extension: Chrome does not take an SVG. */
export const LOGO_PNG = join(REPO, RES ? "manager/logo.png" : "docs/brand/n3kcord.png");
export const LOGO = join(REPO, RES ? "manager/logo.svg" : "docs/brand/n3kcord.svg");
export const INJECTOR = join(REPO, RES ? "sandbox/injector.js" : "ecosystem/sandbox/injector.js");
export const WINDOW_SCRIPT = join(REPO, RES ? "window.ps1" : "ecosystem/lib/window.ps1");
export const SEED_REPORTS = RES && existsSync(join(RES, "reports")) ? join(RES, "reports") : null;
/** Makes a program use the staged files, as the packaged app does. */
export const STAGE_ENV = { VENCORD_FORK_RES: resolve(import.meta.dirname, "../../release/stage") };
