/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Sofia Lima, Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { isDeepStrictEqual } from "node:util";

import { type Context, definePhoenixPlugin, type Settings } from "../engine/types.ts";
import { answerOf, perAccount } from "./_shared.ts";
import { remember } from "./shared/state.ts";

const PRESENCE = 3;
const PLAYING = 0, LISTENING = 2, CUSTOM_STATUS = 4;
const INSTANCE = 1 << 0;
const POLL_MS = 16_000;
const TIMEOUT_MS = 10_000;
const TYPING_PAUSE_MS = 1000;
const MAX_RETRIES = 5;
/** Vencord's application, which has the logos. */
const APP_ID = "1108588077900898414";
const LASTFM_PLACEHOLDER_IMAGE_HASH = "2a96cbd8b46e442fc41c2b86b821562f";
/** Longer texts are refused. */
const MAX_TEXT = 128;

const settings = {
    scrobblerBackend: {
        type: "select", description: "The scrobbler backend to use.", default: "lastfm",
        options: [{ label: "Last.FM", value: "lastfm" }, { label: "ListenBrainz", value: "listenbrainz" }, { label: "ListenBrainz Compatible (self-hosted)", value: "listenbrainz-compatible" }]
    },
    username: { type: "string", description: "Username", default: "" },
    apiKey: { type: "string", description: "Last.fm API key. Last.fm needs one, which you create at https://www.last.fm/api/account/create", default: "", secret: true },
    instanceBaseURL: { type: "string", description: "The base url of your ListenBrainz instance, such as https://example.org (only for the self-hosted one)", default: "" },
    instanceAPIBaseUrl: { type: "string", description: "The base url of your ListenBrainz API, such as https://api.example.org (only for the self-hosted one)", default: "" },
    shareUsername: { type: "boolean", description: "Show link to scrobbler profile", default: false },
    clickableLinks: { type: "boolean", description: "Make track, artist and album names clickable links", default: true },
    hideWithSpotify: { type: "boolean", description: "Hide presence if Spotify is running", default: true },
    hideWithActivity: { type: "boolean", description: "Hide presence if you have any other presence", default: false },
    statusName: { type: "string", description: "Custom status text. You can use the following variables: {artist} | {album} | {title}", default: "some music" },
    statusDisplayType: {
        type: "select", description: "Show the track / artist name in the member list", default: "artist",
        options: [{ label: "Don't show (shows generic listening message)", value: "off" }, { label: "Show artist name", value: "artist" }, { label: "Show track name", value: "track" }]
    },
    nameFormat: {
        type: "select", description: "Show name of song and artist in status name", default: "status-name",
        options: [
            { label: "Use custom status name", value: "status-name" },
            { label: "Use music service name (falls back to custom status text)", value: "service-name" },
            { label: "Use format 'artist - song'", value: "artist-first" },
            { label: "Use format 'song - artist'", value: "song-first" },
            { label: "Use artist name only", value: "artist" },
            { label: "Use song name only", value: "song" },
            { label: "Use album name (falls back to custom status text if song has no album)", value: "album" }
        ]
    },
    useListeningStatus: { type: "boolean", description: 'Show "Listening to" status instead of "Playing"', default: false },
    missingArt: {
        type: "select", description: "When album or album art is missing", default: "logo",
        options: [{ label: "Use large scrobbler logo", value: "logo" }, { label: "Use generic placeholder", value: "placeholder" }]
    },
    showLogo: { type: "boolean", description: "Show the scrobbler service logo by the album cover", default: true },
    showAlbumCover: { type: "boolean", description: "Show album cover. Disabling this will display a placeholder. Useful if your music has inappropriate art", default: true }
} satisfies Settings;
type MusicContext = Context<typeof settings>;

interface Track {
    name: string;
    artist: string;
    album: string;
    serviceName?: string;
    trackURL?: string;
    artistURL?: string;
    albumURL?: string;
    imageURL?: string;
}
interface Backend {
    name: string;
    logo: string;
    /** Null when nothing is playing. */
    playing(context: MusicContext): Promise<{ track: Track; info?: any; } | null>;
    /** What takes further requests, so it is only asked for a new track. */
    details?(playing: { track: Track; info?: any; }, context: MusicContext): Promise<Partial<Track>>;
    profile(context: MusicContext): string;
}

const accounts = perAccount(() => ({
    /** The client's newest presence. CustomRPC sends and changes this same object, so it always has what both show. */
    presence: null as any,
    /** The activity in it that is this plugin's. */
    shown: null as Record<string, any> | null,
    /** The activity of what is playing now. It can be hidden. */
    current: null as Record<string, any> | null,
    /** The last track with its activity. */
    last: null as { playing: unknown; track: Track; activity: Record<string, any> | null; failures: number; retryAt: number; } | null,
    /** Discord's names for covers, by link. Undefined for those it refused. */
    covers: new Map<string, string | undefined>(),
    logos: null as Promise<any> | null,
    refusedKey: "",
    /** Changes with every update, so that a slow one does not replace a newer one. */
    revision: 0,
    cancelTimer: () => { }
}));

async function load(url: string, context: MusicContext) {
    const response = await fetch(url, { headers: { "User-Agent": `N3kCord/${context.engine.about.n3kcord ?? "0"}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw Object.assign(new Error("The music service refused"), { status: response.status });
    return response.json() as Promise<any>;
}

const lastfm: Backend = {
    name: "Last.FM",
    logo: "lastfm",
    async playing(context) {
        const { username: user, apiKey } = context.settings, account = accounts(context);
        if (!apiKey || apiKey === account.refusedKey) return null;
        const params = new URLSearchParams({ method: "user.getrecenttracks", api_key: apiKey, user, limit: "1", format: "json" });
        const answer = await load(`https://ws.audioscrobbler.com/2.0/?${params}`, context).catch(error => {
            if (error.status !== 403) throw error;
            account.refusedKey = apiKey;
            context.log("Last.fm refused the API key, or your recent tracks are private");
            return null;
        });
        const track = answer?.recenttracks?.track?.[0];
        if (!track?.["@attr"]?.nowplaying) return null;
        const artist = track.artist?.["#text"], album = track.album?.["#text"] ?? "", artistURL = artist && `https://www.last.fm/music/${encodeURIComponent(artist)}`;
        return {
            track: {
                name: track.name || "Unknown", artist: artist || "Unknown", album,
                trackURL: track.url, artistURL, albumURL: artistURL && album ? `${artistURL}/${encodeURIComponent(album)}` : undefined,
                imageURL: track.image?.find((image: any) => image.size === "large")?.["#text"]
            }
        };
    },
    profile: ({ settings: { username } }) => `https://www.last.fm/user/${encodeURIComponent(username)}`
};

const isCompatible = ({ settings: { scrobblerBackend } }: MusicContext) => scrobblerBackend === "listenbrainz-compatible";
const baseOf = (address: string) => address.replace(/\/+$/, "");
const siteOf = (context: MusicContext) => isCompatible(context) ? baseOf(context.settings.instanceBaseURL) : "https://listenbrainz.org";
const apiOf = (context: MusicContext) => isCompatible(context) ? baseOf(context.settings.instanceAPIBaseUrl) : "https://api.listenbrainz.org";

async function coverOf(release: string | undefined, group: string | undefined, origin: string | undefined, context: MusicContext) {
    for (const path of [release && `release/${release}`, group && `release-group/${group}`]) {
        const cover = path && await load(`https://coverartarchive.org/${path}`, context).then(({ images }) => images[0].thumbnails.large as string, () => null);
        if (cover) return cover;
    }
    const video = /^(?:https?:)?(?:\/\/)?(?:(?:www|m)\.)?(?:youtube(?:-nocookie)?\.com|youtu\.be)\/(?:[\w-]+\?v=|embed\/|live\/|v\/)?([\w-]+)/.exec(origin ?? "")?.[1];
    return video && `https://i.ytimg.com/vi/${video}/maxresdefault.jpg`;
}

const listenBrainz: Backend = {
    name: "ListenBrainz",
    logo: "listenbrainz",
    async playing(context) {
        if (isCompatible(context) && ![siteOf(context), apiOf(context)].every(url => /^https?:\/\/./.test(url))) return null;
        const { payload } = await load(`${apiOf(context)}/1/user/${encodeURIComponent(context.settings.username)}/playing-now`, context);
        const listen = payload?.listens?.[0], data = listen?.track_metadata;
        if (!listen?.playing_now || !data) return null;
        const info = data.additional_info;
        return { info, track: { name: data.track_name || "Unknown", artist: data.artist_name, album: data.release_name || "Unknown", serviceName: info?.music_service_name || info?.submission_client } };
    },
    async details({ track, info }, context) {
        const page = (kind: string, id: string | undefined) => id && `${siteOf(context)}/${kind}/${id}`;
        // Well tagged music says what it is
        if (info?.recording_mbid) {
            const { recording_mbid, release_mbid, release_group_mbid, artist_mbids, origin_url } = info;
            return {
                imageURL: await coverOf(release_mbid, release_group_mbid, origin_url, context),
                trackURL: page("track", recording_mbid),
                albumURL: page("release", release_mbid) || page("release-group", release_group_mbid),
                artistURL: page("artist", artist_mbids?.[0])
            };
        }
        const title = track.album === "Unknown" ? "" : track.album;
        const byName = encodeURIComponent(`artist:"${track.artist}" AND recording:"${track.name}"${title ? ` AND release:"${title}"` : ""}`).replace(/[!()*\-~]/g, "\\$&");
        for (const query of [info?.isrc && encodeURIComponent(`isrc:${info.isrc}`), byName].filter(Boolean)) {
            const recording = (await load(`https://musicbrainz.org/ws/2/recording/?fmt=json&limit=1&query=${query}`, context)).recordings?.[0];
            if (!recording) continue;
            const release = recording.releases?.find((other: any) => other.title === title) ?? recording.releases?.[0], group = release?.["release-group"]?.id;
            return {
                imageURL: await coverOf(release?.id, group, info?.origin_url, context),
                trackURL: page("track", recording.id),
                albumURL: page("release", release?.id) || page("release-group", group),
                artistURL: page("artist", recording["artist-credit"]?.[0]?.artist?.id),
                album: title || release?.title || "Unknown"
            };
        }
        return { imageURL: await coverOf(undefined, undefined, info?.origin_url, context) };
    },
    profile: context => `${siteOf(context)}/user/${encodeURIComponent(context.settings.username)}`
};

/** What Discord wants instead of a link to an image. */
async function coverKey(url: string, context: MusicContext) {
    const { covers } = accounts(context);
    if (!covers.has(url)) {
        const path = (await answerOf(context.rest("POST", `/applications/${APP_ID}/external-assets`, { urls: [url] })))?.[0]?.external_asset_path;
        remember(covers, url, path ? `mp:${path}` : undefined, 100);
    }
    return covers.get(url);
}

function loadLogos(context: MusicContext): Promise<any> {
    const account = accounts(context);
    return account.logos ??= answerOf(context.rest("GET", `/oauth2/applications/${APP_ID}/assets`)).catch(error => {
        account.logos = null;
        throw error;
    });
}

function nameOf(track: Track, { nameFormat, statusName }: MusicContext["settings"]) {
    const custom = statusName.replaceAll("{artist}", track.artist).replaceAll("{album}", track.album).replaceAll("{title}", track.name);
    switch (nameFormat) {
        case "artist-first": return `${track.artist} - ${track.name}`;
        case "song-first": return `${track.name} - ${track.artist}`;
        case "artist": return track.artist;
        case "song": return track.name;
        case "album": return track.album || custom;
        case "service-name": return track.serviceName || custom;
    }
    return custom;
}

const withoutEmpty = (object: Record<string, unknown>) => Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined && value !== ""));

/** An image that could not be looked up is left out, and `isComplete` is false if it is worth another try. */
async function createActivity(track: Track, backend: Backend, context: MusicContext) {
    const { settings } = context, cut = (text: string) => text.slice(0, MAX_TEXT);
    const hasCover = settings.showAlbumCover && track.imageURL && !track.imageURL.includes(LASTFM_PLACEHOLDER_IMAGE_HASH);
    let isComplete = true;
    const fail = () => void (isComplete = false);
    const cover = hasCover ? await coverKey(track.imageURL!, context).catch(fail) : undefined;
    const logos = cover && !settings.showLogo ? null : await loadLogos(context).catch(fail);
    const logoKey = (name: string): string | undefined => Array.isArray(logos) ? logos.find(logo => logo.name === name)?.id : undefined;
    const large = cover ?? (settings.missingArt === "placeholder" ? logoKey("placeholder") : undefined);
    const assets = withoutEmpty({
        large_image: large ?? logoKey(`${backend.logo}-large`),
        large_text: cut(track.album),
        large_url: settings.clickableLinks && track.album ? track.albumURL : undefined,
        ...large && settings.showLogo && { small_image: logoKey(`${backend.logo}-small`), small_text: backend.name }
    });
    const activity = withoutEmpty({
        application_id: APP_ID,
        type: settings.useListeningStatus ? LISTENING : PLAYING,
        flags: INSTANCE,
        name: cut(nameOf(track, settings)),
        details: cut(track.name),
        state: cut(track.artist),
        status_display_type: { off: 0, artist: 1, track: 2 }[settings.statusDisplayType],
        ...settings.clickableLinks && { details_url: track.trackURL, state_url: track.artistURL },
        assets,
        ...settings.shareUsername && { buttons: [`${backend.name} Profile`], metadata: { button_urls: [backend.profile(context)] } }
    });
    return { activity, isComplete };
}

function isHidden(context: MusicContext) {
    const { presence, shown } = accounts(context), { hideWithSpotify, hideWithActivity } = context.settings;
    const others: any[] = presence.activities.filter((activity: unknown) => activity !== shown);
    return hideWithActivity && others.some(({ type }) => type !== CUSTOM_STATUS) || hideWithSpotify && others.some(({ type }) => type === LISTENING);
}

function show(context: MusicContext, activity: Record<string, any> | null) {
    const account = accounts(context), { presence, shown } = account;
    account.current = activity;
    const next = activity && presence && !isHidden(context) ? activity : null;
    if (isDeepStrictEqual(next, shown)) return;
    account.shown = next;
    if (!presence) return;
    presence.activities = presence.activities.filter((other: unknown) => other !== shown);
    if (next) presence.activities.push(next);
    context.send(PRESENCE, presence);
}

/** The activity for what is playing now, or null. It is only made again for another track, or a few times when an image is missing. */
async function currentActivity(context: MusicContext) {
    const account = accounts(context), backend = context.settings.scrobblerBackend === "lastfm" ? lastfm : listenBrainz;
    const playing = await backend.playing(context);
    if (!playing) return null;
    if (!isDeepStrictEqual(playing, account.last?.playing)) {
        const details = await backend.details?.(playing, context).catch(() => null);
        account.last = { playing, track: { ...playing.track, ...details }, activity: null, failures: 0, retryAt: 0 };
    }
    const last = account.last!;
    if (Date.now() >= last.retryAt) {
        const { activity, isComplete } = await createActivity(last.track, backend, context);
        last.activity = activity;
        last.retryAt = isComplete || last.failures >= MAX_RETRIES ? Infinity : Date.now() + (POLL_MS << last.failures++);
    }
    return last.activity;
}

async function update(context: MusicContext) {
    const account = accounts(context), revision = ++account.revision;
    account.cancelTimer();
    let activity: Record<string, any> | null = null;
    // There is nothing to add it to before the first presence, and no use in asking for what stays hidden
    if (context.settings.username && account.presence && !isHidden(context)) activity = await currentActivity(context).catch(() => null);
    if (revision !== account.revision) return;
    show(context, activity);
    account.cancelTimer = context.after(POLL_MS, () => update(context));
}

export default definePhoenixPlugin({
    name: "MusicRichPresence",
    description: "Rich Presence for Last.FM/Listenbrainz. Unlike in Vencord, Last.fm only works with an API key",
    authors: ["n3k4a-Edu", "rini", "V", "angelcube", "RuiNtD", "blahaj.zip", "archer_uwu"],
    vencord: "MusicRichPresence",
    automatic: "Changes your status with each track and registers its cover with Discord",
    settings,
    sends: [PRESENCE],

    start: update,

    stop(context) {
        accounts(context).revision++;
        show(context, null);
    },

    onSend({ d }, context) {
        if (!Array.isArray(d?.activities)) return;
        const account = accounts(context), isFirst = !account.presence;
        account.presence = d;
        account.shown = null;
        if (account.current && !isHidden(context)) d.activities.push(account.shown = account.current);
        if (isFirst) {
            account.cancelTimer();
            account.cancelTimer = context.after(0, () => update(context));
        }
    },

    onSettingsChange(context) {
        const account = accounts(context);
        account.last = null;
        account.revision++;
        account.cancelTimer();
        // Not for every letter that is typed
        account.cancelTimer = context.after(TYPING_PAUSE_MS, () => update(context));
    }
});
