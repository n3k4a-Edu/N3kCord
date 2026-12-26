/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { window } from "./shared/window.ts";

export default definePhoenixPlugin({
    name: "MessageClickActions",
    description: "Double click a message to reply to it, or to edit it if it is yours. It presses the button in the bar over the message, so it needs Discord in English. Vencord can also delete with a click, which is not here. Not seen in Phoenix's main window yet",
    authors: ["n3k4a-Edu", "Ven"],
    vencord: "MessageClickActions",
    start: context => window.start(context, "clicks"),
    stop: window.stop
});
