/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { outgoingMessage } from "./shared/messages.ts";

const CHARACTERS = "0123456789bdfhjkmnpqrstvwxz";
const IS_VOICE_MESSAGE = 1 << 13;

interface Options { method: string; randomisedLength: number; consistent: string; }

function anonymise(original: string, { method, randomisedLength, consistent }: Options) {
    // The prefix is what makes Discord hide the file as a spoiler.
    const [, spoiler, name] = /^(SPOILER_)?(.*)$/s.exec(original)!;
    const start = /\.tar\.\w+$/.exec(name)?.index ?? name.lastIndexOf(".");
    const extension = start === -1 ? "" : name.slice(start);
    const replacement = method === "consistent" ? consistent
        : method === "timestamp" ? Date.now()
            : Array.from({ length: randomisedLength }, () => CHARACTERS[Math.floor(Math.random() * CHARACTERS.length)]).join("");
    return `${spoiler ?? ""}${replacement}${extension}`;
}

export default definePhoenixPlugin({
    name: "AnonymiseFileNames",
    description: "Anonymise uploaded file names",
    authors: ["fawn"],
    vencord: "AnonymiseFileNames",
    settings: {
        method: {
            type: "select", description: "Anonymising method", default: "random",
            options: [
                { label: "Random Characters", value: "random" },
                { label: "Consistent", value: "consistent" },
                { label: "Timestamp", value: "timestamp" }
            ]
        },
        randomisedLength: { type: "number", description: "Random characters length", default: 7, min: 1, max: 100 },
        consistent: { type: "string", description: "Consistent filename", default: "image" }
    },
    // The name is sent twice: when the upload is announced and in the message itself.
    requests: /^(?:POST \/channels\/\d+\/(?:attachments|messages|threads)|PATCH \/channels\/\d+\/messages\/\d+)$/,

    onRequest(request, context) {
        const body = outgoingMessage(request);
        if (!body || body.flags & IS_VOICE_MESSAGE) return;
        const files = request.route.endsWith("/attachments") ? body.files : body.attachments?.filter((file: any) => file.uploaded_filename);
        for (const file of files ?? []) {
            if (typeof file.filename !== "string") continue;
            file.filename = anonymise(file.filename, context.settings);
            if (!file.is_clip) delete file.title;
        }
    }
});
