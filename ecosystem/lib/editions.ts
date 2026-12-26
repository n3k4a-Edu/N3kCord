/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// What a person can install: official Vencord alone, or together with the plugins from Vencord Arabic.

export const EDITIONS = ["vencord", "arabic"] as const;
export type Edition = typeof EDITIONS[number];

/** The folders in src/forkplugins that only belong to Vencord Arabic. */
export const ARABIC_PLUGINS = ["arabicUi", "copyUserMention", "customUserColors", "homeTyping", "iRememberYou", "passcodeLock", "showBadgesInChat", "smoothType", "whosWatching"];

/** A build's version says which one it is, so an older build that is used again also brings its edition back. */
export const editionOf = (version: string | null): Edition => version?.split(".").includes("arabic") ? "arabic" : "vencord";
export const versionFor = (version: string, edition: Edition) => edition === "arabic" ? `${version}.arabic` : version;
