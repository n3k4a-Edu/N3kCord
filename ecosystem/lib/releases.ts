/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { createHash } from "node:crypto";

export interface Release { tag: string; notes: string; name: string; url: string; size: number; digest: string; }

// Only the workflows set the token. Without one, GitHub allows few requests from an address that many share
const TOKEN = process.env.N3KCORD_WORKFLOW_TOKEN;
const HEADERS = { accept: "application/vnd.github+json", "user-agent": "N3kCordManager", ...TOKEN && { authorization: `Bearer ${TOKEN}` } };

export async function getJson(url: string) {
    const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(res.status === 403 ? "GitHub's request limit was reached. Try again later." : `GitHub answered with ${res.status}`);
    return res.json() as Promise<any>;
}

/** Whether a release is newer than a version, such as v1.15.23-n3k.2 than 1.15.23-n3k.1. */
export function isNewer(tag: string, version: string) {
    const [a, b] = [tag, version].map(text => text.replace("n3k", "").match(/\d+/g)?.map(Number) ?? []);
    const i = a.findIndex((n, i) => n !== b[i]);
    return i !== -1 && a[i] > (b[i] ?? -1);
}

/** Whether a repository has a published release. GitHub answers 404 when there is none. */
export async function hasRelease(repo: string) {
    const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, { headers: HEADERS, signal: AbortSignal.timeout(15_000) });
    return res.status !== 404;
}

export async function latestRelease(repo: string, asset: RegExp, api = "https://api.github.com"): Promise<Release> {
    const release = await getJson(`${api}/repos/${repo}/releases/latest`);
    const file = release.assets.find((a: any) => asset.test(a.name));
    if (!file) throw new Error(`${release.tag_name} has no matching file`);
    if (!/^sha256:[0-9a-f]{64}$/.test(file.digest ?? "")) throw new Error(`${file.name} has no published checksum`);
    return { tag: release.tag_name, notes: release.body ?? "", name: file.name, url: file.browser_download_url, size: file.size, digest: file.digest.slice(7) };
}

/** Downloads a release file and refuses it unless size and SHA-256 match what GitHub published. */
export async function download({ url, name, size, digest }: Release): Promise<Buffer> {
    const res = await fetch(url, { headers: { "user-agent": "N3kCordManager" }, signal: AbortSignal.timeout(300_000) });
    if (!res.ok) throw new Error(`Downloading ${name} failed with ${res.status}`);
    const data = Buffer.from(await res.arrayBuffer());
    if (data.length !== size || createHash("sha256").update(data).digest("hex") !== digest) throw new Error(`${name} does not match its published checksum and was discarded`);
    return data;
}
