/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin } from "../engine/types.ts";
import { inTime, LOOKUP_MS } from "./_shared.ts";
import { lookups } from "./shared/lookups.ts";
import { covers } from "./shared/messages.ts";

const IS_SPOILER = 1 << 3;
const THREADS = [10, 11, 12];
/** They are never NSFW, and have neither a mark nor a position. */
const DIRECT = [1, 3];
const THUMBNAIL = 11;
const MEDIA_GALLERY = 12;

// Ids are the same for every account, and REST responses do not say which account they are for.
/** NSFW channels and the category each is in. Also those that Discord did not tell about when asked, to be safe. */
const nsfwChannels = new Map<string, string | null>();
/** Threads and the channel each is in. A thread has no NSFW mark of its own. */
const threads = new Map<string, string>();
/** Every channel and thread that Discord told about. It leaves some out of the servers in READY. */
const seen = new Set<string>();

const toId = (id: unknown) => id == null ? null : String(id);

function forEachObject(value: any, run: (object: any) => void) {
    if (value === null || typeof value !== "object" || ArrayBuffer.isView(value)) return;
    if (!Array.isArray(value)) run(value);
    for (const child of Object.values(value)) forEachObject(child, run);
}

function learn(object: any) {
    // A server and its first channel can share an id, but only channels have a type
    const id = toId(object.id);
    // A message has a type and can have a position, and the first one of a thread has its id
    if (id === null || typeof object.type !== "number" || "channel_id" in object) return;
    const parent = toId(object.parent_id);

    if (THREADS.includes(object.type) && parent !== null) threads.set(id, parent);
    else if (object.nsfw === true) nsfwChannels.set(id, parent);
    // Only a whole channel has a position, and it may leave out a mark that is off
    else if ("nsfw" in object || "position" in object || DIRECT.includes(object.type)) nsfwChannels.delete(id);
    else return;
    seen.add(id);
}

const channels = lookups<true>(async (id, context, refused) => {
    const reply = await context.rest("GET", `/channels/${id}`);
    if (reply.status === 200) learn(reply.body);
    else refused(reply);
    // One that N3kCord held back never got to Discord. Any other is not asked again
    return seen.has(id) || (reply.body?.n3kcord ? undefined : null);
});

/** The channel, or the one that a thread is in, if Discord did not tell about it. */
const unseenOf = (channel: string) => [channel, threads.get(channel)].find(id => id !== undefined && !seen.has(id));

async function lookUp(channel: string, context: Context<any>) {
    let id: string | undefined;
    while ((id = unseenOf(channel)) && await channels.find(id, context));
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

/** Whether there can be anything to cover. */
function hasMedia(body: any) {
    let found = false;
    forEachObject(body, ({ attachments, components }) => { found ||= attachments?.length > 0 || components?.length > 0; });
    return found;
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
    automatic: "Looks up channels you open that Discord left out when it started",
    settings: {
        ignoredChannels: {
            type: "string",
            description: "Ids of channels or categories to leave uncovered, separated by a space or comma",
            default: ""
        }
    },
    dispatches: [
        // Which channels are NSFW, and which channel a thread is in
        "READY", "READY_SUPPLEMENTAL", "GUILD_CREATE", "CHANNEL_CREATE", "CHANNEL_UPDATE", "THREAD_CREATE", "THREAD_UPDATE", "THREAD_LIST_SYNC",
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

    onResponse({ method, route, status, body }, context) {
        const { ignoredChannels } = context.settings, [, channel] = /^\/channels\/(\d+)\/messages$/.exec(route) ?? [];
        if (method !== "GET" || status !== 200 || !channel || !unseenOf(channel) || !hasMedia(body)) return coverMessages(body, ignoredChannels);
        return inTime(context, LOOKUP_MS, lookUp(channel, context), undefined).then(() => {
            const unseen = unseenOf(channel);
            if (unseen) nsfwChannels.set(unseen, null);
            coverMessages(body, ignoredChannels);
        });
    }
});
