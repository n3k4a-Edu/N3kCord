/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";

// Not from paths.ts, which would then keep the real folders of this computer
const REPO = resolve(import.meta.dirname, "..");

test("a plugin for both kinds of Discord brings its version for Phoenix, in one file", async t => {
    const dir = mkdtempSync(join(tmpdir(), "n3kcord-")), source = join(dir, "res/source"), both = join(dir, "from/both.desktop"), home = join(dir, "home");
    t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
    // What the app ships to build plugins with
    mkdirSync(join(source, "phoenix/engine"), { recursive: true });
    mkdirSync(join(both, "phoenix"), { recursive: true });
    writeFileSync(join(source, "package.json"), "{}");
    symlinkSync(resolve(REPO, "node_modules"), join(source, "node_modules"), "junction");
    cpSync(join(REPO, "phoenix/engine/types.ts"), join(source, "phoenix/engine/types.ts"));

    writeFileSync(join(both, "index.tsx"), 'export default definePlugin({ name: "Both" });');
    writeFileSync(join(both, "data.bin"), "bytes");
    // Like a native.ts, which Vencord's build gives these
    writeFileSync(join(both, "native.ts"), 'import { DATA_DIR } from "@main/utils/constants";\nimport data from "file://data.bin?base64";\nexport const about = [DATA_DIR, atob(data), typeof __dirname, IS_DEV].join();');
    writeFileSync(join(both, "phoenix/index.ts"), 'import { definePhoenixPlugin } from "@n3kcord/phoenix";\nimport { about } from "../native";\nexport default definePhoenixPlugin({ name: "Both", description: about, authors: [] });');
    writeFileSync(join(dir, "from/One.ts"), 'import { definePhoenixPlugin } from "@n3kcord/phoenix";\n// kept as it is\nexport default definePhoenixPlugin({ name: "One", description: "", authors: [] });');

    Object.assign(process.env, { VENCORD_FORK_RES: join(dir, "res"), VENCORD_FORK_HOME: home });
    const { findPhoenixPlugins, phoenixState, preparePhoenixPlugins, removePhoenixPlugin } = await import("./lib/phoenix.ts");
    const { HOME } = await import("./lib/paths.ts");
    assert.equal(HOME, home);
    const add = async (files: string[]) => (await preparePhoenixPlugins(files))(assert.fail);
    assert.deepEqual(findPhoenixPlugins(both), [join(both, "phoenix/index.ts")]);
    const files = findPhoenixPlugins(join(dir, "from"));
    assert.deepEqual(files, [join(dir, "from/One.ts"), join(both, "phoenix/index.ts")]);
    assert.deepEqual(await add(files), ["One", "Both"]);

    const kept = join(home, "phoenix/plugins");
    assert.deepEqual(readdirSync(kept).sort(), ["Both.ts", "One.ts"]);
    assert.match(readFileSync(join(kept, "One.ts"), "utf8"), /kept as it is/);
    // It does not need the folder it came from
    rmSync(join(dir, "from"), { recursive: true });
    assert.equal(phoenixState().plugins.find(({ name }) => name === "Both")?.description, [join(home, "phoenix/files"), "bytes", "string", false].join());
    await removePhoenixPlugin("Both.ts", assert.fail);
    assert.deepEqual(readdirSync(kept), ["One.ts"]);

    /** Several plugins with one time, as from a ZIP file. */
    function create(plugins: Record<string, string>) {
        const root = mkdtempSync(join(dir, "zip-"));
        return Object.entries(plugins).map(([path, name]) => {
            const file = join(root, path);
            mkdirSync(dirname(file), { recursive: true });
            writeFileSync(join(dirname(file), "helper.ts"), 'export const authors = ["me"];');
            writeFileSync(file, `import { definePhoenixPlugin } from "@n3kcord/phoenix";\nimport { authors } from "./helper";\nexport default definePhoenixPlugin({ name: "${name}", description: "", authors });`);
            utimesSync(file, 1, 1);
            return file;
        });
    }
    assert.deepEqual(await add(create({ "a/phoenix/index.ts": "أحمد", "b/phoenix/index.ts": "سمير", "c/phoenix/index.ts": "One2", "One2.ts": "Other" })), ["أحمد", "سمير", "One2", "Other"]);
    assert.deepEqual(readdirSync(kept).sort(), ["One.ts", "One2.ts", "One2-2.ts", "أحمد.ts", "سمير.ts"].sort());
    // Under another file name it is still the same plugin
    assert.deepEqual(await add(create({ "x/phoenix/index.ts": "Other" })), ["Other"]);
    assert.deepEqual(readdirSync(kept).sort(), ["One.ts", "One2.ts", "Other.ts", "أحمد.ts", "سمير.ts"].sort());
    await assert.rejects(add(create({ "a/phoenix/index.ts": "Same", "b/phoenix/index.ts": "Same" })), /Two of these/);

    const [broken] = create({ "a/phoenix/index.ts": "Fixed" }), helper = join(dirname(broken), "helper.ts");
    writeFileSync(helper, 'throw new Error("bad helper");\nexport const authors = [];');
    await assert.rejects(add([broken]), /bad helper/);
    writeFileSync(helper, "export const authors = [];");
    assert.deepEqual(await add([broken]), ["Fixed"]);
});
