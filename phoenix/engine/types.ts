/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { Cache } from "./cache.ts";

/** A gateway message. Ids are strings in JSON and bigints in ETF, so compare them with `String()`. */
export interface Frame { op: number; d: any; t?: string | null; s?: number | null; }
/** `route` starts after /api/vN and has no query, for example /channels/1/messages. */
export interface RestRequest { method: string; route: string; query: URLSearchParams; body: any; }
export interface RestResponse { method: string; route: string; query: URLSearchParams; status: number; body: any; }
export interface RestReply { status: number; body: any; }

interface SettingBase<T> { description: string; default: T; }
export type Setting =
    | SettingBase<boolean> & { type: "boolean"; }
    | SettingBase<string> & { type: "string"; /** For keys and passwords, which the settings page hides. */ secret?: true; }
    | SettingBase<number> & { type: "number"; min?: number; max?: number; }
    | SettingBase<string> & { type: "select"; options: { label: string; value: string; }[]; };
export type Settings = Record<string, Setting>;
export type Values<S extends Settings> = { readonly [K in keyof S]: S[K]["default"] extends boolean ? boolean : S[K]["default"] extends number ? number : string; };

export interface OverlayItem {
    /** Names the item within its plugin. Showing it again with the same id replaces it. */
    id: string;
    place: "top-left" | "top-right" | "bottom-left" | "bottom-right" | "top" | "mouse" | "window";
    text?: string;
    /** A data URL, or a file in phoenix/overlay. */
    image?: string;
    animate?: "oneko";
    opacity?: number;
}
/** Draws above Phoenix's window. */
export interface Overlay { show(item: OverlayItem): void; hide(id: string): void; }

/** An answer to a command. A string is its text, and false shows how the command is used. Other fields are those of a Discord message. */
export type Answer = string | false | { content?: string; embeds?: any[]; } & Record<string, any>;
/** The message with which the user ran a command. */
export interface CommandMessage {
    channelId: string;
    /** Everything after the command's name, as it was typed. */
    text: string;
    /** The id of the message that it replies to. */
    replyTo: string | null;
    /** What the client sent, for example with `attachments`. */
    body: any;
    /** Sends a message of the user to this channel. The other plugins handle it like one that the client sends. */
    send(body: Record<string, unknown>): Promise<RestReply>;
    /** Changes a message of the user in this channel, in the same way. */
    edit(id: string, body: Record<string, unknown>): Promise<RestReply>;
}
/**
 * A message like ".name some text" or "/name some text", which Discord never gets. The user sees the answer in the same
 * channel, and nobody else does. Commands of apps are not messages, so they are never taken for one.
 */
export interface Command<S extends Settings = Settings> {
    /** In lower case and without the dot. If several running plugins have the same one, the first plugin answers. */
    name: string;
    description: string;
    /** How the text after the name looks, for example "<@user> [page]". Without it, text after the name is refused. */
    options?: string;
    /** Whether it only makes sense as a reply. `replyTo` is never null then. */
    needsReply?: boolean;
    /** `args` are the words of the text. Quotes keep words together. An error is answered too, and logged without its message. */
    run(args: string[], context: Context<S>, message: CommandMessage): Answer | Promise<Answer>;
}

/** Things a plugin keeps across restarts, as JSON in a file of its own. All accounts share it. Never store tokens or message text. */
export interface Store { get(key: string): any; set(key: string, value: unknown): void; }

export interface PluginInfo {
    name: string;
    description: string;
    /** Whether it is switched on. */
    enabled: boolean;
    /** False too when it was stopped after errors. */
    running: boolean;
    commands: Pick<Command, "name" | "description" | "options">[];
}
/** The versions that the app gave the engine. */
export interface About { n3kcord?: string; vencord?: string; phoenix?: string; }
export interface Engine {
    readonly about: About;
    /** The process id of Phoenix, or null when it is not known. */
    readonly client: number | null;
    plugins(): PluginInfo[];
    /** Switches a plugin like the Phoenix page does. Returns false if that is not possible. Only VencordToolbox may do it. */
    setEnabled(name: string, enabled: boolean): boolean;
}

/** What a plugin can do. One exists for each plugin and signed-in account. */
export interface Context<S extends Settings = Settings> {
    readonly settings: Values<S>;
    /** The account this gateway connection belongs to, once READY was seen. */
    readonly selfId: string | null;
    /** What Discord told this account so far. Only for plugins with `needsCache`. */
    readonly cache: Cache;
    readonly store: Store;
    readonly overlay: Overlay;
    readonly engine: Engine;
    /**
     * Sends a gateway message to Discord as the client: a presence (3), of which only the newest is sent every 5 seconds, or a
     * request for members (8), up to 10 in a minute. Other plugins do not see it.
     */
    send(op: number, d: unknown): void;
    /** Shows the client an event that Discord did not send. Ids may be text, they get the form this connection uses. Other plugins do not see it. */
    dispatch(t: string, d: unknown): void;
    /**
     * Calls Discord's API with the client's own session. All plugins share a few requests in a minute, and fewer for those that
     * no command asked for. One that is not sent is answered with a 429 or 403 that has `n3kcord` in its body.
     */
    rest(method: string, route: string, body?: unknown): Promise<RestReply>;
    notify(title: string, body: string): void;
    /** Like setTimeout, but cancelled when the plugin or connection stops. Returns a function that cancels it. */
    after(ms: number, run: () => void): () => void;
    /** Never pass message text or tokens. */
    log(text: string): void;
}

/**
 * A plugin for Discord Phoenix. It has the shape of a Vencord plugin, but works on what the client and Discord say to
 * each other, because Vencord's way of changing Discord's JavaScript does not exist in Phoenix. Handlers change the message in place. Returning false drops it.
 *
 * The two REST handlers may return a promise, and the message waits for it. After 10 seconds it goes on as it was before the handler.
 */
export interface PhoenixPlugin<S extends Settings = Settings> {
    name: string;
    description: string;
    authors: string[];
    /** The Vencord plugin it is made from. */
    vencord?: string;
    /** What it asks or tells Discord without a command, in a few words. Shown in the app. */
    automatic?: string;
    settings?: S;
    /** Events for `onDispatch`, so that others are not decoded for nothing. */
    dispatches?: string[];
    /** Opcodes for `onSend`. 2 (Identify) and 6 (Resume) carry the account token and are not passed to handlers. */
    sends?: number[];
    /** Matches "METHOD /route" for the two REST handlers. */
    requests?: RegExp;
    responses?: RegExp;
    commands?: Command<S>[];
    /** Fills `context.cache`, also while the plugin is off, so that it can be switched on at any time. */
    needsCache?: boolean;
    start?(context: Context<S>): void;
    stop?(context: Context<S>): void;
    /**
     * The connection of an account ended, or goes on after that. The plugin stays, as the client usually resumes within
     * seconds. When it signs in anew instead, `stop` and `start` run.
     */
    onConnection?(isOpen: boolean, context: Context<S>): void;
    /** Deletes what the plugin keeps on this computer for later. Runs after it was switched off and before it is removed, also while Phoenix is closed. */
    forget?(): void | Promise<void>;
    onSend?(frame: Frame, context: Context<S>): void | false;
    onDispatch?(frame: Frame, context: Context<S>): void | false;
    onRequest?(request: RestRequest, context: Context<S>): void | false | RestReply | Promise<void | false | RestReply>;
    onResponse?(response: RestResponse, context: Context<S>): void | Promise<void>;
    onSettingsChange?(context: Context<S>): void;
}

// Only `settings` says what S is, and not helpers that take any context
export const definePhoenixPlugin = <S extends Settings>(plugin: { settings?: S; } & NoInfer<PhoenixPlugin<S>>): PhoenixPlugin<S> => plugin;
