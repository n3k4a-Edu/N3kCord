/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";

// It has to come after the plugins that show who is typing in another way, as they need the event.
export default definePhoenixPlugin({
    name: "NoTypingAnimation",
    description: "Disables the CPU-intensive typing dots animation. Without TypingTweaks nothing else says who is typing, because the dots can only be hidden together with the names",
    authors: ["n3k4a-Edu", "AutumnVN"],
    vencord: "NoTypingAnimation",
    dispatches: ["TYPING_START"],
    onDispatch: () => false
});
