/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { join } from "node:path";

import { app, BrowserWindow, dialog, Notification, session, shell } from "electron";

import { createOverlay } from "../../phoenix/overlay/index.ts";

// Electron reads .asar files as folders, but this app has to replace Discord's app.asar as a file.
(process as any).noAsar = true;
// Keeps this app's own browser data next to its other files.
app.setPath("userData", join(process.env.VENCORD_FORK_HOME ?? join(process.env.LOCALAPPDATA!, "N3kCordManager"), "window"));
process.env.VENCORD_FORK_RES ??= app.isPackaged ? join(process.resourcesPath, "stage") : join(import.meta.dirname, "../../../release/stage");

let window: BrowserWindow | undefined;
let open: (() => Promise<void>) | undefined;

async function start() {
    // Loaded late because its paths depend on VENCORD_FORK_RES.
    const { startManager } = await import("../manager/server.ts");
    const { useOverlay } = await import("../lib/phoenix.ts");
    useOverlay(createOverlay(join(import.meta.dirname, "overlay")));
    const manager = await startManager(0, {
        pickFolder: async title => (await dialog.showOpenDialog(window!, { title, properties: ["openDirectory"] })).filePaths[0] ?? null,
        openFolder: async path => void await shell.openPath(path),
        notify: (title, body) => new Notification({ title, body }).show()
    });
    const { origin } = new URL(manager.url);
    app.on("will-quit", manager.close);
    // Phoenix talks to Discord through this app, so closing the window must not end it while Phoenix is open.
    app.on("window-all-closed", () => {
        const quitWhenDone = () => {
            if (window) return;
            if (manager.isPhoenixRunning()) setTimeout(quitWhenDone, 2000);
            else app.quit();
        };
        quitWhenDone();
    });

    session.defaultSession.setPermissionRequestHandler((_contents, _permission, allow) => allow(false));
    open = async () => {
        window = new BrowserWindow({ width: 1180, height: 780, minWidth: 720, minHeight: 480, title: "N3kCord Manager", autoHideMenuBar: true, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
        window.on("closed", () => { window = undefined; });
        window.webContents.setWindowOpenHandler(({ url }) => {
            if (url.startsWith("https://")) shell.openExternal(url);
            return { action: "deny" };
        });
        window.webContents.on("will-navigate", (event, url) => { if (new URL(url).origin !== origin) event.preventDefault(); });
        await window.loadURL(manager.url);
    };
    await open();
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
    app.on("second-instance", () => {
        if (!window) return void open?.();
        window.restore();
        window.focus();
    });
    app.whenReady().then(start).catch(e => {
        dialog.showErrorBox("N3kCord Manager could not start", String(e?.message ?? e));
        app.exit(1);
    });
}
