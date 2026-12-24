/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { ChildProcess } from "node:child_process";
import { join } from "node:path";
import type { Interface } from "node:readline";

import { BrowserWindow, screen } from "electron";

import type { OverlayItem } from "../engine/types.ts";
import type { KeyedItem, Point } from "./items.ts";

/** Where Phoenix's window is, in pixels of the screen. The launcher prints one of these for each change. */
export interface Place { x: number; y: number; width: number; height: number; visible: boolean; foreground: boolean; }
export type Overlay = ReturnType<typeof createOverlay>;

const MOUSE_MS = 16;
/** Where Windows puts minimised windows too. */
const OUTSIDE = -32_000;
/** The cat makes ten steps a second. */
const CAT_MS = 100;

/**
 * A window that plugins can show things in, over Phoenix's. It cannot be clicked or focused. The launcher moves, orders
 * and hides it, as only Windows' own functions can put it between Phoenix and the windows in front of Phoenix.
 * `dir` has the files that `buildOverlay` makes.
 */
export function createOverlay(dir: string) {
    const items = new Map<string, KeyedItem>();
    let window: BrowserWindow | null = null;
    let isLoaded = false;
    let hold: ((handle: bigint) => void) | null = null;
    let isVisible = false;
    let timer: NodeJS.Timeout | undefined, interval = 0;
    let pointer: Point | null = null;

    function open() {
        // `type` keeps it out of Alt+Tab, `focusable` out of the taskbar
        const opened = window = new BrowserWindow({
            x: OUTSIDE, y: OUTSIDE, width: 1, height: 1, show: false, frame: false, transparent: true, focusable: false, hasShadow: false, skipTaskbar: true, type: "toolbar",
            minimizable: false, maximizable: false, fullscreenable: false, title: "N3kCord overlay",
            webPreferences: { preload: join(dir, "page.cjs"), sandbox: true, contextIsolation: true, nodeIntegration: false, partition: "overlay" }
        });
        opened.setIgnoreMouseEvents(true);
        opened.webContents.session.setPermissionRequestHandler((_contents, _permission, allow) => allow(false));
        opened.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
        opened.webContents.on("will-navigate", event => event.preventDefault());
        opened.webContents.on("render-process-gone", () => opened.destroy());
        opened.webContents.on("did-finish-load", () => {
            isLoaded = true;
            // Chromium draws nothing in a window that it did not show itself. Nobody sees it there
            opened.showInactive();
            update();
        });
        opened.on("closed", () => {
            if (window !== opened) return;
            window = null;
            isLoaded = false;
            clearInterval(timer);
            interval = 0;
            hold?.(0n);
        });
        opened.loadFile(join(dir, "page.html")).catch(() => { });
    }

    function sendPointer() {
        const { x, y } = screen.getCursorScreenPoint(), bounds = window!.getContentBounds();
        const point = { x: x - bounds.x, y: y - bounds.y };
        const next = point.x >= 0 && point.y >= 0 && point.x < bounds.width && point.y < bounds.height ? point : null;
        if (next?.x === pointer?.x && next?.y === pointer?.y) return;
        pointer = next;
        window!.webContents.send("pointer", next);
    }

    function followPointer() {
        const all = isLoaded && isVisible ? [...items.values()] : [];
        const needed = all.some(({ place }) => place === "mouse") ? MOUSE_MS : all.some(({ animate }) => animate) ? CAT_MS : 0;
        if (needed === interval) return;
        clearInterval(timer);
        interval = needed;
        if (needed) timer = setInterval(sendPointer, needed);
    }

    function update() {
        if (!hold) return;
        if (!window && items.size) open();
        if (!window || !isLoaded) return;
        window.webContents.send("items", [...items.values()]);
        hold(items.size ? window.getNativeWindowHandle().readBigUInt64LE() : 0n);
        followPointer();
    }

    return {
        show(plugin: string, item: OverlayItem) {
            const key = JSON.stringify([plugin, item.id]);
            items.set(key, { ...item, key });
            update();
        },
        hide(plugin: string, id: string) {
            if (items.delete(JSON.stringify([plugin, id]))) update();
        },
        clear(plugin: string) {
            const before = items.size;
            for (const key of items.keys()) if (JSON.parse(key)[0] === plugin) items.delete(key);
            if (items.size !== before) update();
        },
        /** Opens with the first item and closes with Phoenix. `lines` is what the launcher prints after the process id. */
        follow(launcher: ChildProcess, lines: Interface) {
            const input = launcher.stdin!;
            // It can end between two of its lines
            input.on("error", () => { });
            const own = hold = handle => { input.write(`${handle}\n`); };
            lines.on("line", line => {
                const { visible }: Place = JSON.parse(line);
                if (hold !== own || visible === isVisible) return;
                isVisible = visible;
                followPointer();
            });
            launcher.once("exit", () => {
                if (hold !== own) return;
                hold = null;
                isVisible = false;
                window?.destroy();
            });
            update();
        }
    };
}
