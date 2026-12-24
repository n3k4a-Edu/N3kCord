/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { Context, Frame } from "../../engine/types.ts";
import { perAccount } from "../_shared.ts";

const PRESENCE = 3;

/** What the user listens to in Spotify, from the activity that others see. */
export interface Track {
    /** Null for a file on the computer, which Spotify has no page for. */
    id: string | null;
    title: string;
    artists: string[];
    /** Can be fewer than `artists` when Discord did not say. */
    artistIds: string[];
    album: string;
    albumId: string | null;
    /** The address of the cover. */
    cover: string | null;
    /** In milliseconds. */
    start: number | null;
    end: number | null;
}

function toTrack(activities: any): Track | null {
    const activity = Array.isArray(activities) ? activities.find(({ type, name, party }) => type === 2 && name === "Spotify" && String(party?.id ?? "spotify:").startsWith("spotify:")) : null;
    if (!activity?.details) return null;
    const { sync_id, details, state, assets, metadata, timestamps } = activity, image = /^spotify:(\w+)$/.exec(assets?.large_image)?.[1];
    return {
        id: sync_id ?? null, title: details, artists: state?.split("; ") ?? [], artistIds: metadata?.artist_ids ?? [], album: assets?.large_text ?? "", albumId: metadata?.album_id ?? null,
        cover: image ? `https://i.scdn.co/image/${image}` : null, start: Number(timestamps?.start) || null, end: Number(timestamps?.end) || null
    };
}

/** Follows the current track. Spread `hooks` into the plugin. `onChange` gets null when the music stops. */
export function spotifyTrack(onChange: (track: Track | null, context: Context<any>) => void = () => { }) {
    const stateOf = perAccount(() => ({ own: null as Track | null, sessions: null as Track | null }));
    const current = (context: Context<any>) => stateOf(context).own ?? stateOf(context).sessions;

    function set(source: "own" | "sessions", activities: any, context: Context<any>) {
        const before = current(context);
        stateOf(context)[source] = toTrack(activities);
        const now = current(context);
        if (JSON.stringify(now) !== JSON.stringify(before)) onChange(now, context);
    }
    return {
        current,
        hooks: {
            sends: [PRESENCE],
            dispatches: ["READY", "SESSIONS_REPLACE"],
            onSend: ({ d }: Frame, context: Context<any>) => set("own", d?.activities, context),
            onDispatch({ t, d }: Frame, context: Context<any>) {
                const sessions: any[] = (t === "READY" ? d.sessions : d) ?? [];
                set("sessions", sessions.flatMap(session => session?.activities ?? []), context);
            }
        }
    };
}
