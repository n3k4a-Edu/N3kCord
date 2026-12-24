/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";

export default definePhoenixPlugin({
    name: "oneko",
    description: "cat follow mouse (real). The cat is drawn for N3kCord and looks a little different from the original one, and it stays inside Discord's window",
    authors: ["n3k4a-Edu", "Ven", "adryd"],
    vencord: "oneko",
    start: context => context.overlay.show({ id: "cat", place: "window", animate: "oneko" })
});
