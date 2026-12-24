/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { join } from "node:path";

import { app, BrowserWindow, dialog, session, shell } from "electron";

// Electron reads .asar files as folders, but this app has to replace Discord's app.asar as a file.
(process as any).noAsar = true;
// Keeps this app's own browser data next to its other files.
app.setPath("userData", join(process.env.VENCORD_FORK_HOME ?? join(process.env.LOCALAPPDATA!, "VencordManager"), "window"));
process.env.VENCORD_FORK_RES ??= app.isPackaged ? join(process.resourcesPath, "stage") : join(import.meta.dirname, "../../../release/stage");

let window: BrowserWindow | undefined;

async function start() {
    // Loaded late because its paths depend on VENCORD_FORK_RES.
    const { startManager } = await import("../manager/server.ts");
    const manager = await startManager();
    const { origin } = new URL(manager.url);
    app.on("will-quit", manager.close);

    session.defaultSession.setPermissionRequestHandler((_contents, _permission, allow) => allow(false));
    window = new BrowserWindow({ width: 1180, height: 780, minWidth: 720, minHeight: 480, title: "Vencord Manager", autoHideMenuBar: true, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    window.webContents.setWindowOpenHandler(({ url }) => {
        if (url.startsWith("https://")) shell.openExternal(url);
        return { action: "deny" };
    });
    window.webContents.on("will-navigate", (event, url) => { if (new URL(url).origin !== origin) event.preventDefault(); });
    await window.loadURL(manager.url);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
    app.on("second-instance", () => { window?.restore(); window?.focus(); });
    app.on("window-all-closed", () => app.quit());
    app.whenReady().then(start).catch(e => {
        dialog.showErrorBox("Vencord Manager could not start", String(e?.message ?? e));
        app.exit(1);
    });
}
