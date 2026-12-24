/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Runs before any Discord code in the test copy. Refuses writes that would escape the
// test directory (autostart, protocol handlers, shortcuts, updater), then loads Vencord.
"use strict";
const cp = require("child_process");
const fs = require("fs");
const path = require("path");
const Module = require("module");
const { app, shell } = require("electron");

const guardLog = process.env.TESTENV_GUARD_LOG;
const note = msg => { try { fs.appendFileSync(guardLog, `${new Date().toISOString()} ${msg}\n`); } catch { } };

if (!guardLog || !process.env.DISCORD_USER_DATA_DIR || !process.env.VENCORD_USER_DATA_DIR || !process.env.TESTENV_PATCHER) {
    // Without these variables this copy would open the user's real profile.
    app.exit(78);
    throw new Error("Test client started outside the test harness; refusing to run");
}

const isRegQuery = (file, args) => /(^|[\\/])reg(\.exe)?$/i.test(file) && /^query$/i.test(String(args?.[0]));

for (const name of ["spawn", "execFile", "spawnSync", "execFileSync"]) {
    const original = cp[name];
    cp[name] = function (file, args, ...rest) {
        if (isRegQuery(String(file), args)) return original.call(this, file, args, ...rest);
        note(`BLOCKED ${name} ${path.basename(String(file))} ${Array.isArray(args) ? args.join(" ").slice(0, 160) : ""}`);
        // cmd /c exit 0 keeps the ChildProcess contract so callers do not crash.
        const passthrough = Array.isArray(args) ? rest : [args, ...rest];
        return original.call(this, process.env.ComSpec, ["/c", "exit", "0"], ...passthrough);
    };
}
app.setAsDefaultProtocolClient = scheme => { note(`BLOCKED setAsDefaultProtocolClient ${scheme}`); return true; };
app.setLoginItemSettings = () => note("BLOCKED setLoginItemSettings");

// Electron natively creates "<app name>.lnk" for toast notifications, which would overwrite the
// user's Discord shortcut. A separate identity keeps the copy away from it.
const TEST_IDENTITY = "Vencord Test Client";
app.setName(TEST_IDENTITY);
// Chromium writes here before Discord chooses its own profile folder.
app.setPath("userData", path.join(process.env.DISCORD_USER_DATA_DIR, "startup"));
app.setName = name => note(`IGNORED setName ${name}`);
const setAppUserModelId = app.setAppUserModelId.bind(app);
setAppUserModelId("VencordDistribution.TestClient");
app.setAppUserModelId = id => note(`IGNORED setAppUserModelId ${id}`);

shell.writeShortcutLink = () => { note("BLOCKED writeShortcutLink"); return false; };

const load = Module._load;
Module._load = function (request, ...rest) {
    if (/updater(\.node)?$/i.test(request) && /\.node$|^[^.]*updater$/i.test(request)) {
        note(`BLOCKED native module ${request}`);
        throw new Error("The updater is disabled in the test client");
    }
    return load.call(this, request, ...rest);
};

note("guard active");
require(process.env.TESTENV_PATCHER);
