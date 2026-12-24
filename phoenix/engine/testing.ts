/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { mock } from "node:test";
import { setImmediate } from "node:timers/promises";

import { type Caller, createHub, type Stored } from "./hub.ts";
import type { Frame, PhoenixPlugin, RestReply } from "./types.ts";

/** 2025-12-24T10:00:00Z, the time at which every test starts. */
export const NOW = 1_766_570_400_000;

/**
 * Runs plugins as the engine does, but with a fake clock and without Discord. Settings are by plugin name.
 * Any plugin error makes the call that caused it throw.
 */
export function runPlugins(plugins: PhoenixPlugin<any>[], settings: Record<string, Record<string, unknown>> = {}) {
    mock.timers.reset();
    mock.timers.enable({ apis: ["setTimeout", "Date"], now: NOW });

    const stored: Stored = Object.fromEntries(plugins.map(({ name }) => [name, { ...settings[name], enabled: true }]));
    /** Answers for `rest`, by "METHOD route". Anything else is a 404. A number is a status without a body. */
    const answers: Record<string, unknown> = {};
    const calls: { call: string; body: unknown; }[] = [];
    const notifications: { title: string; body: string; }[] = [];
    const logs: string[] = [];

    const hub = createHub({
        plugins,
        read: () => structuredClone(stored),
        notify: (title, body) => notifications.push({ title, body }),
        log: text => logs.push(text)
    });

    const caller: Caller = async (method, route, body): Promise<RestReply> => {
        const call = `${method} ${route}`;
        calls.push({ call, body: structuredClone(body) });
        const answer = answers[call];
        if (typeof answer === "number") return { status: answer, body: null };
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

    return {
        ...connect(),
        connect,
        hub,
        answers,
        calls,
        notifications,
        logs,
        /** Changes a setting of the first plugin, or of another one by its name. */
        set(key: string, value: unknown, plugin = plugins[0].name) {
            stored[plugin][key] = value;
            checked(hub.reload());
        },
        /** The client calls Discord's API. Returns what plugins made of it. */
        request(method: string, route: string, body: unknown = null) {
            const request = { method, route, query: new URLSearchParams(), body: structuredClone(body) };
            const outcome = hub.wantsRequest(method, route) ? hub.request(request, caller) : "pass";
            return checked({ outcome, body: request.body });
        },
        /** Discord answers a call of the client. Returns what the client gets. */
        response(method: string, route: string, body: unknown, status = 200) {
            const response = { method, route, query: new URLSearchParams(), status, body: structuredClone(body) };
            const outcome = hub.wantsResponse(method, route) ? hub.response(response, caller) : "pass";
            return checked({ outcome, body: response.body });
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
