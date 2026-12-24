/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";

/** Makes the files that the overlay's window loads. `source` is this folder. */
export async function buildOverlay(esbuild: typeof import("esbuild"), source: string, dir: string) {
    mkdirSync(dir, { recursive: true });
    for (const file of readdirSync(source).filter(file => /\.(?:css|gif|html|png|svg|webp)$/.test(file))) copyFileSync(join(source, file), join(dir, file));
    // Scripts beside a sandboxed page can only be CommonJS
    await esbuild.build({ entryPoints: [join(source, "page.ts")], outfile: join(dir, "page.cjs"), bundle: true, platform: "browser", format: "cjs", target: "chrome140", external: ["electron"] });
}
