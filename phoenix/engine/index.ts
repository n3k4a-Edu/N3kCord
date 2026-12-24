/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { loadAuthority } from "./authority.ts";
import { createHub, type Stored } from "./hub.ts";
import { PROXY_USER, startProxy } from "./proxy.ts";
import type { PhoenixPlugin } from "./types.ts";

export interface EngineOptions {
    /** Where the certificates are kept. */
    dir: string;
    /** A message passes them in this order. */
    plugins: PhoenixPlugin<any>[];
    /** The saved settings by plugin name. A plugin runs when its `enabled` is true. */
    read(): Stored;
    notify(title: string, body: string): void;
    log(text: string): void;
    /** Replaces the connection to a server in tests, see `startProxy`. */
    connect?: Parameters<typeof startProxy>[0]["connect"];
}

/**
 * Starts everything that Phoenix needs for plugins. The launcher takes `proxy` as N3KCORD_PROXY and
 * the certificate's path as N3KCORD_AUTHORITY. Call `reload` when the saved settings changed.
 */
export async function startEngine({ dir, plugins, read, notify, log, connect }: EngineOptions): Promise<{ proxy: string; certificate: string; reload(): void; close(): void; }> {
    const authority = loadAuthority(dir);
    const hub = createHub({ plugins, read, notify, log });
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
