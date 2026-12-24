/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";

import type { Context } from "../../engine/types.ts";
import { perAccount } from "../_shared.ts";

/** After this long a page that nobody uses is gone. */
const PAGE_MS = 60 * 60_000;

/** Opens a page in a window without tabs, which only Edge has on every computer, or else in the user's browser. */
function open(url: string) {
    const folders = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles, process.env.LOCALAPPDATA];
    const edge = folders.map(folder => join(folder ?? "", String.raw`Microsoft\Edge\Application\msedge.exe`)).find(existsSync);
    const child = edge
        ? spawn(edge, [`--app=${url}`, "--window-size=520,420"], { detached: true, stdio: "ignore" })
        : spawn(join(process.env.SystemRoot ?? "C:\\Windows", "explorer.exe"), [url], { detached: true, stdio: "ignore" });
    child.on("error", () => { });
    child.unref();
}

/** Tests replace this, so that no window opens. */
export const browser = { open };

export interface Page {
    title: string;
    /** HTML, in which everything from Discord has to be escaped. */
    body: string;
    script: string;
    /** Where the page may load audio and video from. */
    media: string;
    /** Takes what the page posts, and returns the text for the user and whether the page is done. */
    onPost?(data: Buffer, query: URLSearchParams): Promise<{ text: string; isDone: boolean; }>;
}

const servers = perAccount(() => new Set<Server>());

const STYLE = `:root { color-scheme: dark; } body { margin: 0; height: 100vh; box-sizing: border-box; padding: 16px; display: flex; flex-direction: column; gap: 12px; color: #dbdee1; background: #313338; font: 15px/22px "gg sans", "Noto Sans", "Segoe UI", sans-serif; }
button, label.button { padding: 8px 16px; border: 0; border-radius: 8px; color: #fff; background: #5865f2; font: inherit; font-weight: 500; cursor: pointer; } button.quiet, label.button { background: #4e5058; } button:disabled { opacity: .5; cursor: default; }
button:focus-visible, label:focus-within { outline: 2px solid #00a8fc; outline-offset: 2px; } .row { display: flex; flex-wrap: wrap; gap: 8px; } h1 { margin: 0; font-size: 18px; } p { margin: 0; } [hidden] { display: none !important; }`;

async function readBody(request: IncomingMessage, max: number) {
    const parts: Buffer[] = [];
    let size = 0;
    for await (const part of request) {
        size += part.length;
        if (size > max) return null;
        parts.push(part);
    }
    return Buffer.concat(parts);
}

/**
 * Opens a small window with a page, which only this computer can load and only with the address in that window.
 * `closePages` has to run when the plugin stops.
 */
export async function showPage(context: Context<any>, { title, body, script, media, onPost }: Page) {
    const secret = randomBytes(24).toString("base64url"), nonce = randomBytes(16).toString("base64");
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><link rel="icon" href="data:,"><style>${STYLE}</style></head><body>${body}<script nonce="${nonce}">${script}</script></body></html>`;
    const headers = {
        "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": `default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; media-src ${media}; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`
    };

    const server = createServer(async (request, response) => {
        const { port } = server.address() as AddressInfo, host = `127.0.0.1:${port}`;
        // Null for one like "//"
        const url = URL.parse(request.url ?? "/", `http://${host}`);
        const answer = (status: number, text = "") => void response.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" }).end(text);
        // Other websites can ask for this address too, but not with this host, path and origin
        if (request.headers.host !== host || url?.pathname !== `/${secret}`) return answer(404);
        if (request.method === "GET") return void response.writeHead(200, headers).end(html);
        if (request.method !== "POST" || !onPost || request.headers.origin !== `http://${host}`) return answer(405);
        try {
            const data = await readBody(request, 30_000_000);
            if (!data) return answer(413, "This is too big.");
            const { text, isDone } = await onPost(data, url.searchParams);
            answer(isDone ? 200 : 400, text);
            if (isDone) closePage(context, server);
        } catch {
            answer(500, "This did not work. Try again in a few seconds.");
        }
    });
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
    await promise;
    server.unref();
    servers(context).add(server);
    context.after(PAGE_MS, () => closePage(context, server));
    browser.open(`http://127.0.0.1:${(server.address() as AddressInfo).port}/${secret}`);
}

function closePage(context: Context<any>, server: Server) {
    servers(context).delete(server);
    server.close();
    server.closeIdleConnections();
}

export const closePages = (context: Context<any>) => servers(context).forEach(server => closePage(context, server));
