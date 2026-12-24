/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin } from "../engine/types.ts";
import { perAccount } from "./_shared.ts";

const PRESENCE = 3;
const CLIENT_TIMEOUT = 10;

type State =
    | { is: "active"; }
    /** The client went idle at `at`, but Discord was not told. */
    | { is: "held"; since: unknown; at: number; }
    /** Discord shows idle. `back` has the client's own `since` once the user is back. */
    | { is: "idle"; since: unknown; back: { since: unknown; } | null; };

const accounts = perAccount(() => ({
    /** The user picked the idle status, so it is not auto-idle. */
    hasChosenIdle: false,
    state: { is: "active" } as State,
    /**
     * The client's newest presence. Plugins that run later change this same object, and ones that send it again do too,
     * so it always has what they show.
     */
    presence: null as any,
    cancelTimer: () => { }
}));

/** What a stopped context leaves to the one that replaces it at once when the client had to sign in again. */
const handedOver = new Map<string, ReturnType<typeof accounts>>();

type IdleContext = Context<typeof settings>;

const settings = {
    idleTimeout: {
        type: "number",
        description: "Minutes before you go idle (0 to disable auto-idle). Less than 10 works as 10",
        default: CLIENT_TIMEOUT,
        min: 0,
        max: 1440
    },
    remainInIdle: {
        type: "boolean",
        description: "When you come back to Discord, remain idle until you confirm you want to go online",
        default: true
    }
} as const;

function goIdle(context: IdleContext) {
    const account = accounts(context);
    const { state, presence } = account;
    if (state.is !== "held" || !presence) return;
    account.state = { is: "idle", since: state.since, back: null };
    // A later plugin may show another status, such as Do Not Disturb
    if (presence.status === "online") presence.status = "idle";
    presence.since = state.since;
    context.send(PRESENCE, presence);
}

function goOnline(context: IdleContext) {
    const account = accounts(context);
    const { state, presence } = account;
    if (state.is !== "idle" || !state.back || !presence) return false;
    account.state = { is: "active" };
    if (presence.status === "idle") presence.status = "online";
    presence.since = state.back.since;
    context.send(PRESENCE, presence);
    return true;
}

function startTimer(context: IdleContext) {
    const account = accounts(context);
    account.cancelTimer();
    if (account.state.is !== "held" || context.settings.idleTimeout === 0) return;
    const wait = (context.settings.idleTimeout - CLIENT_TIMEOUT) * 60_000 - (Date.now() - account.state.at);
    account.cancelTimer = context.after(Math.max(wait, 0), () => goIdle(context));
}

// Vencord changes the client's own idle timer. Here the presence is changed on its way to Discord, so the client still
// decides after its 10 minutes and only a longer wait is possible.
export default definePhoenixPlugin({
    name: "CustomIdle",
    description: "Allows you to set the time before Discord goes idle (or disable auto-idle). Only times longer than Discord's own 10 minutes work",
    authors: ["n3k4a-Edu", "newwares"],
    vencord: "CustomIdle",
    automatic: "Changes when Discord shows you as idle",
    settings,
    sends: [PRESENCE],
    dispatches: ["READY"],
    commands: [{
        name: "exitidle",
        description: "Goes online again after you were idle",
        run: (_args, context) => goOnline(context) ? "You are online again." : "You are not idle."
    }],

    onSend({ d }, context) {
        if (typeof d?.status !== "string") return;
        const account = accounts(context);
        const { state } = account;
        account.presence = d;

        const isIdle = d.status === "idle";
        const isAway = d.afk === true || d.since > 0;
        if (!isIdle || !isAway) {
            account.hasChosenIdle = isIdle;
            if (state.is === "idle" && d.status === "online" && context.settings.remainInIdle) {
                if (!state.back) context.notify("CustomIdle", "Welcome back! You are still idle. To go online, send .exitidle in any chat. Nobody else will see it.");
                state.back = { since: d.since };
                d.status = "idle";
                d.since = state.since;
                return;
            }
            account.cancelTimer();
            account.state = { is: "active" };
            return;
        }
        if (account.hasChosenIdle) return;

        const { idleTimeout } = context.settings;
        const since = d.since ?? null;
        if (state.is === "idle" || state.is === "active" && idleTimeout > 0 && idleTimeout <= CLIENT_TIMEOUT) {
            account.state = { is: "idle", since, back: null };
            return;
        }
        if (state.is === "held") {
            state.since = since;
        } else {
            account.state = { is: "held", since, at: Date.now() };
            startTimer(context);
        }
        // afk stays as it is: it decides when phone notifications start
        d.status = "online";
        d.since = 0;
    },

    onDispatch(_, context) {
        const last = handedOver.get(context.selfId!);
        if (!last) return;
        const account = accounts(context);
        account.hasChosenIdle = last.hasChosenIdle;
        account.state = last.state;
        startTimer(context);
    },

    onSettingsChange(context) {
        if (!context.settings.remainInIdle) goOnline(context);
        startTimer(context);
    },

    stop(context) {
        const { selfId } = context;
        if (selfId === null) return;
        handedOver.set(selfId, accounts(context));
        queueMicrotask(() => handedOver.delete(selfId));
    }
});
