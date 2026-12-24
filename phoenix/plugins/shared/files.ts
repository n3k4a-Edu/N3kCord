/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { Context } from "../../engine/types.ts";
import { idToTime, refusalOf } from "../_shared.ts";
import { withForwards } from "./messages.ts";
import { system } from "./system.ts";

/** The files of a message and of what it forwards. */
export const filesIn = (message: any): any[] => withForwards(message).flatMap(part => part.attachments ?? []);

/** How many files a message has, for when there is no such one. */
export const countOf = (files: unknown[]) => `This message has ${files.length} file${files.length > 1 ? "s" : ""}.`;

export const isVoiceMessage = (file: any) => typeof file.waveform === "string";

/** Puts a file into the Downloads folder. Returns the name it got there. */
export function save(file: any, messageId: string) {
    const name = isVoiceMessage(file) ? `voice-message-${new Date(idToTime(messageId)).toISOString().slice(0, 10)}.ogg` : file.filename;
    return system.download(file.url, name);
}

/** Uploads a file like the client does. Returns the name by which a message can have it, or why Discord refused. */
export async function uploadFile(context: Context<any>, channelId: string, filename: string, data: Uint8Array): Promise<{ name: string; } | { problem: string; }> {
    const reply = await context.rest("POST", `/channels/${channelId}/attachments`, { files: [{ filename, file_size: data.length, id: "0", is_clip: false }] });
    const problem = refusalOf(reply);
    if (problem) return { problem };
    const { upload_url, upload_filename } = reply.body.attachments[0];
    const { ok, status } = await fetch(upload_url, { method: "PUT", body: data as BodyInit, headers: { "Content-Type": "application/octet-stream" }, signal: AbortSignal.timeout(60_000) });
    return ok ? { name: upload_filename } : { problem: `The file could not be uploaded (error ${status}).` };
}
