/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { AsyncLocalStorage } from "node:async_hooks";
import type { IncomingHttpHeaders } from "node:http";

import type { RestReply } from "./types.ts";

export type Answered = RestReply & { headers?: IncomingHttpHeaders; };
interface Budget { gap: number; perMinute: number; perHour: number; }
interface Job { plugin: string; isAsked: boolean; route: string; run(): Promise<Answered> | null; resolve(reply: RestReply): void; reject(error: unknown): void; }

const SECOND = 1000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE;
/** For all plugins and accounts together. Discord does not publish limits for people, so these are careful guesses. */
export const LIMITS: Record<"asked" | "automatic", Budget> & { presenceGap: number; memberRequests: number; } = {
    asked: { gap: 250, perMinute: 30, perHour: 300 },
    automatic: { gap: SECOND, perMinute: 10, perHour: 120 },
    /** Gateway: the time between two presences, and requests for members in a minute. */
    presenceGap: 5 * SECOND,
    memberRequests: 10
};
const MAX_WAITING = 40;
/** Discord's shortest waits, which a command waits out instead of ending in the middle. */
const SHORT = 5 * SECOND;
const MAX_REFUSALS = 3;
/** Discord's codes for a slow mode, and for an account that has to be verified. */
const SLOW_MODE = 20016, VERIFY = 40002;
/** Adding friends, joining servers, opening DMs and paying are for the person to do in Discord. */
const NEVER = /^(?:(?:POST|PUT) \/users\/@me\/relationships|POST \/invites\/|PUT \/guilds\/\d+\/members\/@me$|POST \/users\/@me\/channels$|\w+ \/(?:users\/@me\/billing|store|premium)(?:\/|$))/;
/** Deleting, sending and changing servers or channels need a command. */
const ONLY_ASKED = /^(?:DELETE |(?:POST|PUT|PATCH) \/(?:guilds|channels|interactions|webhooks)(?:\/|$))/;

/** Something that the person started, and why N3kCord did not send a request of it. */
export interface Asked { refusal?: string; }
const asked = new AsyncLocalStorage<Asked | null>();
/** Runs something that the person started just now. What it asks of Discord counts as asked for. */
export const asUser = <T>(run: () => T, own: Asked = {}) => asked.run(own, run);
/** For timers and starting plugins, which would otherwise count as part of the command that caused them. */
export const byItself = <T>(run: () => T) => asked.run(null, run);
/** Remembers for the answer of a command why it could not ask Discord. */
export function noteRefusal(text: string) {
    const own = asked.getStore();
    if (own) own.refusal = text;
}

let lastTime = 0, lostTime = 0;
/** Like Date.now, but goes on when the computer's clock is set back, as every wait would be longer by that much. */
export function clock() {
    const time = Date.now();
    if (time < lastTime) lostTime += lastTime - time;
    lastTime = time;
    return time + lostTime;
}

/** Discord counts by route, and by the channel or server that it begins with. All emojis of a message share one count. */
const routeOf = (method: string, route: string) => `${method} ${route.split("?")[0].replace(/(?<!^\/(?:channels|guilds))\/\d{15,}/g, "/:id").replace(/(\/reactions)\/[^/]+/, "$1/:emoji")}`;
const refuse = (ms: number, message: string): RestReply => ({ status: 429, body: { message, retry_after: Math.ceil(ms / SECOND), n3kcord: true } });
/** The text of an answer that is N3kCord's own. */
export function refusalText({ status, body }: RestReply) {
    const seconds = body.retry_after, time = seconds > 90 ? `${Math.ceil(seconds / 60)} minutes` : `${seconds} seconds`;
    return `${body.message}.${status === 429 ? ` Try again in ${time}.` : ""}`;
}

/** Every request of a plugin goes through here: one at a time, few in a minute, and none while Discord does not want them. */
export function createRequestGuard({ log, notify, limits = LIMITS }: { log(text: string): void; notify(title: string, body: string): void; limits?: typeof LIMITS; }) {
    const waiting: Job[] = [];
    /** Until when a route or a plugin has to wait. */
    const routes = new Map<string, number>(), stopped = new Map<string, number>();
    const refusals = new Map<string, number>();
    let sent: { at: number; isAsked: boolean; }[] = [], pausedUntil = 0, isWorking = false;

    function pause(ms: number, why: string) {
        pausedUntil = Math.max(pausedUntil, clock() + ms);
        log(`Plugins ask Discord nothing for ${Math.ceil(ms / SECOND)} seconds: ${why}`);
    }

    /** How long the budget is used up. */
    function overBudget(isAsked: boolean) {
        const now = clock(), { perMinute, perHour } = isAsked ? limits.asked : limits.automatic;
        const times = sent.filter(other => other.isAsked === isAsked).map(({ at }) => at);
        const until = (max: number, span: number) => {
            const recent = times.filter(at => at > now - span);
            return recent.length < max ? 0 : recent[recent.length - max] + span - now;
        };
        return Math.max(until(perMinute, MINUTE), until(perHour, HOUR));
    }

    function heldFor({ plugin, isAsked, route }: Job) {
        const now = clock(), byDiscord = Math.max(pausedUntil, routes.get(route) ?? 0, isAsked ? 0 : stopped.get(plugin) ?? 0) - now;
        if (byDiscord > 0) return refuse(byDiscord, "Discord asked to wait");
        const own = overBudget(isAsked);
        return own > 0 ? refuse(own, "Plugins asked Discord often enough for now") : null;
    }

    function learn({ plugin, isAsked, route }: Job, { status, body, headers = {} }: Answered) {
        const header = (name: string) => (Number(headers[name]) || 0) * SECOND, now = clock();
        for (const [other, until] of routes) if (until <= now) routes.delete(other);
        // The last one stays for the client itself
        if (header("x-ratelimit-reset-after") && Number(headers["x-ratelimit-remaining"]) <= 1) routes.set(route, now + header("x-ratelimit-reset-after"));
        if (status === 429) {
            const wait = Math.max(header("retry-after"), (Number(body?.retry_after) || 0) * SECOND, SHORT);
            routes.set(route, now + wait);
            // That is the rule of one channel, and can be hours
            if (body?.code === SLOW_MODE) return;
            // Without JSON it is not from Discord's API but from what protects it
            return pause(!body ? Math.max(wait, HOUR) : body.global ? Math.max(wait, MINUTE) : MINUTE, "Discord asked to wait");
        }
        if (body?.captcha_key || body?.captcha_sitekey || body?.code === VERIFY) {
            notify("N3kCord", "Discord wants to check your account, so plugins ask Discord nothing for a day, or until you open Phoenix again from N3kCord. Look for a message from Discord.");
            return pause(24 * HOUR, "Discord wants to check the account");
        }
        if (isAsked) return;
        if (status < 400) return void refusals.delete(plugin);
        if (status !== 400 && status !== 403) return;
        const count = (refusals.get(plugin) ?? 0) + 1;
        refusals.set(plugin, count % MAX_REFUSALS);
        if (count < MAX_REFUSALS) return;
        stopped.set(plugin, now + HOUR);
        log(`${plugin} asks Discord nothing by itself for an hour, as Discord refused it ${count} times`);
    }

    async function work() {
        if (isWorking) return;
        isWorking = true;
        while (waiting.length) {
            // What the person waits for goes first
            const index = Math.max(waiting.findIndex(({ isAsked }) => isAsked), 0), job = waiting[index];
            const gap = (sent.at(-1)?.at ?? 0) + (job.isAsked ? limits.asked : limits.automatic).gap - clock();
            const byDiscord = job.isAsked ? (routes.get(job.route) ?? 0) - clock() : 0;
            const wait = Math.max(gap, byDiscord < SHORT ? byDiscord : 0);
            if (wait > 0) {
                await new Promise(resolve => setTimeout(resolve, wait));
                continue;
            }
            waiting.splice(index, 1);
            const held = heldFor(job);
            if (held) {
                job.resolve(held);
                continue;
            }
            try {
                const answering = job.run();
                if (!answering) throw new Error("The plugin was stopped or Discord is not connected");
                const now = clock();
                sent = [...sent.filter(({ at }) => at > now - HOUR), { at: now, isAsked: job.isAsked }];
                const answer = await answering;
                learn(job, answer);
                job.resolve({ status: answer.status, body: answer.body });
            } catch (error) {
                job.reject(error);
            }
        }
        isWorking = false;
    }

    function queue(plugin: string, method: string, route: string, run: Job["run"]): Promise<RestReply> {
        const isAsked = !!asked.getStore(), call = `${method} ${route.split("?")[0]}`;
        if (NEVER.test(call) || !isAsked && ONLY_ASKED.test(call)) {
            // The rest of the address can hold an invite or a webhook's token
            log(`${plugin} may not send ${method} /${route.split(/[/?]/)[1]} to Discord`);
            return Promise.resolve({ status: 403, body: { message: "N3kCord does not let plugins do this", n3kcord: true } });
        }
        // Those of plugins by themselves never take the place of what the person asked for
        if (waiting.filter(other => other.isAsked === isAsked).length >= MAX_WAITING) return Promise.resolve(refuse(MINUTE, "Too many plugins ask Discord at once"));
        return new Promise((resolve, reject) => {
            waiting.push({ plugin, isAsked, route: routeOf(method, route), run, resolve, reject });
            void work();
        });
    }

    return {
        pause,
        /**
         * Resolves to a 429 or 403 of its own, with `n3kcord` in the body, when the request is not sent. `run` returns null
         * when it cannot be sent any more, which uses up nothing.
         */
        async send(plugin: string, method: string, route: string, run: Job["run"]): Promise<RestReply> {
            const reply = await queue(plugin, method, route, run);
            if (reply.body?.n3kcord) noteRefusal(refusalText(reply));
            return reply;
        }
    };
}
