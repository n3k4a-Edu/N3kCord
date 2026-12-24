/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { covers } from "./shared/messages.ts";

const IS_SPOILER = 1 << 3;
const THREADS = [10, 11, 12];
const THUMBNAIL = 11;
const MEDIA_GALLERY = 12;

// Ids are the same for every account, and REST responses do not say which account they are for.
/** NSFW channels and the category each is in. */
const nsfwChannels = new Map<string, string | null>();
/** Threads and the channel each is in. A thread has no NSFW mark of its own. */
const threads = new Map<string, string>();

const toId = (id: unknown) => id == null ? null : String(id);

function forEachObject(value: any, run: (object: any) => void) {
    if (value === null || typeof value !== "object" || ArrayBuffer.isView(value)) return;
    if (!Array.isArray(value)) run(value);
    for (const child of Object.values(value)) forEachObject(child, run);
}

function learn(object: any) {
    // A server and its first channel can share an id, but only channels have a type
    const id = toId(object.id);
    if (id === null || typeof object.type !== "number") return;
    const parent = toId(object.parent_id);

    if (THREADS.includes(object.type) && parent !== null) threads.set(id, parent);
    else if (object.nsfw === true) nsfwChannels.set(id, parent);
    // Only a whole channel has a position, and it may leave out a mark that is off
    else if ("nsfw" in object || "position" in object) nsfwChannels.delete(id);
}

function shouldCover(channel: string, ignoredChannels: string) {
    const threadParent = threads.get(channel);
    const category = nsfwChannels.get(threadParent ?? channel);
    if (category === undefined) return false;
    const ignored = ignoredChannels.split(/\D+/);
    return !ignored.includes(channel) && !ignored.includes(threadParent ?? category ?? channel);
}

/** Marks the media of a message as spoilers, with what it forwards and its media galleries. */
function cover(object: any) {
    if (Array.isArray(object.attachments)) {
        for (const attachment of object.attachments) {
            // Only pictures and videos have a width. Vencord does not blur other files either
            if (typeof attachment?.width === "number") attachment.flags |= IS_SPOILER;
        }
    }
    if (object.type === THUMBNAIL && object.media) object.spoiler = true;
    if (object.type === MEDIA_GALLERY && Array.isArray(object.items)) {
        for (const item of object.items) {
            if (item) item.spoiler = true;
        }
    }
}

function coverMessages(body: any, ignoredChannels: string) {
    // Search results list their threads after their messages, so everything is learned first
    forEachObject(body, learn);
    forEachObject(body, object => {
        const channel = toId(object.channel_id);
        if (object.attachments && channel !== null && shouldCover(channel, ignoredChannels)) forEachObject(object, cover);
    });
}

// Vencord blurs with CSS until you hover. Here the media is marked as a spoiler on its way to the client, so Discord's
// own cover hides it until you click.
export default definePhoenixPlugin({
    name: "BlurNSFW",
    description: "Covers pictures and videos in NSFW channels until you click them. Restart Discord after switching it on",
    authors: ["n3k4a-Edu", "Ven"],
    vencord: "BlurNSFW",
    settings: {
        ignoredChannels: {
            type: "string",
            description: "Ids of channels or categories to leave uncovered, separated by a space or comma",
            default: ""
        }
    },
    dispatches: [
        // Which channels are NSFW, and which channel a thread is in
        "READY", "GUILD_CREATE", "CHANNEL_CREATE", "CHANNEL_UPDATE", "THREAD_CREATE", "THREAD_UPDATE", "THREAD_LIST_SYNC",
        "MESSAGE_CREATE", "MESSAGE_UPDATE"
    ],
    // Messages, pins and search results, a single channel or its threads, and the mentions in the inbox
    responses: /^((GET|POST|PATCH) \/(channels|guilds)\/\d+\/messages(\/.+)?|GET \/channels\/\d+(\/pins|\/threads\/.+)?|GET \/users\/@me\/mentions)$/,

    start: context => void covers.set(context, message => coverMessages(message, context.settings.ignoredChannels)),
    stop: context => void covers.delete(context),

    onDispatch({ t, d }, { settings }) {
        if (t?.startsWith("MESSAGE_")) coverMessages(d, settings.ignoredChannels);
        else forEachObject(d, learn);
    },

    onResponse({ body }, { settings }) {
        coverMessages(body, settings.ignoredChannels);
    }
});
