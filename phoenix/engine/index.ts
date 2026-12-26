/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { loadAuthority } from "./authority.ts";
import { createHub, type Files, type OverlayHost, type Stored } from "./hub.ts";
import { PROXY_USER, startProxy } from "./proxy.ts";
import type { LIMITS } from "./requests.ts";
import type { About, PhoenixPlugin } from "./types.ts";

export interface EngineOptions {
    /** Where the certificates are kept. */
    dir: string;
    /** A message passes them in this order. */
    plugins: PhoenixPlugin<any>[];
    /** The saved settings by plugin name. A plugin runs when its `enabled` is true. */
    read(): Stored;
    notify(title: string, body: string): void;
    log(text: string): void;
    /** Where plugins keep what they store. A folder beside the certificates by default. */
    data?: string;
    /** Draws above Phoenix. Without it, plugins that do so show nothing. */
    overlay?: OverlayHost;
    /** The versions that plugins can show. */
    about?: About;
    /** The process id of Phoenix, for plugins that need it. */
    client?(): number | null;
    /** Saves the switch of a plugin and calls `reload`, for the plugin that can do this. */
    setEnabled?(plugin: string, enabled: boolean): void;
    /** Tests set others. */
    limits?: typeof LIMITS;
    /** Replaces the connection to a server in tests, see `startProxy`. */
    connect?: Parameters<typeof startProxy>[0]["connect"];
}

/** One JSON file for each plugin. */
function filesIn(dir: string): Files {
    const fileOf = (plugin: string) => join(dir, `${encodeURIComponent(plugin)}.json`);
    return {
        read(plugin) {
            try {
                return JSON.parse(readFileSync(fileOf(plugin), "utf8"));
            } catch {
                return {};
            }
        },
        write(plugin, data) {
            const file = fileOf(plugin);
            mkdirSync(dir, { recursive: true });
            writeFileSync(`${file}.new`, JSON.stringify(data));
            renameSync(`${file}.new`, file);
        }
    };
}

/**
 * Starts everything that Phoenix needs for plugins. The launcher takes `proxy` as N3KCORD_PROXY and
 * the certificate's path as N3KCORD_AUTHORITY. Call `reload` when the saved settings changed.
 */
export async function startEngine({ dir, data = join(dir, "data"), connect, ...options }: EngineOptions): Promise<{ proxy: string; certificate: string; reload(): void; close(): void; }> {
    const authority = loadAuthority(dir);
    const hub = createHub({ ...options, files: filesIn(data) });
    const proxy = await startProxy({ authority, hub, connect });
    return {
        proxy: `http://${PROXY_USER}:${proxy.password}@127.0.0.1:${proxy.port}`,
        certificate: authority.certificate,
        reload: hub.reload,
        close() {
            proxy.close();
            hub.close();
        }
    };
}
