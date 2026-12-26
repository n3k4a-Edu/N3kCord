/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { deserialize, serialize } from "node:v8";

import { CACHE_EVENTS, createCache } from "./cache.ts";
import { parseCommand, privateMessages, problemWith, SENT_MESSAGES } from "./commands.ts";
import { copyTerm, withBigintIds } from "./etf.ts";
import { type Answered, type Asked, asUser, byItself, clock, createRequestGuard, LIMITS, noteRefusal } from "./requests.ts";
import type { About, Answer, Command, CommandMessage, Context, Frame, OverlayItem, PhoenixPlugin, RestReply, RestRequest, RestResponse, Settings } from "./types.ts";

/** Calls Discord's API with the headers of the client that is connected now. */
export type Caller = (method: string, route: string, body?: unknown) => Promise<Answered>;
/** Names the account that a token belongs to, without keeping the token. */
export const ownerOf = (token: string) => createHash("sha256").update(token).digest("base64");
/** The two ends of a gateway connection. */
export interface Link { send(frame: Frame): void; dispatch(frame: Frame): void; }
/** What the app draws above Phoenix for each plugin. `clear` removes everything of a plugin. */
export interface OverlayHost { show(plugin: string, item: OverlayItem): void; hide(plugin: string, id: string): void; clear(plugin: string): void; }
/** Where the plugins' own files are kept, by plugin name. */
export interface Files { read(plugin: string): Record<string, unknown>; write(plugin: string, data: Record<string, unknown>): void; }
export type Stored = Record<string, { enabled?: boolean; } & Record<string, unknown>>;
export type Hub = ReturnType<typeof createHub>;
export type Session = ReturnType<Hub["open"]>;

type Plugin = PhoenixPlugin<any>;
type Handler = "onSend" | "onDispatch" | "onRequest" | "onResponse";
type Message = Frame | RestRequest | RestResponse;
/** What plugins made of a message. An object is an answer in the place of Discord's. */
export type Verdict = RestReply | "drop" | "pass" | "changed";

interface Runner {
    context: Context<any>;
    timers: Set<NodeJS.Timeout>;
    /** What it shows in the overlay, by id. */
    items: Map<string, OverlayItem>;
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
    /** Answers of commands that were ready while the client was not connected. */
    unsaid: { t: string; d: unknown; }[];
    runners: Map<Plugin, Runner>;
    /** Also those of plugins that stopped, for messages that wait while the client signs in anew. */
    contexts: Map<Plugin, Context<any>>;
    caller: Caller | null;
    /** Whose token `caller` uses, by `ownerOf`. */
    callerOwner: string | null;
    /** The one that Discord no longer accepts. */
    refusedOwner: string | null;
    callerArrived: PromiseWithResolvers<void>;
    expiry?: NodeJS.Timeout;
    /** The client's own presence. It lasts until the next one, so it is sent again when plugins would now change it differently. */
    presence: unknown;
    /** The presence that Discord has. */
    shown: unknown;
    /** When plugins last sent one by themselves, and what sends the next one. */
    presenceAt: number;
    presenceTimer?: NodeJS.Timeout;
    /** When plugins asked for members in the last minute. */
    memberTimes: number[];
    learned: ReturnType<typeof createCache>;
    /** Whether ids are numbers on its gateway connection, as they are in ETF. */
    usesBigints: boolean;
    /** The last request of each kind that a plugin still works on. A later one waits, so that messages arrive in the order they were sent. */
    queues: Map<string, Promise<unknown>>;
}

const IDENTIFY = 2;
const PRESENCE = 3;
const RESUME = 6;
const REQUEST_GUILD_MEMBERS = 8;
/** What a person does, for which plugins may ask Discord something: sending a message and joining a server. */
const BY_PERSON = /^(?:POST \/(?:channels\/\d+\/messages|invites\/[^/]+)|PUT \/guilds\/\d+\/members\/@me)$/;
/** A plugin is stopped when it fails this often in this time. */
const MAX_FAILURES = 3;
const FAILURE_MS = 10 * 60_000;
const RESUMABLE_MS = 5 * 60_000;
/** How long a REST message waits for the promises of plugins. */
const MAX_WAIT_MS = 10_000;
/** After this long the user is told that a command still runs. */
const COMMAND_WAIT_MS = 5000;
const LATE = Symbol();
/** The plugin that may switch others. */
const SWITCHER = "VencordToolbox";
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

/** Resolves to LATE when the work takes longer. */
async function inTime<T>(work: Promise<T>, ms: number) {
    const { promise, resolve } = Promise.withResolvers<typeof LATE>();
    const timer = setTimeout(resolve, ms, LATE);
    try {
        return await Promise.race([work, promise]);
    } finally {
        clearTimeout(timer);
    }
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
export function createHub({ plugins, read, notify, log, overlay, files, client = () => null, about = {}, setEnabled, limits = LIMITS }: {
    plugins: Plugin[];
    read(): Stored;
    notify(title: string, body: string): void;
    log(text: string): void;
    overlay?: OverlayHost;
    /** Without it, what plugins store is gone after a restart. */
    files?: Files;
    about?: About;
    /** The process id of Phoenix. */
    client?(): number | null;
    /** Saves the switch of a plugin and calls `reload`. */
    setEnabled?(plugin: string, enabled: boolean): void;
    /** Tests set others. */
    limits?: typeof LIMITS;
}) {
    const requests = createRequestGuard({ log, notify, limits });
    const accounts = new Set<Account>();
    const enabled = new Set<Plugin>();
    const values = new Map<Plugin, Record<string, unknown>>();
    /** When each plugin failed lately, and those that were stopped for it. */
    const failures = new Map<Plugin, number[]>(), stopped = new Set<Plugin>();
    const stores = new Map<Plugin, Record<string, unknown>>();
    const hasCache = plugins.some(plugin => plugin.needsCache);
    let isReloading = false;

    function storeOf(plugin: Plugin) {
        if (!stores.has(plugin)) stores.set(plugin, files?.read(plugin.name) ?? {});
        return stores.get(plugin)!;
    }

    const isOn = (plugin: Plugin) => enabled.has(plugin) && !stopped.has(plugin);
    const commandsIn = (plugin: Plugin) => plugin.commands ?? [];
    const listPlugins = () => plugins.map(plugin => ({
        name: plugin.name,
        description: plugin.description,
        enabled: enabled.has(plugin),
        running: isOn(plugin),
        commands: commandsIn(plugin).map(({ name, description, options }) => ({ name, description, options }))
    }));

    function fail(plugin: Plugin, error: unknown) {
        log(`${plugin.name} failed: ${describe(error)}`);
        if (stopped.has(plugin)) return;
        const now = clock(), times = [...(failures.get(plugin) ?? []).filter(at => at > now - FAILURE_MS), now];
        failures.set(plugin, times);
        if (times.length < MAX_FAILURES) return;
        // First, as it can fail again while it stops
        stopped.add(plugin);
        log(`${plugin.name} failed ${times.length} times and is stopped`);
        for (const account of accounts) stop(account, plugin);
        // Not now, as this may be in the middle of a message
        queueMicrotask(() => accounts.forEach(refreshPresence));
        notify("N3kCord", `${plugin.name} was stopped after errors. Turn it off and on to start it again.`);
    }

    function guard(plugin: Plugin, run: () => unknown) {
        try {
            const result = run();
            if (result instanceof Promise) result.catch(error => fail(plugin, error));
        } catch (error) {
            fail(plugin, error);
        }
    }

    /** There is one overlay for all accounts. The one that connected last is in front, and one that the client left is not there. */
    function draw(plugin: Plugin, id: string) {
        const all = [...accounts], isLeft = all.some(({ link, selfId }) => link && selfId !== null);
        const item = all.filter(({ link }) => link || !isLeft).map(({ runners }) => runners.get(plugin)?.items.get(id)).findLast(Boolean);
        if (item) overlay?.show(plugin.name, item);
        else overlay?.hide(plugin.name, id);
    }
    function drawAll() {
        for (const { runners } of accounts) for (const [plugin, { items }] of runners) for (const id of items.keys()) draw(plugin, id);
    }

    function start(account: Account, plugin: Plugin) {
        if (stopped.has(plugin)) return;
        const timers: Runner["timers"] = new Set(), items: Runner["items"] = new Map();
        const isRunning = () => account.runners.get(plugin)?.context === context;
        const context: Context<any> = {
            get settings() { return values.get(plugin) as any; },
            get selfId() { return account.selfId; },
            // Missing instead of empty, so that a forgotten needsCache shows in the first test
            cache: plugin.needsCache ? account.learned.cache : undefined!,
            store: {
                get: key => structuredClone(storeOf(plugin)[key]),
                set(key, value) {
                    const data = storeOf(plugin);
                    data[key] = structuredClone(value);
                    files?.write(plugin.name, data);
                }
            },
            overlay: {
                show(item) {
                    if (!isRunning()) return;
                    items.set(item.id, item);
                    draw(plugin, item.id);
                },
                hide(id) {
                    if (isRunning() && items.delete(id)) draw(plugin, id);
                }
            },
            engine: {
                about,
                get client() { return client(); },
                plugins: listPlugins,
                setEnabled(name, isEnabled) {
                    if (plugin.name !== SWITCHER || !setEnabled || !plugins.some(other => other.name === name)) return false;
                    setEnabled(name, isEnabled);
                    return true;
                }
            },
            send(op, d) {
                if (!isRunning()) return;
                // All plugins are shown the presence once more at the end, and Discord allows only a few
                if (isReloading && op === PRESENCE && plugin.sends?.includes(PRESENCE) && account.presence !== null) return;
                if (op !== PRESENCE && op !== REQUEST_GUILD_MEMBERS) return log(`${plugin.name} may not send gateway message ${op}`);
                if (account.isSignedIn) return sendTo(account, { op, d });
                keep(account, { op, d });
            },
            dispatch(t, d) {
                if (isRunning()) show(account, t, d);
            },
            async rest(method, route, body) {
                if (account.refusedOwner !== null) {
                    noteRefusal("Discord no longer accepts this session. Restart Discord, or sign in again.");
                    throw new Error("Discord no longer accepts this session");
                }
                if (!account.caller) await account.callerArrived.promise;
                return requests.send(plugin.name, method, route, () => {
                    const { caller, callerOwner } = account;
                    if (!isRunning() || !account.link || !caller) return null;
                    return caller(method, route, body).then(answer => {
                        // One with a code only asks for a second factor
                        if (answer.status === 401 && !answer.body?.code && account.caller === caller) {
                            account.caller = null;
                            account.refusedOwner = callerOwner ?? "";
                            account.callerArrived = Promise.withResolvers();
                        }
                        return answer;
                    });
                });
            },
            notify(title, body) {
                if (isRunning()) notify(title, body);
            },
            after(ms, run) {
                if (!isRunning()) return () => { };
                const timer = setTimeout(() => {
                    timers.delete(timer);
                    byItself(() => guard(plugin, run));
                }, Math.min(ms, MAX_TIMEOUT_MS));
                timers.add(timer);
                return () => {
                    timers.delete(timer);
                    clearTimeout(timer);
                };
            },
            log: text => log(`${plugin.name}: ${text}`)
        };
        account.contexts.set(plugin, context);
        account.runners.set(plugin, { context, timers, items });
        byItself(() => guard(plugin, () => plugin.start?.(context)));
    }

    function stop(account: Account, plugin: Plugin) {
        const runner = account.runners.get(plugin);
        if (!runner) return;
        guard(plugin, () => plugin.stop?.(runner.context));
        account.runners.delete(plugin);
        runner.timers.forEach(clearTimeout);
        if (!runner.items.size) return;
        if ([...accounts].some(({ runners }) => runners.has(plugin))) for (const id of runner.items.keys()) draw(plugin, id);
        else overlay?.clear(plugin.name);
    }

    const tellConnection = (account: Account, isOpen: boolean) =>
        account.runners.forEach(({ context }, plugin) => byItself(() => guard(plugin, () => plugin.onConnection?.(isOpen, context))));

    const show = (account: Account, t: string, d: unknown) =>
        account.link?.dispatch({ op: 0, t, s: null, d: account.usesBigints ? withBigintIds(d) : d });

    /** Like `show`, but what comes while the client reconnects is shown afterwards. */
    function tell(account: Account, t: string, d: unknown) {
        if (account.link && (account.isSignedIn || account.sessionId === null)) show(account, t, d);
        else account.unsaid.push({ t, d });
    }

    function addAccount(link: Link | null) {
        const account: Account = {
            owners: new Set(), selfId: null, sessionId: null, link, isSignedIn: false, waiting: [], unsaid: [],
            runners: new Map(), contexts: new Map(), caller: null, callerOwner: null, refusedOwner: null, callerArrived: Promise.withResolvers(),
            presence: null, shown: null, presenceAt: 0, memberTimes: [],
            learned: createCache(), usesBigints: false, queues: new Map()
        };
        accounts.add(account);
        for (const plugin of enabled) start(account, plugin);
        return account;
    }

    function removeAccount(account: Account) {
        clearTimeout(account.expiry);
        for (const plugin of plugins) stop(account, plugin);
        // A plugin may have sent one while it stopped
        clearTimeout(account.presenceTimer);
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
    const accountOf = (from?: Account | string | null) => from && typeof from === "object" ? from : findAccount(from) ?? addAccount(null);

    function wanting(account: Account, wants: (plugin: Plugin) => boolean | undefined) {
        return plugins.filter(plugin => account.runners.has(plugin) && wants(plugin));
    }

    const wantingSend = (account: Account, op: number) =>
        wanting(account, plugin => op !== IDENTIFY && op !== RESUME && !!plugin.onSend && plugin.sends?.includes(op));
    const wantingDispatch = (account: Account, t: string) =>
        wanting(account, plugin => !!plugin.onDispatch && plugin.dispatches?.includes(t));
    function wantingRest(handler: "onRequest" | "onResponse", method: string, route: string, from?: Account | string | null) {
        const wants = (plugin: Plugin) => {
            const pattern = handler === "onRequest" ? plugin.requests : plugin.responses;
            return !!plugin[handler] && !!pattern && `${method} ${route}`.search(pattern) !== -1;
        };
        // Not to start an account for nothing
        return SIGN_IN.test(route) || ![...enabled].some(wants) ? [] : wanting(accountOf(from), wants);
    }

    /** Only a handler for REST can wait, so for others this never returns a promise. */
    function handle(account: Account, wanted: Plugin[], handler: Handler, message: Message): Verdict | Promise<Verdict> {
        if (!wanted.length) return "pass";
        const canWait = handler === "onRequest" || handler === "onResponse";
        const end = clock() + MAX_WAIT_MS;
        // A plugin that took too long may still change what it was given, so that is not the message itself
        let own = canWait ? { ...message } : message;
        let before = pack(own);
        let outcome: "pass" | "changed" = "pass";

        function finish(verdict: Verdict) {
            if (canWait) Object.assign(message, own);
            return verdict;
        }
        function undo() {
            if (canWait) own = { ...own };
            restore(own, before);
        }
        /** Takes what a handler returned. Undefined when the message goes on to the next plugin. */
        function take(result: unknown): Verdict | undefined {
            if (result === false && handler !== "onResponse") return "drop";
            if (result && handler === "onRequest") return result as RestReply;
            const after = pack(own);
            if (!after.equals(before)) outcome = "changed";
            before = after;
        }

        async function wait(plugin: Plugin, work: Promise<unknown>, next: number): Promise<Verdict> {
            try {
                const result = await inTime(work, Math.max(end - clock(), 0));
                if (result === LATE) {
                    log(`${plugin.name} took too long`);
                    undo();
                } else {
                    const verdict = take(result);
                    if (verdict) return finish(verdict);
                }
            } catch (error) {
                undo();
                fail(plugin, error);
            }
            return goOn(next);
        }

        function goOn(from: number): Verdict | Promise<Verdict> {
            for (let i = from; i < wanted.length; i++) {
                const plugin = wanted[i];
                // One that ran before it can have stopped it by failing
                const context = isOn(plugin) && account.contexts.get(plugin);
                if (!context) continue;
                try {
                    const result = (plugin[handler] as (message: Message, context: Context) => unknown)(own, context);
                    if (result instanceof Promise && canWait) return wait(plugin, result, i + 1);
                    if (result instanceof Promise) result.catch(error => fail(plugin, error));
                    const verdict = take(result instanceof Promise ? undefined : result);
                    if (verdict) return finish(verdict);
                } catch (error) {
                    undo();
                    fail(plugin, error);
                }
            }
            return finish(outcome);
        }
        return goOn(0);
    }

    /** Runs a command that the user sent as a message. Returns null if it is none of a running plugin. */
    function runCommand(account: Account, { method, route, body }: RestRequest): RestReply | Promise<RestReply> | null {
        const parsed = SENT_MESSAGES.test(`${method} ${route}`) ? parseCommand(body?.content) : null;
        const plugin = parsed && wanting(account, other => commandsIn(other).some(({ name }) => name === parsed.name))[0];
        if (!plugin) {
            // Discord would show it to everyone in the channel
            const broken = parsed && [...stopped].find(other => commandsIn(other).some(({ name }) => name === parsed.name));
            if (!broken) return null;
            const [first] = privateMessages(route.split("/")[2], `\`.${parsed.name}\` was not run, as ${broken.name} was stopped after errors. Turn it off and on in N3kCord to start it again.`);
            return { status: 200, body: { ...first, nonce: body.nonce } };
        }
        const command: Command<any> = commandsIn(plugin).find(({ name }) => name === parsed.name)!;
        const channelId = route.split("/")[2], guildId = account.learned.cache.channels.get(channelId)?.guild_id;
        const message: CommandMessage = {
            channelId, text: parsed.text, replyTo: body.message_reference?.message_id == null ? null : String(body.message_reference.message_id), body,
            send: own => pass(method, route, own),
            edit: (id, own) => pass("PATCH", `${route}/${id}`, own)
        };

        async function pass(method: string, route: string, own: Record<string, unknown>): Promise<RestReply> {
            const context = account.runners.get(plugin!)?.context;
            if (!context) throw new Error("The plugin was stopped");
            const sent: RestRequest = { method, route, query: new URLSearchParams(), body: structuredClone(own) };
            const verdict = await handleRest("onRequest", sent, account);
            if (typeof verdict === "object") return verdict;
            return verdict === "drop" ? { status: 204, body: null } : context.rest(method, route, sent.body);
        }

        const started: Asked = {};
        const toGateway = (shown: object) => ({ ...shown, ...guildId && { guild_id: guildId } });
        /** Adds why Discord was not asked, unless the plugin said so. */
        function withRefusal(answer: Exclude<Answer, false>): Exclude<Answer, false> {
            const { content = "", embeds = [] } = typeof answer === "string" ? { content: answer } : answer, { refusal } = started;
            if (!refusal || [content, ...embeds.map(({ description }) => description)].some(text => text?.includes(refusal))) return answer;
            const text = `${content}\n-# ${refusal}`.trim();
            return typeof answer === "string" ? text : { ...answer, content: text };
        }
        function messagesOf(answer: Answer) {
            const text = withRefusal(answer === false ? problemWith(command, "--help", null)! : answer);
            const [first, ...others] = privateMessages(channelId, text);
            others.forEach(other => tell(account, "MESSAGE_CREATE", toGateway(other)));
            return first;
        }
        const reply = (first: object): RestReply => ({ status: 200, body: { ...first, nonce: body.nonce } });
        function broken(error: unknown) {
            // Not counted as a failure, as it is often only the connection
            log(`${plugin!.name} failed: ${describe(error)}`);
            return messagesOf(`\`.${command.name}\` did not work. Try again in a few seconds.`);
        }

        const problem = problemWith(command, message.text, message.replyTo);
        if (problem !== null) return reply(messagesOf(problem));
        try {
            const answer = asUser(() => command.run(parsed.args, account.runners.get(plugin)!.context, message), started);
            if (!(answer instanceof Promise)) return reply(messagesOf(answer));
            const work = answer.then(messagesOf).catch(broken);
            return inTime(work, COMMAND_WAIT_MS).then(first => {
                if (first !== LATE) return reply(first);
                const placeholder = messagesOf(`\`.${command.name}\` is still working. The answer comes here.`);
                work.then(late => tell(account, "MESSAGE_UPDATE", toGateway({ ...late, id: placeholder.id })));
                return reply(placeholder);
            });
        } catch (error) {
            return reply(broken(error));
        }
    }

    /** Keeps a message until the client is signed in. Discord only needs the newest presence. */
    function keep(account: Account, frame: Frame) {
        if (frame.op === PRESENCE) account.waiting = account.waiting.filter(({ op }) => op !== PRESENCE);
        account.waiting.push(frame);
    }

    function sendTo(account: Account, frame: Frame) {
        const now = clock();
        if (frame.op === REQUEST_GUILD_MEMBERS) {
            account.memberTimes = account.memberTimes.filter(at => at > now - 60_000);
            if (account.memberTimes.length >= limits.memberRequests) return log("Plugins asked for members often enough for now");
            account.memberTimes.push(now);
            account.link?.send(frame);
            return;
        }
        clearTimeout(account.presenceTimer);
        const send = () => {
            if (!account.isSignedIn) return keep(account, frame);
            account.presenceAt = clock();
            account.shown = copyTerm(frame.d);
            account.link?.send(frame);
        };
        const left = account.presenceAt + limits.presenceGap - now;
        if (left > 0) account.presenceTimer = setTimeout(send, left);
        else send();
    }

    /** Shows the client's presence to the plugins that run now. Returns what they made of it. */
    function handlePresence(account: Account, frame: Frame) {
        const outcome = handle(account, wantingSend(account, PRESENCE), "onSend", frame) as "pass" | "changed" | "drop";
        if (outcome !== "drop") account.shown = copyTerm(frame.d);
        return outcome;
    }

    /** For when plugins were started, stopped or changed. Without it a status they set would stay until the client's next one. */
    function refreshPresence(account: Account) {
        if (!account.isSignedIn || !account.link || account.presence === null) return;
        const frame: Frame = { op: PRESENCE, d: copyTerm(account.presence) };
        if (handle(account, wantingSend(account, PRESENCE), "onSend", frame) === "drop") return;
        clearTimeout(account.presenceTimer);
        if (!isDeepStrictEqual(account.shown, frame.d)) sendTo(account, frame);
    }

    function handleRest(handler: "onRequest" | "onResponse", message: RestRequest | RestResponse, from?: Account | string | null) {
        const wanted = wantingRest(handler, message.method, message.route, from);
        if (!wanted.length) return "pass";
        const account = accountOf(from);
        const { queues } = account, kind = `${message.method} ${message.route}`;
        const work = () => handle(account, wanted, handler, message), run = () => BY_PERSON.test(kind) ? asUser(work) : work();
        if (handler === "onResponse" || message.method === "GET") return run();
        const result = queues.get(kind)?.then(run) ?? run();
        if (result instanceof Promise) {
            const done = result.then(() => {
                if (queues.get(kind) === done) queues.delete(kind);
            });
            queues.set(kind, done);
        }
        return result;
    }

    function setCaller(call: Caller, owner?: string | null) {
        const account = findAccount(owner);
        // Before the sign-in there is no session to call with
        if (owner === null || !account || !account.link && account.sessionId === null) return;
        if (account.refusedOwner !== null && owner === account.refusedOwner) return;
        account.refusedOwner = null;
        account.callerOwner = owner ?? null;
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
                const wasOn = enabled.delete(plugin);
                for (const account of accounts) stop(account, plugin);
                if (wasOn && plugin.forget) guard(plugin, () => plugin.forget!());
                failures.delete(plugin);
                stopped.delete(plugin);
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

    const wantsCommand = (method: string, route: string, owner?: string | null) =>
        SENT_MESSAGES.test(`${method} ${route}`) && [...enabled].some(plugin => plugin.commands?.length) && ([...stopped].some(plugin => plugin.commands?.length) || wanting(accountOf(owner), plugin => !!plugin.commands?.length).length > 0);

    return {
        /**
         * Also wants a request without a body while plugins have no way yet to call Discord's API. `owner` is `ownerOf` the
         * request's token, or null without one.
         */
        wantsRequest(method: string, route: string, owner?: string | null) {
            const account = findAccount(owner);
            return method === "GET" && owner !== null && !!account?.link && !account.caller
                || wantsCommand(method, route, owner) || wantingRest("onRequest", method, route, owner).length > 0;
        },
        /** Also wants the answer to a new password, as it has a new token. */
        wantsResponse(method: string, route: string, owner?: string | null) {
            return method === "PATCH" && route === "/users/@me" || wantingRest("onResponse", method, route, owner).length > 0;
        },
        /** Returns a promise when a plugin does. */
        request(request: RestRequest, call: Caller, owner?: string | null): Verdict | Promise<Verdict> {
            setCaller(call, owner);
            // Many settings of the account ask for the password. A new one is answered with a new account token
            if (typeof request.body?.password === "string") return "pass";
            return wantsCommand(request.method, request.route, owner) && runCommand(accountOf(owner), request)
                || handleRest("onRequest", request, owner);
        },
        response(response: RestResponse, call: Caller, owner?: string | null): "pass" | "changed" | Promise<"pass" | "changed"> {
            setCaller(call, owner);
            if (typeof response.body?.token === "string") {
                if (owner) findAccount(owner)?.owners.add(ownerOf(response.body.token));
                return "pass";
            }
            return handleRest("onResponse", response, owner) as "pass" | "changed" | Promise<"pass" | "changed">;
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
                drawAll();
            }

            function learn({ t, d }: Frame) {
                try {
                    account.learned.learn(t!, d);
                } catch (error) {
                    log(`Could not remember ${t}: ${describe(error)}`);
                }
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
                account.usesBigints = typeof d.user.id !== "string";
                account.sessionId = String(d.session_id);
                for (const other of accounts) {
                    if (!other.link && other.selfId === account.selfId) removeAccount(other);
                }
                drawAll();
            }

            /** `d` only has the presence of an Identify, so that the hub does not get the token. */
            function identify(d: any) {
                account.isSignedIn = false;
                account.presence = account.shown = null;
                // Discord shows the saved status when it gets an unknown one
                if (typeof d?.presence?.status !== "string" || d.presence.status === "unknown") return "pass";
                account.presence = copyTerm(d.presence);
                const frame: Frame = { op: PRESENCE, d: d.presence };
                const outcome = handlePresence(account, frame);
                d.presence = outcome === "drop" ? undefined : frame.d;
                return outcome === "pass" ? "pass" : "changed";
            }

            return {
                wantsDispatch(t: string) {
                    return t === "READY" || t === "RESUMED" || hasCache && CACHE_EVENTS.has(t) || wantingDispatch(account, t).length > 0;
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
                    if (hasCache && CACHE_EVENTS.has(frame.t ?? "")) learn(frame);
                    const outcome = handle(account, wantingDispatch(account, frame.t ?? ""), "onDispatch", frame);
                    if (newToken !== undefined) frame.d.auth_token = newToken;
                    if (frame.t === "READY" || frame.t === "RESUMED") {
                        account.isSignedIn = true;
                        if (frame.t === "RESUMED") tellConnection(account, true);
                        account.waiting.splice(0).forEach(waiting => sendTo(account, waiting));
                        account.unsaid.splice(0).forEach(({ t, d }) => show(account, t, d));
                        refreshPresence(account);
                    }
                    return outcome as "pass" | "changed" | "drop";
                },
                onSend(frame: Frame) {
                    if (frame.op === IDENTIFY) return identify(frame.d);
                    if (frame.op === RESUME) resume(frame.d?.session_id);
                    if (frame.op === PRESENCE) {
                        const { presenceTimer } = account;
                        account.presence = copyTerm(frame.d);
                        const outcome = handlePresence(account, frame);
                        // This one is newer than what plugins still wanted to send
                        if (outcome !== "drop") clearTimeout(presenceTimer);
                        return outcome;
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
                    tellConnection(account, false);
                    const { sessionId } = account;
                    if (sessionId === null) removeAccount(account);
                    else account.expiry = setTimeout(removeAccount, RESUMABLE_MS, account);
                    drawAll();
                }
            };
        },
        /** For when Discord asks the client itself to wait. */
        pause: requests.pause,
        /** Applies changed settings, and starts and stops plugins. */
        reload,
        close() {
            for (const account of accounts) removeAccount(account);
        }
    };
}
