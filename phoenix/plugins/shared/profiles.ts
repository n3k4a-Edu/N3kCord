/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { Context, RestResponse } from "../../engine/types.ts";

/** What the client asks for when the user opens someone's profile. */
export const PROFILE = /^GET \/users\/\d+\/profile$/;

/** Adds a line to the About Me of a profile. Leaves bots and the user's own profile alone, as the profile editor uses that. */
export function addBioLine({ body, status }: RestResponse, { selfId }: Context<any>, line: string) {
    if (status !== 200 || selfId === null || !body?.user || body.user.bot || String(body.user.id) === selfId) return;
    const add = (profile: any) => { profile.bio = [profile.bio, line].filter(Boolean).join("\n"); };
    if (body.user_profile) add(body.user_profile);
    // An empty one means that the other is shown
    if (body.guild_member_profile?.bio) add(body.guild_member_profile);
}
