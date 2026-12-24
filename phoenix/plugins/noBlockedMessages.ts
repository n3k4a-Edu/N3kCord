/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { perAccount } from "./_shared.ts";

const BLOCKED = 2;

const stateOf = perAccount(() => ({ blocked: new Set<string>(), ignored: new Set<string>() }));

export default definePhoenixPlugin({
    name: "NoBlockedMessages",
    description: "Completely ignores new messages from blocked users. Older ones stay collapsed as Discord shows them. Restart Discord after switching it on",
    authors: ["rushii", "Samu", "jamesbt365"],
    vencord: "NoBlockedMessages",
    settings: {
        applyToIgnoredUsers: { type: "boolean", description: "Additionally apply to 'ignored' users", default: true }
    },
    dispatches: ["READY", "RELATIONSHIP_ADD", "RELATIONSHIP_UPDATE", "RELATIONSHIP_REMOVE", "MESSAGE_CREATE"],

    onDispatch({ t, d }, context) {
        const { blocked, ignored } = stateOf(context);
        const read = ({ id, type, user_ignored }: any) => {
            if (type !== undefined) blocked[type === BLOCKED ? "add" : "delete"](String(id));
            if (user_ignored !== undefined) ignored[user_ignored ? "add" : "delete"](String(id));
        };

        if (t === "MESSAGE_CREATE") {
            const author = String(d.author?.id);
            if (blocked.has(author) || context.settings.applyToIgnoredUsers && ignored.has(author)) return false;
        }
        else if (t === "READY") {
            blocked.clear();
            ignored.clear();
            d.relationships?.forEach(read);
        }
        else if (t === "RELATIONSHIP_REMOVE") {
            blocked.delete(String(d.id));
            ignored.delete(String(d.id));
        }
        else read(d);
    }
});
