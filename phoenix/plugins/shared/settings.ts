/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { BYTES, fieldAt, writeFields } from "../../engine/proto.ts";
import type { Context, RestRequest } from "../../engine/types.ts";

// Discord does not publish the numbers of the fields, so whoever writes one should check first that it looks as expected.
/** The part with the online status, in which SHOW_CURRENT_GAME is a message that has the boolean as its field 1. */
export const STATUS = 11, SHOW_CURRENT_GAME = 3;
/**
 * The part with the volume of other people. In it USER_AUDIO and STREAM_AUDIO are lists of messages, each with the user's id
 * (field 1, 8 bytes) and a message (field 2) whose AUDIO_VOLUME is a 4 byte float.
 */
export const AUDIO = 16, USER_AUDIO = 1, STREAM_AUDIO = 2, AUDIO_VOLUME = 2;

/** The request by which the client saves account settings. `body.settings` has the parts that changed. */
export const SETTINGS_PATCH = /^PATCH \/users\/@me\/settings-proto\/1$/;

export const settingsOf = ({ body }: RestRequest) => typeof body?.settings === "string" ? Buffer.from(body.settings, "base64") : null;

/** Saves one part of the account settings, as the client does. Discord then tells the client. `part` has to be the whole part. */
export const savePart = (context: Context<any>, no: number, part: Buffer) =>
    context.rest("PATCH", "/users/@me/settings-proto/1", { settings: writeFields([{ no, type: BYTES, value: part }]).toString("base64") });

/** Shows the client one part of the account settings that Discord does not have. */
export const showPart = (context: Context<any>, no: number, part: Buffer) =>
    context.dispatch("USER_SETTINGS_PROTO_UPDATE", { settings: { type: 1, proto: writeFields([{ no, type: BYTES, value: part }]).toString("base64") }, partial: true });

/** One part of the account settings as Discord has it, or null when it is not known. Needs `needsCache`. */
export function partOf({ cache }: Context<any>, no: number) {
    if (!cache.settings) return null;
    return fieldAt(cache.settings, no) ?? Buffer.alloc(0);
}
