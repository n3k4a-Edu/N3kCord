/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { window } from "./shared/window.ts";

export default definePhoenixPlugin({
    name: "NoMaskedUrlPaste",
    description: "Pasting a link while text is selected replaces the text, and does not make it a link with that text. It takes Ctrl+V only while text is selected in Phoenix and a link is in the clipboard, which it checks on this computer. Not seen in Phoenix's main window yet",
    authors: ["n3k4a-Edu", "CatNoir"],
    vencord: "NoMaskedUrlPaste",
    start: context => window.start(context, "paste"),
    stop: window.stop
});
