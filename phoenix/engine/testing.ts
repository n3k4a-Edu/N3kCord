/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { mock } from "node:test";
import { setImmediate } from "node:timers/promises";

import { type Caller, createHub, type Stored, type Verdict } from "./hub.ts";
import type { LIMITS } from "./requests.ts";
import type { About, Frame, OverlayItem, PhoenixPlugin, RestReply } from "./types.ts";

/** 2025-12-24T10:00:00Z, the time at which every test starts. */
export const NOW = 1_766_570_400_000;

const UNLIMITED = { gap: 0, perMinute: Infinity, perHour: Infinity };
export const NO_LIMITS: typeof LIMITS = { asked: UNLIMITED, automatic: UNLIMITED, presenceGap: 0, memberRequests: Infinity };

/**
 * Runs plugins as the engine does, but with a fake clock and without Discord. Settings are by plugin name.
 * There are no limits for requests unless `limits` has some. Any plugin error makes the call that caused it throw.
 */
export function runPlugins(plugins: PhoenixPlugin<any>[], settings: Record<string, Record<string, unknown>> = {}, limits = NO_LIMITS) {
    mock.timers.reset();
    mock.timers.enable({ apis: ["setTimeout", "Date"], now: NOW });

    const stored: Stored = Object.fromEntries(plugins.map(({ name }) => [name, { ...settings[name], enabled: true }]));
    /** Answers for `rest`, by "METHOD route". Anything else is a 404. A number is a status without a body, except for 429. */
    const answers: Record<string, unknown> = {};
    const calls: { call: string; body: unknown; }[] = [];
    const notifications: { title: string; body: string; }[] = [];
    const logs: string[] = [];
    /** What the overlay shows now, by "Plugin/id". */
    const overlay: Record<string, OverlayItem> = {};
    /** What plugins stored, by plugin name. A test can also put something there before the plugin reads it for the first time. */
    const saved: Record<string, Record<string, any>> = {};
    const about: About = { n3kcord: "1.15.23-n3k.1", vencord: "1.15.23", phoenix: "2.0.102170" };

    const hub = createHub({
        plugins,
        read: () => structuredClone(stored),
        notify: (title, body) => notifications.push({ title, body }),
        log: text => logs.push(text),
        overlay: {
            show: (plugin, item) => void (overlay[`${plugin}/${item.id}`] = structuredClone(item)),
            hide: (plugin, id) => void delete overlay[`${plugin}/${id}`],
            clear(plugin) {
                for (const key of Object.keys(overlay)) if (key.startsWith(`${plugin}/`)) delete overlay[key];
            }
        },
        files: {
            read: plugin => structuredClone(saved[plugin] ?? {}),
            write: (plugin, data) => void (saved[plugin] = structuredClone(data))
        },
        about,
        limits,
        setEnabled(plugin, enabled) {
            stored[plugin].enabled = enabled;
            hub.reload();
        }
    });

    const caller: Caller = async (method, route, body): Promise<RestReply> => {
        const call = `${method} ${route}`;
        calls.push({ call, body: structuredClone(body) });
        const answer = answers[call];
        if (typeof answer === "number") return { status: answer, body: answer === 429 ? { message: "You are being rate limited." } : null };
        return call in answers ? { status: 200, body: structuredClone(answer) } : { status: 404, body: null };
    };

    function checked<T>(result: T) {
        const failure = logs.find(line => / failed: /.test(line));
        if (failure) throw new Error(failure);
        return result;
    }

    /** Opens another gateway connection, for example of a second account. */
    function connect() {
        const sent: Frame[] = [];
        const dispatched: Frame[] = [];
        const session = hub.open({
            send: frame => sent.push(structuredClone(frame)),
            dispatch: frame => dispatched.push(structuredClone(frame))
        });
        session.call(caller);

        return {
            /** What plugins sent to Discord by themselves. */
            sent,
            /** What plugins showed the client by themselves. */
            dispatched,
            /** The client sends a message. Returns what Discord gets. */
            send(op: number, d: unknown) {
                const frame: Frame = { op, d: structuredClone(d) };
                const outcome = session.wantsSend(op) ? session.onSend(frame) : "pass";
                return checked({ outcome, d: frame.d });
            },
            /** Discord sends an event. Returns what the client gets. */
            dispatch(t: string, d: unknown) {
                const frame: Frame = { op: 0, t, s: 1, d: structuredClone(d) };
                const outcome = session.wantsDispatch(t) ? session.onDispatch(frame) : "pass";
                return checked({ outcome, d: frame.d });
            },
            signIn(id: string, ready: Record<string, unknown> = {}) {
                return this.dispatch("READY", { v: 9, user: { id, username: "me" }, session_id: `session of ${id}`, guilds: [], ...ready });
            },
            close: () => checked(session.close())
        };
    }

    const now = <T extends { outcome: Verdict | Promise<Verdict>; }>(result: T) => {
        if (result.outcome instanceof Promise) throw new Error("A plugin waits for something, so use requestLater or responseLater");
        return result as T & { outcome: Verdict; };
    };
    const later = async <T extends { outcome: Verdict | Promise<Verdict>; }>(message: object, result: T) => {
        const outcome = await result.outcome;
        return checked({ ...result, ...message, outcome });
    };

    function send(method: string, route: string, body: unknown, query: string) {
        const request = { method, route, query: new URLSearchParams(query), body: structuredClone(body) as any };
        const outcome = hub.wantsRequest(method, route) ? hub.request(request, caller) : "pass";
        return { request, outcome };
    }
    function receive(method: string, route: string, body: unknown, status: number, query: string) {
        const response = { method, route, query: new URLSearchParams(query), status, body: structuredClone(body) as any };
        const outcome = hub.wantsResponse(method, route) ? hub.response(response, caller) : "pass";
        return { response, outcome };
    }

    return {
        ...connect(),
        connect,
        hub,
        answers,
        calls,
        notifications,
        logs,
        overlay,
        saved,
        /** Changes a setting of the first plugin, or of another one by its name. */
        set(key: string, value: unknown, plugin = plugins[0].name) {
            stored[plugin][key] = value;
            checked(hub.reload());
        },
        /** The client calls Discord's API. Returns what plugins made of it. */
        request(method: string, route: string, body: unknown = null, query = "") {
            const { request, outcome } = now(send(method, route, body, query));
            return checked({ outcome, body: request.body });
        },
        /** Like `request`, for plugins that wait for something. Also returns the route and the query. */
        requestLater(method: string, route: string, body: unknown = null, query = "") {
            const { request, outcome } = send(method, route, body, query);
            return later(request, { outcome }) as Promise<typeof request & { outcome: Verdict; }>;
        },
        /** Discord answers a call of the client. Returns what the client gets. */
        response(method: string, route: string, body: unknown, status = 200, query = "") {
            const { response, outcome } = now(receive(method, route, body, status, query));
            return checked({ outcome, body: response.body });
        },
        /** Like `response`, for plugins that wait for something. */
        responseLater(method: string, route: string, body: unknown, status = 200, query = "") {
            const { response, outcome } = receive(method, route, body, status, query);
            return later(response, { outcome }) as Promise<typeof response & { outcome: Verdict; }>;
        },
        /**
         * The user sends a message with a command. Returns the message that only they see, or null when the command was
         * sent to Discord. `more` has other fields of the sent message, and `replyTo` is short for a reply to that id.
         */
        async command(content: string, { channel = "5", replyTo, ...more }: { channel?: string; replyTo?: string; } & Record<string, unknown> = {}): Promise<Record<string, any> | null> {
            const reply = replyTo && { message_reference: { channel_id: channel, message_id: replyTo } };
            const { outcome } = await this.requestLater("POST", `/channels/${channel}/messages`, { content, nonce: "77", ...reply, ...more });
            return typeof outcome === "object" ? outcome.body : null;
        },
        /** Lets time pass, with the answers that plugins wait for before and after it. */
        async pass(ms = 0) {
            await setImmediate();
            mock.timers.tick(ms);
            await setImmediate();
            checked(undefined);
        }
    };
}

/** Like `runPlugins`, for one plugin and its settings. */
export const runPlugin = (plugin: PhoenixPlugin<any>, settings: Record<string, unknown> = {}) =>
    runPlugins([plugin], { [plugin.name]: settings });
