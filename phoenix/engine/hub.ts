/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { deserialize, serialize } from "node:v8";

import { copyTerm } from "./etf.ts";
import type { Context, Frame, PhoenixPlugin, RestReply, RestRequest, RestResponse, Settings } from "./types.ts";

/** Calls Discord's API with the headers of the client that is connected now. */
export type Caller = (method: string, route: string, body?: unknown) => Promise<RestReply>;
/** Names the account that a token belongs to, without keeping the token. */
export const ownerOf = (token: string) => createHash("sha256").update(token).digest("base64");
/** The two ends of a gateway connection. */
export interface Link { send(frame: Frame): void; dispatch(frame: Frame): void; }
export type Stored = Record<string, { enabled?: boolean; } & Record<string, unknown>>;
export type Hub = ReturnType<typeof createHub>;
export type Session = ReturnType<Hub["open"]>;

type Plugin = PhoenixPlugin<any>;
type Handler = "onSend" | "onDispatch" | "onRequest" | "onResponse";
type Message = Frame | RestRequest | RestResponse;

interface Runner {
    context: Context<any>;
    timers: Set<NodeJS.Timeout>;
}

interface Account {
    /** Its tokens, by `ownerOf`. There are several when Discord replaced one. */
    owners: Set<string>;
    selfId: string | null;
    /** Discord's name for the gateway session, by which the client resumes it on a new connection. */
    sessionId: string | null;
    link: Link | null;
    /** Discord closes a connection that sends anything before READY or RESUMED. */
    isSignedIn: boolean;
    waiting: Frame[];
    runners: Map<Plugin, Runner>;
    caller: Caller | null;
    callerArrived: PromiseWithResolvers<void>;
    expiry?: NodeJS.Timeout;
    /** The client's own presence. It lasts until the next one, so it is sent again when plugins would now change it differently. */
    presence: unknown;
    /** The presence that Discord has. */
    shown: unknown;
}

const IDENTIFY = 2;
const PRESENCE = 3;
const RESUME = 6;
const MAX_FAILURES = 3;
const RESUMABLE_MS = 5 * 60_000;
/** setTimeout fires at once when it is asked for more. */
const MAX_TIMEOUT_MS = 2 ** 31 - 1;
/** Signing in, where passwords, codes and new account tokens are sent. No plugin gets to see these. */
const SIGN_IN = /^\/(?:auth|mfa|users\/@me\/(?:mfa|remote-auth))(?:\/|$)/;

function readValues(settings: Settings, stored: Record<string, unknown>) {
    return Object.fromEntries(Object.entries(settings).map(([key, setting]) => {
        const value = stored[key];
        if (typeof value !== typeof setting.default) return [key, setting.default];
        if (setting.type === "select" && !setting.options.some(option => option.value === value)) return [key, setting.default];
        if (setting.type === "number") {
            if (!Number.isFinite(value)) return [key, setting.default];
            return [key, Math.min(Math.max(value as number, setting.min ?? -Infinity), setting.max ?? Infinity)];
        }
        return [key, value];
    }));
}

/** Where an error was thrown. Its message, with which the stack begins, is left out as it can quote what the plugin was reading. */
function describe(error: unknown) {
    if (!(error instanceof Error)) return "threw something that is not an error";
    const place = error.stack?.split("\n").slice(String(error.message).split("\n").length).find(line => /^\s+at .+:\d+:\d+\)?$/.test(line));
    return `${error.name} ${place?.trim() ?? ""}`.trim();
}

function pack(message: Message) {
    return serialize("query" in message ? { ...message, query: String(message.query) } : { ...message });
}

function restore(message: Message, packed: Buffer) {
    const before = deserialize(packed);
    if ("query" in message) before.query = new URLSearchParams(before.query);
    Object.assign(message, before);
}

/**
 * Runs the plugins on what passes between the client and Discord. A plugin has one context for each signed-in account,
 * which it keeps when the client resumes its gateway session on another connection.
 */
export function createHub({ plugins, read, notify, log }: {
    plugins: Plugin[];
    read(): Stored;
    notify(title: string, body: string): void;
    log(text: string): void;
}) {
    const accounts = new Set<Account>();
    const enabled = new Set<Plugin>();
    const values = new Map<Plugin, Record<string, unknown>>();
    const failures = new Map<Plugin, number>();
    let isReloading = false;

    function fail(plugin: Plugin, error: unknown) {
        const count = (failures.get(plugin) ?? 0) + 1;
        failures.set(plugin, count);
        log(`${plugin.name} failed: ${describe(error)}`);
        if (count === MAX_FAILURES) {
            log(`${plugin.name} failed ${count} times and is stopped`);
            for (const account of accounts) stop(account, plugin);
            // Not now, as this may be in the middle of a message
            queueMicrotask(() => accounts.forEach(refreshPresence));
        }
    }

    function guard(plugin: Plugin, run: () => unknown) {
        try {
            const result = run();
            if (result instanceof Promise) result.catch(error => fail(plugin, error));
        } catch (error) {
            fail(plugin, error);
        }
    }

    function start(account: Account, plugin: Plugin) {
        if ((failures.get(plugin) ?? 0) >= MAX_FAILURES) return;
        const timers: Runner["timers"] = new Set();
        const isRunning = () => account.runners.get(plugin)?.context === context;
        const context: Context<any> = {
            get settings() { return values.get(plugin) as any; },
            get selfId() { return account.selfId; },
            send(op, d) {
                if (!isRunning()) return;
                // All plugins are shown the presence once more at the end, and Discord allows only a few
                if (isReloading && op === PRESENCE && plugin.sends?.includes(PRESENCE) && account.presence !== null) return;
                if (account.isSignedIn) sendTo(account, { op, d });
                else account.waiting.push({ op, d });
            },
            dispatch(t, d) {
                if (isRunning()) account.link?.dispatch({ op: 0, t, s: null, d });
            },
            async rest(method, route, body) {
                if (!account.caller) await account.callerArrived.promise;
                return account.caller!(method, route, body);
            },
            notify(title, body) {
                if (isRunning()) notify(title, body);
            },
            after(ms, run) {
                if (!isRunning()) return () => { };
                const timer = setTimeout(() => {
                    timers.delete(timer);
                    guard(plugin, run);
                }, Math.min(ms, MAX_TIMEOUT_MS));
                timers.add(timer);
                return () => {
                    timers.delete(timer);
                    clearTimeout(timer);
                };
            },
            log: text => log(`${plugin.name}: ${text}`)
        };
        account.runners.set(plugin, { context, timers });
        guard(plugin, () => plugin.start?.(context));
    }

    function stop(account: Account, plugin: Plugin) {
        const runner = account.runners.get(plugin);
        if (!runner) return;
        guard(plugin, () => plugin.stop?.(runner.context));
        account.runners.delete(plugin);
        runner.timers.forEach(clearTimeout);
    }

    function addAccount(link: Link | null) {
        const account: Account = {
            owners: new Set(), selfId: null, sessionId: null, link, isSignedIn: false, waiting: [],
            runners: new Map(), caller: null, callerArrived: Promise.withResolvers(), presence: null, shown: null
        };
        accounts.add(account);
        for (const plugin of enabled) start(account, plugin);
        return account;
    }

    function removeAccount(account: Account) {
        clearTimeout(account.expiry);
        for (const plugin of plugins) stop(account, plugin);
        accounts.delete(account);
        // Its connection may be seen to end only now, which must not start the wait for a resume
        account.link = null;
    }

    /**
     * The account of a REST request. `owner` is null when it has no token, and undefined when that is not known, which
     * means the account that connected last. Any program on this computer can send requests to the proxy, so one with
     * another token or none never belongs to an account that is signed in.
     */
    function findAccount(owner?: string | null) {
        const all = [...accounts];
        const connected = all.findLast(account => account.link);
        if (owner === undefined) return connected ?? all.at(-1);
        const own = all.filter(account => owner !== null && account.owners.has(owner));
        return own.findLast(account => account.link) ?? own.at(-1)
            // A connection on which nobody signed in yet
            ?? all.findLast(account => account.link && !account.owners.size)
            ?? all.findLast(account => !account.link && account.sessionId === null);
    }
    /** The client uses the API before anyone signed in too. That starts an account without a connection, which the next connection takes over. */
    const accountOf = (owner?: string | null) => findAccount(owner) ?? addAccount(null);

    function wanting(account: Account, wants: (plugin: Plugin) => boolean | undefined) {
        return plugins.filter(plugin => account.runners.has(plugin) && wants(plugin));
    }

    const wantingSend = (account: Account, op: number) =>
        wanting(account, plugin => op !== IDENTIFY && op !== RESUME && !!plugin.onSend && plugin.sends?.includes(op));
    const wantingDispatch = (account: Account, t: string) =>
        wanting(account, plugin => !!plugin.onDispatch && plugin.dispatches?.includes(t));
    function wantingRest(handler: "onRequest" | "onResponse", method: string, route: string, owner?: string | null) {
        const wants = (plugin: Plugin) => {
            const pattern = handler === "onRequest" ? plugin.requests : plugin.responses;
            return !!plugin[handler] && !!pattern && `${method} ${route}`.search(pattern) !== -1;
        };
        // Not to start an account for nothing
        return SIGN_IN.test(route) || ![...enabled].some(wants) ? [] : wanting(accountOf(owner), wants);
    }

    function handle(account: Account, wanted: Plugin[], handler: Handler, message: Message): RestReply | "drop" | "pass" | "changed" {
        if (!wanted.length) return "pass";
        let before = pack(message);
        let outcome: "pass" | "changed" = "pass";
        for (const plugin of wanted) {
            // One that ran before it can have stopped it by failing
            const context = account.runners.get(plugin)?.context;
            if (!context) continue;
            try {
                const result = (plugin[handler] as (message: Message, context: Context) => unknown)(message, context);
                if (result instanceof Promise) result.catch(error => fail(plugin, error));
                else if (result === false && handler !== "onResponse") return "drop";
                else if (result && handler === "onRequest") return result as RestReply;

                const after = pack(message);
                if (!after.equals(before)) outcome = "changed";
                before = after;
            } catch (error) {
                restore(message, before);
                fail(plugin, error);
            }
        }
        return outcome;
    }

    function sendTo(account: Account, frame: Frame) {
        if (frame.op === PRESENCE) account.shown = copyTerm(frame.d);
        account.link?.send(frame);
    }

    /** Shows the client's presence to the plugins that run now. Returns what they made of it. */
    function handlePresence(account: Account, frame: Frame) {
        const outcome = handle(account, wantingSend(account, PRESENCE), "onSend", frame);
        const isSame = outcome === "drop" || isDeepStrictEqual(account.shown, frame.d);
        if (!isSame) account.shown = copyTerm(frame.d);
        return { outcome: outcome as "pass" | "changed" | "drop", isSame };
    }

    /** For when plugins were started, stopped or changed. Without it a status they set would stay until the client's next one. */
    function refreshPresence(account: Account) {
        if (!account.isSignedIn || !account.link || account.presence === null) return;
        const frame: Frame = { op: PRESENCE, d: copyTerm(account.presence) };
        if (!handlePresence(account, frame).isSame) account.link.send(frame);
    }

    function handleRest(handler: "onRequest" | "onResponse", message: RestRequest | RestResponse, owner?: string | null) {
        const wanted = wantingRest(handler, message.method, message.route, owner);
        return wanted.length ? handle(accountOf(owner), wanted, handler, message) : "pass";
    }

    function setCaller(call: Caller, owner?: string | null) {
        const account = findAccount(owner);
        // Before the sign-in there is no session to call with
        if (owner === null || !account || !account.link && account.sessionId === null) return;
        account.caller = call;
        account.callerArrived.resolve();
    }

    function reload() {
        const stored = read();
        let isPresenceOld = false;
        isReloading = true;
        for (const plugin of plugins) {
            const { enabled: isEnabled, ...own } = stored[plugin.name] ?? {};
            const newValues = readValues(plugin.settings ?? {}, own);
            const areChanged = !isDeepStrictEqual(newValues, values.get(plugin));
            values.set(plugin, newValues);
            if (plugin.sends?.includes(PRESENCE) && (areChanged || enabled.has(plugin) !== (isEnabled === true))) isPresenceOld = true;

            if (isEnabled !== true) {
                enabled.delete(plugin);
                for (const account of accounts) stop(account, plugin);
                failures.delete(plugin);
            } else if (!enabled.has(plugin)) {
                enabled.add(plugin);
                for (const account of accounts) start(account, plugin);
            } else if (areChanged) {
                for (const { runners } of accounts) {
                    const runner = runners.get(plugin);
                    if (runner) guard(plugin, () => plugin.onSettingsChange?.(runner.context));
                }
            }
        }
        isReloading = false;
        if (isPresenceOld) accounts.forEach(refreshPresence);
    }

    reload();

    return {
        /**
         * Also wants a request without a body while plugins have no way yet to call Discord's API. `owner` is `ownerOf` the
         * request's token, or null without one.
         */
        wantsRequest(method: string, route: string, owner?: string | null) {
            const account = findAccount(owner);
            return method === "GET" && owner !== null && !!account?.link && !account.caller || wantingRest("onRequest", method, route, owner).length > 0;
        },
        /** Also wants the answer to a new password, as it has a new token. */
        wantsResponse(method: string, route: string, owner?: string | null) {
            return method === "PATCH" && route === "/users/@me" || wantingRest("onResponse", method, route, owner).length > 0;
        },
        request(request: RestRequest, call: Caller, owner?: string | null) {
            setCaller(call, owner);
            // Many settings of the account ask for the password. A new one is answered with a new account token
            if (typeof request.body?.password === "string") return "pass";
            return handleRest("onRequest", request, owner);
        },
        response(response: RestResponse, call: Caller, owner?: string | null) {
            setCaller(call, owner);
            if (typeof response.body?.token === "string") {
                if (owner) findAccount(owner)?.owners.add(ownerOf(response.body.token));
                return "pass";
            }
            return handleRest("onResponse", response, owner) as "pass" | "changed";
        },
        /** Starts the plugins for a new gateway connection. */
        open(link: Link) {
            let account = [...accounts].find(other => !other.link && other.sessionId === null) ?? addAccount(link);
            let owner: string | null = null;
            account.link = link;

            function resume(sessionId: unknown) {
                const known = [...accounts].find(other => other !== account && other.sessionId !== null && other.sessionId === sessionId);
                if (!known) return;
                removeAccount(account);
                clearTimeout(known.expiry);
                // The last one is the current one
                accounts.delete(known);
                accounts.add(known);
                account = known;
                account.link = link;
                account.isSignedIn = false;
            }

            function signIn(d: any) {
                if (d?.user?.id == null) return;
                // The client could not resume, so what plugins know is out of date
                if (account.sessionId !== null) {
                    const { presence, shown, isSignedIn } = account;
                    account.link = null;
                    removeAccount(account);
                    account = addAccount(link);
                    if (owner !== null) account.owners.add(owner);
                    // It came with Identify
                    if (!isSignedIn) Object.assign(account, { presence, shown });
                }
                account.selfId = String(d.user.id);
                account.sessionId = String(d.session_id);
                for (const other of accounts) {
                    if (!other.link && other.selfId === account.selfId) removeAccount(other);
                }
            }

            /** `d` only has the presence of an Identify, so that the hub does not get the token. */
            function identify(d: any) {
                account.isSignedIn = false;
                account.presence = account.shown = null;
                // Discord shows the saved status when it gets an unknown one
                if (typeof d?.presence?.status !== "string" || d.presence.status === "unknown") return "pass";
                account.presence = copyTerm(d.presence);
                const frame: Frame = { op: PRESENCE, d: d.presence };
                const { outcome } = handlePresence(account, frame);
                d.presence = outcome === "drop" ? undefined : frame.d;
                return outcome === "pass" ? "pass" : "changed";
            }

            return {
                wantsDispatch(t: string) {
                    return t === "READY" || t === "RESUMED" || wantingDispatch(account, t).length > 0;
                },
                /**
                 * Wants Resume for the name of the session in it. Neither Identify nor Resume gets to a plugin. `onSend` also
                 * takes every presence (op 3), and `{ presence }` of an Identify, whether or not a plugin wants them now.
                 */
                wantsSend(op: number) {
                    return op === RESUME || wantingSend(account, op).length > 0;
                },
                onDispatch(frame: Frame) {
                    // Discord may replace the account token here
                    const newToken = frame.t === "READY" ? frame.d?.auth_token : undefined;
                    if (newToken !== undefined) delete frame.d.auth_token;
                    if (frame.t === "READY") signIn(frame.d);
                    if (typeof newToken === "string") account.owners.add(ownerOf(newToken));
                    const outcome = handle(account, wantingDispatch(account, frame.t ?? ""), "onDispatch", frame);
                    if (newToken !== undefined) frame.d.auth_token = newToken;
                    if (frame.t === "READY" || frame.t === "RESUMED") {
                        account.isSignedIn = true;
                        account.waiting.splice(0).forEach(waiting => sendTo(account, waiting));
                        refreshPresence(account);
                    }
                    return outcome as "pass" | "changed" | "drop";
                },
                onSend(frame: Frame) {
                    if (frame.op === IDENTIFY) return identify(frame.d);
                    if (frame.op === RESUME) resume(frame.d?.session_id);
                    if (frame.op === PRESENCE) {
                        account.presence = copyTerm(frame.d);
                        return handlePresence(account, frame).outcome;
                    }
                    return handle(account, wantingSend(account, frame.op), "onSend", frame) as "pass" | "changed" | "drop";
                },
                /** Says whose account this is, with `ownerOf` the token in Identify or Resume. */
                belongsTo(newOwner: string) {
                    owner = newOwner;
                    account.owners.add(owner);
                },
                call(caller: Caller) {
                    account.caller = caller;
                    account.callerArrived.resolve();
                },
                /** The connection ended. The plugins go on for a while, as the client usually resumes on a new one. */
                close() {
                    // Another connection may have resumed it already
                    if (account.link !== link) return;
                    account.link = null;
                    account.isSignedIn = false;
                    const { sessionId } = account;
                    if (sessionId === null) removeAccount(account);
                    else account.expiry = setTimeout(removeAccount, RESUMABLE_MS, account);
                }
            };
        },
        /** Applies changed settings, and starts and stops plugins. */
        reload,
        close() {
            for (const account of accounts) removeAccount(account);
        }
    };
}
