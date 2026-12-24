/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { Context, RestReply } from "../../engine/types.ts";
import { perAccount } from "../_shared.ts";
import { remember } from "./state.ts";

const MINUTE = 60_000;

/**
 * Loads things from Discord one after another and only a few in a minute, and remembers them. For `lateMessages`: use what
 * `known` has, and return the promise of `find` for what it does not have.
 *
 * `load` returns null for something that does not exist, which is remembered too, and undefined to try it again next time.
 * It passes every other answer of Discord's to `refused`, which returns undefined and stops all lookups for a while if
 * Discord does not want them.
 */
export function lookups<T>(load: (key: string, context: Context<any>, refused: (reply: RestReply) => undefined) => Promise<T | null | undefined>, { perMinute = 10, limit = 1000 } = {}) {
    const stateOf = perAccount(() => ({ found: new Map<string, T | null>(), running: new Map<string, Promise<boolean>>(), queue: Promise.resolve() as Promise<unknown>, times: [] as number[], pausedUntil: 0 }));
    const known = (key: string, context: Context<any>) => stateOf(context).found.get(key);

    async function run(key: string, context: Context<any>) {
        const state = stateOf(context), now = Date.now();
        state.times = state.times.filter(time => time > now - MINUTE);
        if (state.times.length >= perMinute || now < state.pausedUntil) return false;
        state.times.push(now);
        const result = await load(key, context, ({ status, body }) => {
            if (status === 429 || status === 403) state.pausedUntil = Date.now() + Math.max((body?.retry_after ?? 0) * 1000, MINUTE);
        }).catch(() => undefined);
        if (result === undefined) return false;
        remember(state.found, key, result, limit);
        return result !== null;
    }

    return {
        /** Undefined when it was not loaded yet, and null when it does not exist. */
        known,
        /** Resolves to whether it was found. Beyond the limit or after a refusal it is not loaded, and resolves to false. */
        find(key: string, context: Context<any>): Promise<boolean> {
            const state = stateOf(context);
            if (state.found.has(key)) return Promise.resolve(state.found.get(key) !== null);
            const running = state.running.get(key);
            if (running) return running;
            const result = state.queue.then(() => run(key, context)).finally(() => state.running.delete(key));
            state.queue = result;
            state.running.set(key, result);
            return result;
        },
        /** For what the client got by itself, so that it is never loaded. */
        add: (key: string, value: T, context: Context<any>) => remember(stateOf(context).found, key, value, limit)
    };
}
