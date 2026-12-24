/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin } from "../engine/types.ts";
import { perAccount } from "./_shared.ts";

const VOICE = 2;
const GROUP = 3;
const STAGE = 13;
/** Stands for the server of calls that are in none. */
const NO_GUILD = "0";

const message = (description: string, text: string) => ({ type: "string", description, default: text }) as const;

const settings = {
    sayOwnName: {
        type: "boolean",
        description: "Say own name",
        default: false
    },
    latinOnly: {
        type: "boolean",
        description: "Strip non latin characters from names",
        default: false
    },
    joinMessage: message("Join message. Any message can use {{USER}}, {{DISPLAY_NAME}}, {{NICKNAME}} and {{CHANNEL}}, and an empty one is not shown", "{{USER}} joined"),
    leaveMessage: message("Leave message", "{{USER}} left"),
    moveMessage: message("Move message", "{{USER}} moved to {{CHANNEL}}"),
    muteMessage: message("Mute message (only yourself)", "{{USER}} muted"),
    unmuteMessage: message("Unmute message (only yourself)", "{{USER}} unmuted"),
    deafenMessage: message("Deafen message (only yourself)", "{{USER}} deafened"),
    undeafenMessage: message("Undeafen message (only yourself)", "{{USER}} undeafened")
} as const;

type NarratorContext = Context<typeof settings>;
type Kind = "join" | "leave" | "move" | "mute" | "unmute" | "deafen" | "undeafen";
type Change = { kind: Kind; channel: string; };
/** The names a message can mention. All empty for yourself, unless you want your own name. */
interface Names { user: string; displayName: string; nickname: string; }

const NO_NAMES: Names = { user: "", displayName: "", nickname: "" };
const UNKNOWN_NAMES: Names = { user: "Someone", displayName: "Someone", nickname: "Someone" };

/** What one account knows. Vencord asks the client who is where, here that is kept from the gateway. */
const accounts = perAccount(() => ({
    /** The gateway session, which tells this client from the user's other devices. Null before READY. */
    session: null as string | null,
    me: null as { guild: string; channel: string; isMuted: boolean; isDeafened: boolean; } | null,
    /** Voice channels of everyone else by guild and user. A bot can be in one of every guild. */
    others: new Map<string, Map<string, string>>(),
    channels: new Map<string, { name: string; isStage: boolean; }>(),
    users: new Map<string, Names>()
}));
type Account = ReturnType<typeof accounts>;

const toId = (id: unknown) => id == null ? null : String(id);
const list = (value: unknown): any[] => Array.isArray(value) ? value.filter(item => item != null) : [];

function getNames(user: any, nickname?: string | null): Names {
    const displayName = user.global_name ?? user.username ?? "";
    return { user: user.username ?? "", displayName, nickname: nickname ?? displayName };
}

function learnUser(account: Account, user: any) {
    const id = toId(user?.id);
    if (id) account.users.set(id, getNames(user));
}

function learnChannel(account: Account, channel: any) {
    const id = toId(channel.id);
    // Direct messages have no name
    if (id && [VOICE, GROUP, STAGE].includes(channel.type)) {
        account.channels.set(id, { name: channel.name ?? "", isStage: channel.type === STAGE });
    }
    for (const user of list(channel.recipients)) learnUser(account, user);
}

/** Returns the channel the user was in. */
function moveUser(account: Account, guild: string, user: string, channel: string | null) {
    let users = account.others.get(guild);
    if (!users) account.others.set(guild, users = new Map());
    const old = users.get(user) ?? null;
    if (channel) users.set(user, channel);
    else users.delete(user);
    return old;
}

function learnVoice(account: Account, selfId: string, guild: string, state: any) {
    const user = toId(state.user_id);
    if (user && user !== selfId) moveUser(account, guild, user, toId(state.channel_id));
}

function learnGuild(account: Account, selfId: string, guild: any) {
    for (const channel of list(guild.channels)) learnChannel(account, channel);
    for (const state of list(guild.voice_states)) learnVoice(account, selfId, toId(guild.id) ?? NO_GUILD, state);
}

function learn(account: Account, selfId: string, event: string, d: any) {
    switch (event) {
        case "READY":
        case "READY_SUPPLEMENTAL":
            for (const user of list(d.users)) learnUser(account, user);
            for (const channel of [...list(d.private_channels), ...list(d.lazy_private_channels)]) learnChannel(account, channel);
            for (const guild of list(d.guilds)) learnGuild(account, selfId, guild);
            break;
        case "GUILD_CREATE":
            // Also comes when a server is back after an outage, with everyone who is in voice now
            if (d.voice_states) account.others.delete(String(d.id));
            learnGuild(account, selfId, d);
            break;
        case "CALL_CREATE":
            for (const state of list(d.voice_states)) learnVoice(account, selfId, NO_GUILD, state);
            break;
        case "PASSIVE_UPDATE_V2": {
            const guild = toId(d.guild_id) ?? NO_GUILD;
            for (const state of list(d.updated_voice_states)) learnVoice(account, selfId, guild, state);
            for (const user of list(d.removed_voice_states)) moveUser(account, guild, String(user), null);
            break;
        }
        case "CHANNEL_CREATE":
        case "CHANNEL_UPDATE":
            learnChannel(account, d);
            break;
        case "CHANNEL_RECIPIENT_ADD":
            learnUser(account, d.user);
            break;
    }
}

function getMyChange(account: Account, guild: string, state: any): Change | null {
    const channel = toId(state.channel_id);
    const old = account.me;
    if (state.session_id !== account.session) {
        // An account is in one call at a time, so another device joining takes the call from this one
        if (channel) account.me = null;
        return null;
    }
    if (!channel) {
        // The old server's goodbye can come after the new server's hello
        if (old?.guild !== guild) return null;
        account.me = null;
        return { kind: "leave", channel: old.channel };
    }

    const isMuted = state.self_mute === true;
    const isDeafened = state.self_deaf === true;
    account.me = { guild, channel, isMuted, isDeafened };
    if (!old) return { kind: "join", channel };
    if (old.channel !== channel) return { kind: "move", channel };
    // Deafening mutes as well, but is only told once
    if (old.isDeafened !== isDeafened) return { kind: isDeafened ? "deafen" : "undeafen", channel };
    if (old.isMuted !== isMuted) return { kind: isMuted ? "mute" : "unmute", channel };
    return null;
}

function getChange(account: Account, guild: string, user: string, state: any): Change | null {
    const channel = toId(state.channel_id);
    const old = moveUser(account, guild, user, channel);
    if (!account.me || channel === old) return null;
    if (old !== account.me.channel && channel !== account.me.channel) return null;
    if (channel) return { kind: old ? "move" : "join", channel };
    return { kind: "leave", channel: old! };
}

function clean(name: string, latinOnly: boolean) {
    const unwanted = latinOnly
        ? /[^\p{Script=Latin}\p{Number}\p{Punctuation}\s]/gu
        : /[^\p{Letter}\p{Number}\p{Punctuation}\s]/gu;
    return name.normalize("NFKC").replace(unwanted, "").replace(/_{2,}/g, "_").trim();
}

function formatText(template: string, channel: string, names: Names, latinOnly: boolean) {
    const someone = (name: string) => name && (clean(name, latinOnly) || "Someone");
    const values: Record<string, string> = {
        USER: someone(names.user),
        DISPLAY_NAME: someone(names.displayName),
        NICKNAME: someone(names.nickname),
        CHANNEL: clean(channel, latinOnly) || "channel"
    };
    return template.replace(/\{\{(USER|DISPLAY_NAME|NICKNAME|CHANNEL)\}\}/g, (_, key) => values[key]).trim();
}

function announce(account: Account, context: NarratorContext, guild: string, state: any) {
    const { settings } = context;
    const user = toId(state.user_id);
    if (!user) return;
    const isMe = user === context.selfId;
    const change = isMe ? getMyChange(account, guild, state) : getChange(account, guild, user, state);
    if (!change) return;
    // After leaving, only the event knows where you were
    const myChannel = isMe ? change.channel : account.me!.channel;
    if (account.channels.get(myChannel)?.isStage) return;

    let names = NO_NAMES;
    if (!isMe || settings.sayOwnName && ["join", "leave", "move"].includes(change.kind)) {
        const { member } = state;
        names = member?.user?.username ? getNames(member.user, member.nick) : account.users.get(user) ?? UNKNOWN_NAMES;
    }
    const channel = account.channels.get(change.channel)?.name ?? "";
    const text = formatText(settings[`${change.kind}Message`], channel, names, settings.latinOnly);
    if (text) context.notify("VcNarrator", text);
}

// What Vencord says aloud is a notification here.
export default definePhoenixPlugin({
    name: "VcNarrator",
    description: "Shows a notification when users join, leave, or move voice channels. Restart Discord after switching it on",
    authors: ["n3k4a-Edu", "Ven"],
    vencord: "VcNarrator",
    settings,
    dispatches: [
        "VOICE_STATE_UPDATE", "VOICE_STATE_UPDATE_BATCH",
        // Who is already in voice, so that a mute is not taken for a join
        "READY_SUPPLEMENTAL", "GUILD_CREATE", "CALL_CREATE", "PASSIVE_UPDATE_V2",
        // Names of channels, and of the people in calls outside servers
        "READY", "CHANNEL_CREATE", "CHANNEL_UPDATE", "CHANNEL_RECIPIENT_ADD"
    ],

    onDispatch({ t, d }, context) {
        if (!d) return;
        const account = accounts(context);
        if (t === "READY" && d.session_id) {
            account.session = d.session_id;
            learnUser(account, d.user);
        }
        // Nothing is told before READY, as nobody's channel is known
        if (account.session === null || context.selfId === null) return;

        if (t === "VOICE_STATE_UPDATE" || t === "VOICE_STATE_UPDATE_BATCH") {
            const guild = toId(d.guild_id) ?? NO_GUILD;
            for (const state of t === "VOICE_STATE_UPDATE" ? [d] : list(d.voice_states)) announce(account, context, guild, state);
        } else {
            learn(account, context.selfId, t!, d);
        }
    }
});
