/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { clock } from "../../engine/requests.ts";
import type { Context, RestReply } from "../../engine/types.ts";
import { perAccount } from "../_shared.ts";
import { remember } from "./state.ts";

const MINUTE = 60_000;
/** For each plugin, so that all of them together leave something for the others when somebody keeps sending what they load. */
const PER_HOUR = 30;

/**
 * Loads things from Discord one after another and only a few in a minute, and remembers them. For `lateMessages`: use what
 * `known` has, and return the promise of `find` for what it does not have.
 *
 * `load` returns null for something that does not exist, which is remembered too, and undefined to try it again next time.
 * It passes every other answer of Discord's to `refused`, which returns undefined and, unless it is a 404, stops all lookups for a while.
 */
export function lookups<T>(load: (key: string, context: Context<any>, refused: (reply: RestReply) => undefined) => Promise<T | null | undefined>, { perMinute = 10, limit = 1000 } = {}) {
    const stateOf = perAccount(() => ({ found: new Map<string, T | null>(), running: new Map<string, Promise<boolean>>(), queue: Promise.resolve() as Promise<unknown>, times: [] as number[], pausedUntil: 0 }));
    const known = (key: string, context: Context<any>) => stateOf(context).found.get(key);

    async function run(key: string, context: Context<any>) {
        const state = stateOf(context), now = clock();
        state.times = state.times.filter(time => time > now - 60 * MINUTE);
        if (state.times.length >= PER_HOUR || state.times.filter(time => time > now - MINUTE).length >= perMinute || now < state.pausedUntil) return false;
        state.times.push(now);
        const result = await load(key, context, ({ status, body }) => {
            if (status !== 404) state.pausedUntil = clock() + Math.max((body?.retry_after ?? 0) * 1000, MINUTE);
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
