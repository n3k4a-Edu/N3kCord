/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ipcRenderer } from "electron";

import type { OverlayItem } from "../engine/types.ts";
import { startCat } from "./cat.ts";
import type { KeyedItem, Point } from "./items.ts";

// This draws the page. It runs beside the page as its preload script, so the page itself needs no scripts at all.
const places = new Map<OverlayItem["place"], HTMLElement>();
const shown = new Map<string, { item: string; element: HTMLElement; remove(): void; }>();
let pointer: Point | null = null;

function draw(item: KeyedItem) {
    const place = places.get(item.place) ?? places.get("top-right")!;
    const element = document.createElement("div");
    element.className = "item";
    element.dir = "auto";
    if (item.opacity !== undefined) element.style.setProperty("--opacity", String(item.opacity));
    // Nothing is loaded from elsewhere, which the page's policy also forbids
    if (item.image && /^(?:data:image\/|[\w-]+\.(?:gif|png|svg|webp)$)/.test(item.image)) {
        const image = document.createElement("img");
        image.src = item.image;
        element.append(image);
    }
    if (item.text) {
        const text = document.createElement("span");
        text.textContent = item.text;
        element.append(text);
    }
    if (element.hasChildNodes()) place.append(element);
    if (item.animate !== "oneko") return { element, remove: () => element.remove() };

    const layer = document.createElement("div");
    layer.className = "layer";
    layer.style.opacity = String(item.opacity ?? 1);
    document.body.append(layer);
    const stop = startCat(layer, () => pointer);
    return { element, remove() { stop(); layer.remove(); element.remove(); } };
}

function update(items: KeyedItem[]) {
    const keys = new Set(items.map(item => item.key));
    for (const [key, { remove }] of shown) {
        if (keys.has(key)) continue;
        remove();
        shown.delete(key);
    }
    for (const item of items) {
        const before = shown.get(item.key), text = JSON.stringify(item);
        if (before?.item === text) continue;
        const after = draw(item);
        // Keeps its position in the stack
        if (before?.element.parentNode && before.element.parentNode === after.element.parentNode) {
            before.element.replaceWith(after.element);
            after.element.classList.add("changed");
        }
        before?.remove();
        shown.set(item.key, { item: text, ...after });
    }
}

function follow(point: Point | null) {
    pointer = point;
    const place = places.get("mouse")!;
    place.hidden = !point;
    if (!point) return;
    // On the other side of the pointer where it would not fit
    const { offsetWidth, offsetHeight } = place, gap = 16;
    const x = point.x + gap + offsetWidth > innerWidth ? point.x - gap - offsetWidth : point.x + gap;
    const y = point.y + gap + offsetHeight > innerHeight ? point.y - gap - offsetHeight : point.y + gap;
    place.style.transform = `translate(${Math.max(0, x)}px, ${Math.max(0, y)}px)`;
}

document.addEventListener("DOMContentLoaded", () => {
    for (const element of document.querySelectorAll<HTMLElement>("[data-place]")) places.set(element.dataset.place as OverlayItem["place"], element);
    ipcRenderer.on("items", (_event, items: KeyedItem[]) => update(items));
    ipcRenderer.on("pointer", (_event, point: Point | null) => follow(point));
});
