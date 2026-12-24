/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin } from "../engine/types.ts";
import { refusalOf } from "./_shared.ts";

const ROUTE = "/users/@me/invites";

const expiryOf = (invite: any) => `Expires: <t:${Math.round(Date.parse(invite.expires_at) / 1000)}:R>`;

/** Asks Discord once and makes the answer from what it said. */
async function ask(context: Context, method: string, body: unknown, answer: (result: any) => string) {
    const reply = await context.rest(method, ROUTE, body);
    return refusalOf(reply) ?? answer(reply.body);
}

export default definePhoenixPlugin({
    name: "FriendInvites",
    description: "Create and manage friend invite links with .createfriendinvite, .friendinvites and .revokefriendinvites. Only you see the links",
    authors: ["n3k4a-Edu", "afn", "Dziurwa"],
    vencord: "FriendInvites",

    commands: [
        {
            name: "createfriendinvite",
            description: "Generates a friend invite link.",
            run: (_args, context) => ask(context, "POST", {}, invite => `discord.gg/${invite.code} \xb7 ${expiryOf(invite)} \xb7 Max uses: \`${invite.max_uses}\``)
        },
        {
            name: "friendinvites",
            description: "View a list of all generated friend invites.",
            run: (_args, context) => ask(context, "GET", undefined, invites =>
                invites.map((invite: any) => `_discord.gg/${invite.code}_ \xb7 ${expiryOf(invite)} \xb7 Times used: \`${invite.uses}/${invite.max_uses}\``).join("\n") || "You have no active friend invites!")
        },
        {
            name: "revokefriendinvites",
            description: "Revokes all generated friend invites.",
            run: (_args, context) => ask(context, "DELETE", undefined, () => "All friend invites have been revoked.")
        }
    ]
});
