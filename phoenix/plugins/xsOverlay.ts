/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import dgram from "node:dgram";

import type { Item } from "../engine/cache.ts";
import { type Context, definePhoenixPlugin, type Settings } from "../engine/types.ts";
import { perAccount } from "./_shared.ts";
import { isMuted, notificationSettings } from "./shared/notifications.ts";
import { avatarUrl } from "./shared/overlay.ts";
import { hexOf } from "./shared/roles.ts";
import { remember } from "./shared/state.ts";
import { loadFile } from "./shared/system.ts";

const DM = 1, GROUP_DM = 3, THREADS = [10, 11, 12];
const BLOCKED = 2;
const SUPPRESS_NOTIFICATIONS = 1 << 12;
/** Values of message_notifications. */
const ALL_MESSAGES = 0, NO_MESSAGES = 2, INHERIT = 3;

const UDP_PORT = 42069;
const CONNECT_TIMEOUT_MS = 3000;
const MAX_AVATAR_BYTES = 1_000_000;

const settings = {
    webSocketPort: { type: "number", description: "Websocket port", default: 42070, min: 1, max: 65535 },
    preferUDP: { type: "boolean", description: "Enable if you use an older build of XSOverlay unable to connect through websockets", default: false },
    botNotifications: { type: "boolean", description: "Allow bot notifications", default: false },
    serverNotifications: { type: "boolean", description: "Allow server notifications", default: true },
    dmNotifications: { type: "boolean", description: "Allow Direct Message notifications", default: true },
    groupDmNotifications: { type: "boolean", description: "Allow Group DM notifications", default: true },
    callNotifications: { type: "boolean", description: "Allow call notifications", default: true },
    pingColor: { type: "string", description: "User mention color", default: "#7289da" },
    channelPingColor: { type: "string", description: "Channel mention color", default: "#8a2be2" },
    soundPath: { type: "string", description: "Notification sound (default/warning/error)", default: "default" },
    timeout: { type: "number", description: "Notification duration (secs)", default: 3, min: 0 },
    lengthBasedTimeout: { type: "boolean", description: "Extend duration with message length", default: true },
    opacity: { type: "number", description: "Notif opacity, from 0 to 1", default: 1, min: 0, max: 1 },
    volume: { type: "number", description: "Volume, from 0 to 1", default: 0.2, min: 0, max: 1 }
} satisfies Settings;
type OverlayContext = Context<typeof settings>;

const notifications = notificationSettings();
const accounts = perAccount(() => ({
    status: "",
    /** Channels with a call that was already shown. */
    ringing: new Set<string>(),
    avatars: new Map<string, string>(),
    socket: null as Promise<WebSocket> | null,
    isReachable: true
}));

/** Whether Discord would show a notification for a message, as far as that depends on settings. */
function shouldNotify(message: any, channel: Item, context: OverlayContext) {
    const { cache, selfId } = context, { author } = message, relationship = cache.relationships.get(String(author.id));
    if (String(author.id) === selfId || author.bot && !context.settings.botNotifications) return false;
    if (relationship?.type === BLOCKED || relationship?.user_ignored || message.flags & SUPPRESS_NOTIFICATIONS) return false;
    if (accounts(context).status === "dnd" || channel.is_message_request || channel.is_spam) return false;

    const guildId: string | null = channel.guild_id, isThread = THREADS.includes(channel.type), entry = notifications.entryOf(context, guildId);
    const parent = isThread ? cache.channels.get(channel.parent_id) : undefined;
    // From the channel up to its category
    const overrides = [channel.id, channel.parent_id, parent?.parent_id].map(id => id && notifications.overrideOf(context, guildId, id));
    if ([entry, ...overrides].some(isMuted)) return false;
    if (guildId === null) return true;

    const level = [...overrides, entry].find(item => (item?.message_notifications ?? INHERIT) !== INHERIT)?.message_notifications
        ?? cache.guilds.get(guildId)?.default_message_notifications;
    if (level === NO_MESSAGES) return false;
    // The client only follows threads that the user joined
    if (level === ALL_MESSAGES && (!isThread || channel.member)) return true;
    const own = cache.member(guildId, selfId!)?.roles ?? [];
    return message.mentions?.some((user: any) => String(user.id) === selfId)
        || message.mention_everyone && !entry?.suppress_everyone
        || message.mention_roles?.some((id: unknown) => own.includes(String(id))) && !entry?.suppress_roles;
}

function isAllowed({ type }: Item, { dmNotifications, groupDmNotifications, serverNotifications }: OverlayContext["settings"]) {
    return type === DM ? dmNotifications : type === GROUP_DM ? groupDmNotifications : serverNotifications;
}

/** Text from others, in which XSOverlay must find no formatting. Discord's own mentions and emojis stay. */
const plain = (text: string) => text.replace(/(?!<@[!&]?\d{15,20}>|<#\d{15,20}>|<a?:\w+:\d+>)</g, "<\u200b");

/** The names of a private channel. */
const nameOf = ({ name, recipient_ids }: Item, { cache }: OverlayContext): string =>
    plain(name?.trim() || (recipient_ids ?? []).map((id: string) => cache.users.get(id)?.username).filter(Boolean).join(", ") || "Someone");

function describe(message: any, channel: Item, context: OverlayContext) {
    const { cache, settings: { pingColor, channelPingColor } } = context, guild = cache.guilds.get(channel.guild_id), name = plain(message.author.username);
    const colored = (color: string, text: string) => `<b><color=#${color.replaceAll("#", "").trim()}>${plain(text)}</color></b>`;
    let title = name;
    if (guild) title = `${name} (${plain(`${guild.name}, #${channel.name}`)})`;
    else if (channel.type === GROUP_DM) title = `${name} (${nameOf(channel, context)})`;
    if (message.referenced_message) title += " (reply)";

    let content = plain(message.content ?? "");
    if (message.embeds?.length) content = content ? `${content} [embed]` : "sent message embed(s)";
    if (message.sticker_items?.length) content = content ? `${content} [sticker]` : "sent a sticker";
    for (const { content_type, filename } of message.attachments ?? []) content += ` [${content_type?.startsWith("image") ? "image" : "attachment"}: ${plain(filename)}]`;
    content = content.trim()
        .replace(/<@!?(\d{15,20})>/g, (_, id) => {
            const user = message.mentions?.find((mentioned: any) => String(mentioned.id) === id) ?? cache.users.get(id);
            return colored(pingColor, `@${user?.username ?? "unknown-user"}`);
        })
        .replace(/<@&(\d{15,20})>/g, (all, id) => {
            const role = guild?.roles.get(id);
            return role ? colored(role.color ? hexOf(role.color) : pingColor, `@${role.name}`) : all;
        })
        .replace(/<a?:(\w+):\d+>/g, ":$1:")
        .replace(/<#(\d{15,20})>/g, (_, id) => colored(channelPingColor, `#${cache.channels.get(id)?.name ?? "unknown"}`));
    return { title, content };
}

/** The picture of a user as base64, or null for one without a picture of their own. */
async function avatarOf({ id, avatar }: any, context: OverlayContext) {
    const { avatars } = accounts(context);
    if (!avatar) return null;
    if (!avatars.has(avatar)) {
        const image = await loadFile(avatarUrl({ id, avatar }, 128), MAX_AVATAR_BYTES).catch(() => null);
        if (!image) return null;
        remember(avatars, avatar, image.toString("base64"), 50);
    }
    return avatars.get(avatar)!;
}

function connect(port: number) {
    const { promise, resolve, reject } = Promise.withResolvers<WebSocket>();
    const socket = new WebSocket(`ws://127.0.0.1:${port}/?client=N3kCord`), timer = setTimeout(() => socket.close(), CONNECT_TIMEOUT_MS);
    socket.addEventListener("open", () => {
        clearTimeout(timer);
        resolve(socket);
    });
    for (const end of ["error", "close"]) {
        socket.addEventListener(end, () => {
            clearTimeout(timer);
            reject(new Error("XSOverlay cannot be reached"));
        });
    }
    return promise;
}

function disconnect(context: OverlayContext) {
    const account = accounts(context);
    account.socket?.then(socket => socket.close(), () => { });
    account.socket = null;
}

async function send(context: OverlayContext, title: string, content: string, icon: string | null = null) {
    const account = accounts(context), { lengthBasedTimeout, timeout, opacity, volume, soundPath, preferUDP, webSocketPort } = context.settings;
    // 0 for up to 100 characters, and 3 for more than 300
    const size = Math.min(Math.max(Math.ceil(content.length / 100), 1), 4) - 1;
    const notification = {
        type: 1,
        timeout: lengthBasedTimeout ? 3 + size : timeout,
        height: 100 + 50 * size,
        opacity, volume, audioPath: soundPath, title, content,
        useBase64Icon: icon !== null,
        icon: icon ?? "default",
        sourceApp: "N3kCord"
    };
    if (preferUDP) {
        const socket = dgram.createSocket("udp4");
        socket.on("error", () => { });
        return socket.send(JSON.stringify({ ...notification, messageType: notification.type }), UDP_PORT, "127.0.0.1", () => socket.close());
    }
    try {
        let socket = await account.socket;
        if (socket?.readyState !== WebSocket.OPEN) socket = await (account.socket = connect(webSocketPort));
        socket!.send(JSON.stringify({ sender: "N3kCord", target: "xsoverlay", command: "SendNotification", jsonData: JSON.stringify(notification), rawData: null }));
        account.isReachable = true;
    } catch {
        account.socket = null;
        if (account.isReachable) context.log("XSOverlay cannot be reached. It has to run on this computer");
        account.isReachable = false;
    }
}

export default definePhoenixPlugin({
    name: "XSOverlay",
    description: "Forwards discord notifications to XSOverlay, for easy viewing in VR. It follows your notification settings, but also shows messages of the channel that you have open",
    authors: ["n3k4a-Edu", "nyako"],
    vencord: "XSOverlay",
    settings,
    needsCache: true,
    dispatches: [...notifications.dispatches, "SESSIONS_REPLACE", "MESSAGE_CREATE", "CALL_CREATE", "CALL_UPDATE", "CALL_DELETE"],

    stop: disconnect,
    onSettingsChange: disconnect,

    onDispatch(frame, context) {
        const { t, d } = frame, account = accounts(context);
        notifications.onDispatch(frame, context);
        switch (t) {
            case "READY":
            case "SESSIONS_REPLACE": {
                const sessions = t === "READY" ? d.sessions : d;
                if (Array.isArray(sessions)) account.status = (sessions.find(({ session_id }) => session_id === "all") ?? sessions.find(({ session_id }) => session_id === context.cache.sessionId))?.status ?? "";
                break;
            }
            case "MESSAGE_CREATE": {
                const channel = context.cache.channels.get(String(d.channel_id));
                if (!channel || !d.author || !isAllowed(channel, context.settings) || !shouldNotify(d, channel, context)) return;
                const { title, content } = describe(d, channel, context);
                if (content) avatarOf(d.author, context).then(icon => send(context, title, content, icon));
                break;
            }
            case "CALL_CREATE":
            case "CALL_UPDATE": {
                const id = String(d.channel_id), channel = context.cache.channels.get(id);
                if (!d.ringing?.some((user: unknown) => String(user) === context.selfId)) return void account.ringing.delete(id);
                if (!channel || account.ringing.has(id) || !context.settings.callNotifications) return;
                account.ringing.add(id);
                send(context, `${nameOf(channel, context)} is calling you...`, "Incoming call");
                break;
            }
            case "CALL_DELETE": account.ringing.delete(String(d.channel_id));
        }
    }
});
