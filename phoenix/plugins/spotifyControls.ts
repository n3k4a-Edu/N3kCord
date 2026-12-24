/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Answer, type Context, definePhoenixPlugin, type OverlayItem, type Settings } from "../engine/types.ts";
import { get, perAccount, refusalOf } from "./_shared.ts";
import { CORNERS, formatDuration, loadImage } from "./shared/overlay.ts";
import { spotifyTrack } from "./shared/spotify.ts";

const PLAYER = "https://api.spotify.com/v1/me/player";
const BAR_LENGTH = 16;
/** How far a track has to be before the previous command starts it again. */
const RESTART_MS = 3000;

const settings = {
    corner: {
        type: "select",
        description: "Where to show the track",
        default: "bottom-left",
        options: CORNERS
    },
    previousButtonRestartsTrack: {
        type: "boolean",
        description: "Restart currently playing track with .prev if playtime is >3s",
        default: true
    }
} satisfies Settings;
type SpotifyContext = Context<typeof settings>;

const accounts = perAccount(() => ({ token: null as string | null, revision: 0, cancel: () => { } }));

const spotify = spotifyTrack((_track, context) => draw(context));

/** The small version of a cover, which has the same address with another size in it. */
const smallCover = (url: string) => url.replace("/ab67616d0000b273", "/ab67616d00004851");

async function draw(context: SpotifyContext) {
    const account = accounts(context), revision = ++account.revision, track = spotify.current(context);
    account.cancel();
    if (!track) {
        context.overlay.hide("track");
        return context.overlay.hide("progress");
    }
    const image = track.cover ? await loadImage(smallCover(track.cover)) : null;
    if (revision !== account.revision) return;
    const place = context.settings.corner as OverlayItem["place"];
    context.overlay.show({ id: "track", place, text: [track.title, track.artists.join(", ")].filter(Boolean).join("\n"), ...image && { image } });
    if (track.start && track.end) tick(context, track.start, track.end, place);
    else context.overlay.hide("progress");
}

/** An item of its own, so that the cover is not drawn again every second. */
function tick(context: SpotifyContext, start: number, end: number, place: OverlayItem["place"]) {
    const length = Math.max(end - start, 1), at = Math.min(Math.max(Date.now() - start, 0), length);
    const done = Math.round(at / length * BAR_LENGTH);
    context.overlay.show({ id: "progress", place, text: `${formatDuration(at)} ${"─".repeat(done)}●${"─".repeat(BAR_LENGTH - done)} ${formatDuration(length)}` });
    if (at < length) accounts(context).cancel = context.after(1000 - at % 1000, () => tick(context, start, end, place));
}

/** What Discord's own Spotify controls use. Returns why it did not work, or null. */
async function loadToken(context: SpotifyContext) {
    const connections = await get(context, "/users/@me/connections");
    if (!Array.isArray(connections)) return "Discord did not give your connections. Try again in a few seconds.";
    const connection = connections.find(({ type, revoked }) => type === "spotify" && !revoked);
    if (!connection) return "Connect Spotify to your Discord account first, in Discord's settings under Connections.";
    const reply = await context.rest("GET", `/users/@me/connections/spotify/${encodeURIComponent(connection.id)}/access-token`);
    accounts(context).token = reply.body?.access_token ?? null;
    return refusalOf(reply) ?? (accounts(context).token ? null : "Discord did not give access to Spotify.");
}

/** Calls Spotify's player. Returns its answer, or a text that says why it refused. */
async function call(context: SpotifyContext, method: "GET" | "PUT" | "POST", route: string): Promise<any> {
    const account = accounts(context);
    const send = () => fetch(PLAYER + route, { method, headers: { Authorization: `Bearer ${account.token}` }, signal: AbortSignal.timeout(15_000) });
    let problem = account.token ? null : await loadToken(context);
    if (problem) return problem;
    let response = await send();
    if (response.status === 401) {
        // It is only good for an hour
        problem = await loadToken(context);
        if (problem) return problem;
        response = await send();
    }
    const body = await response.json().catch(() => null);
    if (response.ok) return typeof body === "object" ? body : null;
    if (response.status === 404) return "Spotify is not open on any of your devices, or has not played anything for a while.";
    return `Spotify refused this: ${body?.error?.message ?? `error ${response.status}`}`;
}

/** Does one thing and says that it is done, or why not. */
async function control(context: SpotifyContext, method: "PUT" | "POST", route: string, done: string): Promise<Answer> {
    const problem = await call(context, method, route);
    return typeof problem === "string" ? problem : done;
}

/** The player's shuffle and repeat, or a text that says why they are not known. */
async function stateOf(context: SpotifyContext) {
    return await call(context, "GET", "") ?? "Nothing is playing on Spotify.";
}

/** Milliseconds from text like 80, 1:20 or 1:02:03. */
function parseTime(text = "") {
    if (!/^\d{1,5}(?::[0-5]?\d){0,2}$/.test(text)) return null;
    return text.split(":").reduce((sum, part) => sum * 60 + Number(part), 0) * 1000;
}

const ONLY_PREMIUM = "Spotify allows this only with Premium";

// Vencord adds a player with buttons. The overlay cannot be clicked, so the buttons are commands.
export default definePhoenixPlugin({
    name: "SpotifyControls",
    description: `Shows what you play on Spotify in a corner of the window, with cover and progress, and controls it with .play, .pause, .next, .prev, .shuffle, .repeat, .volume and .seek. It has no buttons and is hidden while the music is paused. When you switch it on during a track, it starts with the next one. ${ONLY_PREMIUM}. Bots with the same commands do not get them while this is on`,
    authors: ["n3k4a-Edu", "Ven", "afn", "KraXen72", "Av32000", "nin0dev"],
    vencord: "SpotifyControls",
    settings,
    ...spotify.hooks,
    onSettingsChange: draw,

    commands: [
        {
            name: "play",
            description: `Goes on playing on Spotify. ${ONLY_PREMIUM}`,
            run: (_args, context) => control(context, "PUT", "/play", "Spotify plays.")
        },
        {
            name: "pause",
            description: `Pauses Spotify. ${ONLY_PREMIUM}`,
            run: (_args, context) => control(context, "PUT", "/pause", "Spotify is paused.")
        },
        {
            name: "next",
            description: `Plays the next track on Spotify. ${ONLY_PREMIUM}`,
            run: (_args, context) => control(context, "POST", "/next", "Skipped to the next track.")
        },
        {
            name: "prev",
            description: `Plays the previous track on Spotify, or this one from its start. ${ONLY_PREMIUM}`,
            run(_args, context) {
                const start = spotify.current(context)?.start;
                return context.settings.previousButtonRestartsTrack && start && Date.now() - start > RESTART_MS
                    ? control(context, "PUT", "/seek?position_ms=0", "Started the track again.")
                    : control(context, "POST", "/previous", "Went back to the previous track.");
            }
        },
        {
            name: "shuffle",
            description: `Switches shuffle on Spotify. ${ONLY_PREMIUM}`,
            options: "[on|off]",
            async run([wanted], context) {
                if (wanted && !["on", "off"].includes(wanted)) return false;
                const state = wanted ? { shuffle_state: wanted === "off" } : await stateOf(context);
                if (typeof state === "string") return state;
                return control(context, "PUT", `/shuffle?state=${!state.shuffle_state}`, `Shuffle is ${state.shuffle_state ? "off" : "on"}.`);
            }
        },
        {
            name: "repeat",
            description: `Repeats everything, one track or nothing on Spotify. ${ONLY_PREMIUM}`,
            options: "[all|track|off]",
            async run([wanted], context) {
                const next: Record<string, string> = { off: "all", context: "track", track: "off" };
                if (wanted && !Object.values(next).includes(wanted)) return false;
                const state = wanted ? null : await stateOf(context);
                if (typeof state === "string") return state;
                const mode = wanted ?? next[state.repeat_state] ?? "all";
                return control(context, "PUT", `/repeat?state=${mode === "all" ? "context" : mode}`, `Repeat is ${mode === "all" ? "on" : mode === "track" ? "on for this track" : "off"}.`);
            }
        },
        {
            name: "volume",
            description: `Sets Spotify's volume from 0 to 100. ${ONLY_PREMIUM}`,
            options: "<0-100>",
            run([wanted = ""], context) {
                const volume = /^\d{1,3}%?$/.test(wanted) ? parseInt(wanted) : NaN;
                return volume <= 100 && control(context, "PUT", `/volume?volume_percent=${volume}`, `Spotify's volume is ${volume}%.`);
            }
        },
        {
            name: "seek",
            description: `Jumps to a time in the track on Spotify, such as 1:20. ${ONLY_PREMIUM}`,
            options: "<time>",
            run([wanted], context) {
                const time = parseTime(wanted);
                return time !== null && control(context, "PUT", `/seek?position_ms=${time}`, `Jumped to ${formatDuration(time)}.`);
            }
        }
    ]
});
