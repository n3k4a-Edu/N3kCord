/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin } from "../engine/types.ts";
import { get, perAccount } from "./_shared.ts";

interface Session { id_hash: string; approx_last_used_time: string; client_info: { os: string; platform: string; location: string; }; }
type Saved = Record<string, { name: string; isNew: boolean; }>;

/** The client signs in anew after a lost connection too, which says nothing about devices. */
const CHECK_GAP_MS = 60 * 60_000;
const NO_ANSWER = "Discord did not give your devices. Try again in a few seconds.";

const stateOf = perAccount(() => ({ listed: [] as Session[], check: Promise.resolve() }));
const keyOf = ({ selfId }: Context<any>) => `sessions of ${selfId}`;
const checkKeyOf = ({ selfId }: Context<any>) => `last check of ${selfId}`;
const nameOf = ({ client_info: { os, platform } }: Session) => [os, platform].filter(Boolean).join(" \xb7 ") || "Unknown device";

async function load(context: Context<any>): Promise<Session[] | null> {
    const sessions = (await get(context, "/auth/sessions"))?.user_sessions;
    const known = Array.isArray(sessions) ? sessions.filter(session => session?.client_info) : [];
    // This device is always there, so an empty list is no answer, and must not make the names go away
    return known.length ? known : null;
}

/** Remembers the sessions that are there now and forgets the others. */
function save(context: Context<any>, sessions: Session[], known: Saved, isNew: (id: string) => boolean) {
    context.store.set(keyOf(context), Object.fromEntries(sessions.map(({ id_hash: id }) => [id, { name: known[id]?.name ?? "", isNew: isNew(id) }])));
}

async function checkNew(context: Context<any>) {
    const sessions = await load(context);
    if (!sessions) return;
    context.store.set(checkKeyOf(context), Date.now());
    // Everything would be new the first time
    const known: Saved | undefined = context.store.get(keyOf(context));
    const added = known ? sessions.filter(({ id_hash: id }) => !known[id]) : [];
    save(context, sessions, known ?? {}, id => !!known && (known[id]?.isNew ?? true));
    for (const session of added) context.notify("New session", [nameOf(session), session.client_info.location].filter(Boolean).join("\n"));
}

export default definePhoenixPlugin({
    name: "BetterSessions",
    description: "Send .sessions to see your devices with exact times, and .sessionname to give one a name of your own. It can also tell you about devices it has not seen before, when Discord starts or says that a login changed. Commands instead of changes to the Devices page, and no check every few minutes",
    authors: ["n3k4a-Edu", "amia"],
    vencord: "BetterSessions",
    automatic: "Looks at your list of devices when Discord starts or a login changes",
    settings: {
        notifyNew: {
            type: "boolean",
            description: "Look at your devices when Discord starts or says that a login changed, and show a notification for new ones",
            default: true
        }
    },
    dispatches: ["READY", "AUTH_SESSION_CHANGE"],

    onDispatch({ t }, context) {
        if (!context.settings.notifyNew) return;
        // Only a check that got an answer counts, so that no new device is missed
        if (t === "READY" && Math.abs(Date.now() - (context.store.get(checkKeyOf(context)) ?? 0)) < CHECK_GAP_MS) return;
        const state = stateOf(context);
        // One after another, so that a device is not reported twice
        state.check = state.check.then(() => checkNew(context)).catch(() => context.log("Could not look for new devices"));
    },

    commands: [
        {
            name: "sessions",
            description: "Shows the devices on which you are signed in",
            async run(_args, context) {
                const sessions = await load(context);
                if (!sessions) return NO_ANSWER;
                const known: Saved = context.store.get(keyOf(context)) ?? {}, isFirst = !Object.keys(known).length;
                stateOf(context).listed = sessions;
                save(context, sessions, known, () => false);
                return sessions.map((session, i) => {
                    const { name, isNew = true } = known[session.id_hash] ?? {};
                    const used = Math.floor(Date.parse(session.approx_last_used_time) / 1000);
                    return [
                        `${i + 1}. ${name ? `**${name}** (${nameOf(session)})` : `**${nameOf(session)}**`}${isNew && !isFirst ? " `NEW`" : ""}`,
                        `${session.client_info.location || "Unknown place"} \xb7 <t:${used}:F>`
                    ].join("\n   ");
                }).join("\n");
            }
        },
        {
            name: "sessionname",
            description: "Names a device by its number in .sessions. Without a name it gets its own one back",
            options: "<number> [name]",
            run([number, ...words], context) {
                const session = stateOf(context).listed[Number(number) - 1];
                if (!/^\d+$/.test(number ?? "")) return false;
                if (!session) return "Send `.sessions` first, and use a number from its answer.";
                const name = words.join(" ");
                const known: Saved = context.store.get(keyOf(context)) ?? {};
                context.store.set(keyOf(context), { ...known, [session.id_hash]: { name, isNew: false } });
                return name ? `${nameOf(session)} is now called **${name}**.` : `${nameOf(session)} has no name of yours any more.`;
            }
        }
    ]
});
