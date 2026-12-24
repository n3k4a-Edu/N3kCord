/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { parseCommand } from "../engine/commands.ts";
import { definePhoenixPlugin } from "../engine/types.ts";
import { answerPrivately, SENT_MESSAGES } from "./_shared.ts";
import { spotifyTrack, type Track } from "./shared/spotify.ts";

const spotify = spotifyTrack();
const LINKS: Record<string, (track: Track) => string | null> = {
    track: ({ id }) => id,
    album: ({ albumId }) => albumId,
    artist: ({ artistIds }) => artistIds[0] ?? null
};

// These are not in `commands`, because the answer to those is never sent. Here the user's own message goes on with the
// link in it, also as a reply when it was one.
export default definePhoenixPlugin({
    name: "SpotifyShareCommands",
    description: "Share your current Spotify track, album or artist: send .track, .album or .artist, with a message after it if you like. Your Spotify status has to be visible on Discord. When you switch it on during a track, it starts with the next one",
    authors: ["n3k4a-Edu", "katlyn"],
    vencord: "SpotifyShareCommands",
    ...spotify.hooks,
    requests: SENT_MESSAGES,

    onRequest(request, context) {
        const { name = "", text } = parseCommand(request.body?.content) ?? {};
        if (!Object.hasOwn(LINKS, name)) return;
        // The engine only answers this for its own commands
        if (text === "--help") return answerPrivately(request, `Use it as \`.${name} [message]\`. It sends your message with the link to your current ${name}.`);
        const track = spotify.current(context);
        if (!track) return answerPrivately(request, "You're not listening to any music.");
        const id = LINKS[name](track);
        if (id === null) return answerPrivately(request, `Failed to find the ${name} on Spotify.`);
        request.body.content = `${text ? `${text} ` : ""}https://open.spotify.com/${name}/${id}`;
    }
});
