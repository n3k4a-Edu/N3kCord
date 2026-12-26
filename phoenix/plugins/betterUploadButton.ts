/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin, type Settings } from "../engine/types.ts";
import { window } from "./shared/window.ts";

const settings = {
    upload: { type: "string", description: "What the entry is called in the language of your Discord", default: "Upload a File" }
} satisfies Settings;

const update = ({ settings: { upload } }: Context<typeof settings>) => window.set("upload", upload.trim());

export default definePhoenixPlugin({
    name: "BetterUploadButton",
    description: "The plus button beside the message box chooses a file right away. Hold Shift while you click it to get the menu, which Vencord opens with a right click. Not seen in Phoenix's main window yet",
    authors: ["n3k4a-Edu", "fawn", "Ven"],
    vencord: "BetterUploadButton",
    settings,

    start(context) {
        window.start(context, "upload");
        update(context);
    },
    stop: window.stop,
    onSettingsChange: update
});
