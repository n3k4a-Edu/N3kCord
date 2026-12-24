/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/** A gateway message. Ids are strings in JSON and bigints in ETF, so compare them with `String()`. */
export interface Frame { op: number; d: any; t?: string | null; s?: number | null; }
/** `route` starts after /api/vN and has no query, for example /channels/1/messages. */
export interface RestRequest { method: string; route: string; query: URLSearchParams; body: any; }
export interface RestResponse { method: string; route: string; query: URLSearchParams; status: number; body: any; }
export interface RestReply { status: number; body: any; }

interface SettingBase<T> { description: string; default: T; }
export type Setting =
    | SettingBase<boolean> & { type: "boolean"; }
    | SettingBase<string> & { type: "string"; }
    | SettingBase<number> & { type: "number"; min?: number; max?: number; }
    | SettingBase<string> & { type: "select"; options: { label: string; value: string; }[]; };
export type Settings = Record<string, Setting>;
export type Values<S extends Settings> = { readonly [K in keyof S]: S[K]["default"] extends boolean ? boolean : S[K]["default"] extends number ? number : string; };

/** What a plugin can do. One exists for each plugin and signed-in account. */
export interface Context<S extends Settings = Settings> {
    readonly settings: Values<S>;
    /** The account this gateway connection belongs to, once READY was seen. */
    readonly selfId: string | null;
    /** Sends a gateway message to Discord as the client. Other plugins do not see it. */
    send(op: number, d: unknown): void;
    /** Shows the client an event that Discord did not send. */
    dispatch(t: string, d: unknown): void;
    /** Calls Discord's API with the client's own session. */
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
 */
export interface PhoenixPlugin<S extends Settings = Settings> {
    name: string;
    description: string;
    authors: string[];
    /** The Vencord plugin it is made from. */
    vencord?: string;
    settings?: S;
    /** Events for `onDispatch`, so that others are not decoded for nothing. */
    dispatches?: string[];
    /** Opcodes for `onSend`. 2 (Identify) and 6 (Resume) carry the account token and are not passed to handlers. */
    sends?: number[];
    /** Matches "METHOD /route" for the two REST handlers. */
    requests?: RegExp;
    responses?: RegExp;
    start?(context: Context<S>): void;
    stop?(context: Context<S>): void;
    onSend?(frame: Frame, context: Context<S>): void | false;
    onDispatch?(frame: Frame, context: Context<S>): void | false;
    onRequest?(request: RestRequest, context: Context<S>): void | false | RestReply;
    onResponse?(response: RestResponse, context: Context<S>): void;
    onSettingsChange?(context: Context<S>): void;
}

export const definePhoenixPlugin = <S extends Settings>(plugin: PhoenixPlugin<S>) => plugin;
