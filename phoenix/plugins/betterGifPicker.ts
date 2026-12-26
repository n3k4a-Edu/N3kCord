/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin, type Settings } from "../engine/types.ts";
import { window } from "./shared/window.ts";

const settings = {
    favorites: { type: "string", description: "What the category is called in the language of your Discord", default: "Favorites" }
} satisfies Settings;

const update = ({ settings: { favorites } }: Context<typeof settings>) => window.set("gifs", favorites.trim());

// It presses the button for you, as soon as the picker's search field is typed in
export default definePhoenixPlugin({
    name: "BetterGifPicker",
    description: "Opens your favourites when you open the GIF picker. Not seen in Phoenix's main window yet",
    authors: ["n3k4a-Edu", "Samwich"],
    vencord: "BetterGifPicker",
    settings,

    start(context) {
        window.start(context, "gifs");
        update(context);
    },
    stop: window.stop,
    onSettingsChange: update
});
