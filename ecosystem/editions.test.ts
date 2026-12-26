/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mock, test } from "node:test";

import type { CatalogEntry } from "./catalog.ts";
import { ARABIC_PLUGINS, editionOf, versionFor } from "./lib/editions.ts";

process.env.VENCORD_FORK_HOME = mkdtempSync(join(tmpdir(), "n3kcord-editions-"));
const { checkArabic, downloadedText, downloadText, readSeen } = await import("./lib/arabic-source.ts");
const { ARABIC_FILE, CATALOG_FILE, HOME, REPO } = await import("./lib/paths.ts");

const REVISION = "b".repeat(40), seen = readSeen();
const gitId = (text: string) => createHash("sha1").update(`blob ${Buffer.byteLength(text)}\0${text}`).digest("hex");
const phrases = (last: unknown) => JSON.stringify({ ...Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`Phrase ${i}`, "نص"])), last });

/** Answers like GitHub does for a Vencord Arabic with this text and these folders. */
function github(text: string, folders: Record<string, string> = {}, id = gitId(text), code = "1") {
    const now = { ...Object.fromEntries(Object.entries(seen.plugins).map(([folder, { tree }]) => [folder, tree])), ...folders };
    const list = (entries: Record<string, string>) => Response.json({ tree: Object.entries(entries).map(([path, sha]) => ({ path, sha, type: /\.(ts|json)$/.test(path) ? "blob" : "tree" })) });
    mock.restoreAll();
    mock.method(globalThis, "fetch", async (url: string) => {
        if (url.endsWith("/commits/main")) return Response.json({ sha: REVISION });
        if (url.endsWith(":src/plugins")) return list({ ...now, "betterNotes": "1", "_misc": "1", "noTrack.ts": "1" });
        if (url.endsWith("/arabicUi?recursive=1")) return list({ "engine/lookup.ts": code, "locales/discord/en-text/_all.json": id });
        if (url === `https://raw.githubusercontent.com/${seen.repo}/${REVISION}/src/plugins/arabicUi/locales/discord/en-text/_all.json`) return new Response(text);
        throw new Error(`Unexpected request to ${url}`);
    });
}
/** As if the code that `github` answers with was the one that was read. */
const arabicCode = createHash("sha1").update("engine/lookup.ts 1\n").digest("hex");
const check = () => checkArabic(join(REPO, "src/plugins"), "main", { ...seen, arabicCode });

test("the Arabic plugins are the same in every list, and a version says which edition it is", () => {
    const catalog: CatalogEntry[] = JSON.parse(readFileSync(CATALOG_FILE, "utf8")), arabic = catalog.filter(({ origin }) => origin === "arabic");
    assert.deepEqual(arabic.map(({ source }) => source.split("/").at(-1)).sort(), ARABIC_PLUGINS.toSorted());
    assert.deepEqual(arabic.map(({ id }) => id).sort(), Object.values(seen.plugins).map(({ id }) => id).sort());
    for (const { source } of arabic) assert.ok(existsSync(join(REPO, source)));
    assert.deepEqual(["1.2.3-n3k.7", versionFor("1.2.3-n3k.7", "arabic"), "1.2.3-n3k.7.arabic.text1234567.abcdef123.custom", null].map(editionOf), ["vencord", "arabic", "arabic", "vencord"]);
});

test("new text and new code in Vencord Arabic are told apart", async () => {
    github(phrases("a"));
    const nothing = await check();
    assert.deepEqual([nothing.changed, nothing.added, nothing.text], [[], [], null]);

    github(phrases("a"), { SmoothType: "2", newOne: "3", "other.desktop": "4", "@someone](x)": "5" });
    const code = await check();
    assert.deepEqual([code.changed, code.added, code.text], [["SmoothType"], ["newOne", "other.desktop", "(a folder with an unusual name)"], null]);

    github(phrases("a"), { arabicUi: "2" });
    const text = await check();
    assert.deepEqual([text.changed, text.text], [[], { sha: gitId(phrases("a")), revision: REVISION }]);

    github(phrases("a"), { arabicUi: "2" }, undefined, "another");
    assert.deepEqual((await check()).changed, ["ArabicUI"]);
});

test("Arabic text is only used when it is what GitHub named and has the right form", async () => {
    for (const [text, id, problem] of [[phrases("a"), "c".repeat(40), /checksum/], [phrases(1), undefined, /form/], ['{"a":"b"}', undefined, /form/]] as const) {
        github(text, { arabicUi: "2" }, id);
        await assert.rejects(downloadText((await check()).text!, async () => assert.fail("it was used")), problem);
        assert.equal(downloadedText(), null);
    }

    const first = phrases("a"), second = phrases("b");
    github(first, { arabicUi: "2" });
    await downloadText((await check()).text!, async () => assert.equal(readFileSync(downloadedText()!.file, "utf8"), first));
    assert.equal((await check()).text, null);

    // A build that fails keeps the text from before
    github(second, { arabicUi: "3" });
    await assert.rejects(downloadText((await check()).text!, async () => { throw new Error("no build"); }), /no build/);
    assert.equal(readFileSync(downloadedText()!.file, "utf8"), first);

    // A new app was made after a newer look at Vencord Arabic
    writeFileSync(join(HOME, "vencord-arabic/record.json"), JSON.stringify({ sha: gitId(first), revision: REVISION, after: "older" }));
    assert.equal(downloadedText(), null);
    assert.ok(existsSync(ARABIC_FILE));
});
