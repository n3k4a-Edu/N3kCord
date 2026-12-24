/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";

/** Serves a build folder the way GitHub serves a release, for testing the installer before anything is published. */
export async function serveRelease(dir: string, hash: string, port = 9377) {
    const files = new Map(readdirSync(dir).map(f => [f, readFileSync(join(dir, f))]));
    const requests: string[] = [];
    const server = createServer((req, res) => {
        requests.push(req.url!);
        if (req.url === "/repos/n3k4a-Edu/Vencord/releases/latest") {
            res.end(JSON.stringify({ name: `Vencord ${hash}`, tag_name: "test", assets: [...files].map(([name, data]) => ({ name, size: data.length, browser_download_url: `http://127.0.0.1:${port}/${name}` })) }));
            return;
        }
        const file = files.get(req.url!.slice(1));
        res.writeHead(file ? 200 : 404).end(file);
    });
    await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(port, "127.0.0.1", resolve); });
    return { requests, close: () => { server.closeAllConnections(); server.close(); } };
}
