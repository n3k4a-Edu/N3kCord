/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { isDeepStrictEqual } from "node:util";

import { type Context, definePhoenixPlugin, type RestReply, type Settings, type Values } from "../engine/types.ts";
import { perAccount } from "./_shared.ts";

const PRESENCE = 3;
const TYPING_PAUSE_MS = 1000;
const FIRST_RETRY_MS = 10_000;
const MAX_RETRIES = 5;

const TYPES: Record<string, number> = { playing: 0, streaming: 1, listening: 2, watching: 3, competing: 5 };

const text = (description: string) => ({ type: "string", description, default: "" }) as const;
const number = (description: string) => ({ type: "number", description, default: 0, min: 0 }) as const;

const settings = {
    enablePresence: {
        type: "boolean",
        description: "Whether to show the presence",
        default: true
    },
    type: {
        type: "select",
        description: "Activity type",
        default: "playing",
        options: [
            { label: "Playing", value: "playing" },
            { label: "Streaming", value: "streaming" },
            { label: "Listening", value: "listening" },
            { label: "Watching", value: "watching" },
            { label: "Competing", value: "competing" }
        ]
    },
    appID: text("Application ID (optional)"),
    appName: text("Application name (required, nothing is shown without it)"),
    details: text("Detail (line 1)"),
    detailsURL: text("Detail URL"),
    state: text("State (line 2)"),
    stateURL: text("State URL"),
    streamLink: text("Stream link (Twitch or YouTube, only if the activity type is streaming)"),
    partySize: number("Party size"),
    partyMaxSize: number("Maximum party size"),
    imageBig: text("Large image link, or the name of an asset of your application. Links must lead to the image itself, such as https://i.imgur.com/..."),
    imageBigTooltip: text("Large image text"),
    imageBigURL: text("Large image clickable URL"),
    imageSmall: text("Small image link or asset name"),
    imageSmallTooltip: text("Small image text"),
    imageSmallURL: text("Small image clickable URL"),
    buttonOneText: text("Button 1 text (up to 31 characters). You cannot see your own buttons, but everyone else can"),
    buttonOneURL: text("Button 1 URL"),
    buttonTwoText: text("Button 2 text (up to 31 characters)"),
    buttonTwoURL: text("Button 2 URL"),
    timestampMode: {
        type: "select",
        description: "Timestamp",
        default: "none",
        options: [
            { label: "None", value: "none" },
            { label: "Since you started Discord or changed these settings", value: "now" },
            { label: "Same as your current time", value: "time" },
            { label: "Custom", value: "custom" }
        ]
    },
    startTime: number("Start timestamp in milliseconds (only for the custom timestamp)"),
    endTime: number("End timestamp in milliseconds (only for the custom timestamp)")
} satisfies Settings;

type RpcContext = Context<typeof settings>;
type RpcSettings = Values<typeof settings>;
type TextKey = { [K in keyof RpcSettings]: string extends RpcSettings[K] ? K : never }[keyof RpcSettings];

const accounts = perAccount(() => ({
    /**
     * The client's newest presence. Plugins that send it again change this same object, so it always has what they show.
     */
    presence: null as any,
    activity: null as Record<string, any> | null,
    wasEnabled: false,
    appliedAt: 0,
    failures: 0,
    /** Changes with every update, so that a slow one does not replace a newer one. */
    revision: 0,
    cancelTimer: () => { }
}));

const isShort = (value: string) => value.length <= 128;
const isButtonText = (value: string) => value.length <= 31;
const isAppId = (value: string) => /^\d{16,21}$/.test(value);
const isUrl = (value: string) => /^https?:\/\/.+/.test(value);
const isStreamLink = (value: string) => value.length <= 512 && /^https?:\/\/(www\.)?(twitch\.tv|youtube\.com)\/\w/.test(value);
/** Discord cannot show its own links nor the pages of Imgur and Tenor, only direct links to an image. */
const isImage = (value: string) => !/^https?:\/\/((cdn|media)\.discordapp\.(com|net)|imgur\.com|tenor\.com)(\/|$)/.test(value);

const VALIDATORS: Partial<Record<TextKey, (value: string) => boolean>> = {
    appID: isAppId,
    appName: isShort,
    details: isShort,
    detailsURL: isUrl,
    state: isShort,
    stateURL: isUrl,
    streamLink: isStreamLink,
    imageBig: isImage,
    imageBigTooltip: isShort,
    imageBigURL: isUrl,
    imageSmall: isImage,
    imageSmallTooltip: isShort,
    imageSmallURL: isUrl,
    buttonOneText: isButtonText,
    buttonOneURL: isUrl,
    buttonTwoText: isButtonText,
    buttonTwoURL: isUrl
};

const isInvalid = (values: RpcSettings, key: TextKey) => values[key] !== "" && !VALIDATORS[key]!(values[key]);

/** The body of an answer, or null if Discord refused. Throws if it is worth another try. */
async function answer(reply: Promise<RestReply>) {
    const { status, body } = await reply;
    if (status === 429 || status >= 500) throw new Error(`Discord answered ${status}`);
    return status === 200 ? body : null;
}

/** What Discord wants instead of an image link or the name of an application's asset. */
async function getImageKey(context: RpcContext, appId: string, source: string): Promise<string | null> {
    if (isUrl(source)) {
        const assets = await answer(context.rest("POST", `/applications/${appId}/external-assets`, { urls: [source] }));
        const path = assets?.[0]?.external_asset_path;
        return path ? `mp:${path}` : null;
    }
    const assets = await answer(context.rest("GET", `/oauth2/applications/${appId}/assets`));
    const asset = Array.isArray(assets) ? assets.find(({ name }) => name === source) : null;
    return asset ? String(asset.id) : null;
}

function getTimestamps({ timestampMode, startTime, endTime }: RpcSettings, now: number) {
    switch (timestampMode) {
        case "now": return { start: now };
        case "time": return { start: new Date(now).setHours(0, 0, 0, 0) };
        case "custom": return { ...startTime && { start: startTime }, ...endTime && { end: endTime } };
    }
    return {};
}

/** An image that could not be looked up is left out, and `isComplete` is false if it is worth another try. */
async function createActivity(context: RpcContext, appliedAt: number) {
    const values = context.settings;
    const valid = (key: TextKey) => isInvalid(values, key) ? "" : values[key];
    const appId = valid("appID") || "0";
    const type = TYPES[values.type];
    let isComplete = true;

    const buttons = ([["buttonOneText", "buttonOneURL"], ["buttonTwoText", "buttonTwoURL"]] as const)
        .map(([label, url]) => ({ label: valid(label), url: valid(url) }))
        .filter(({ label, url }) => label && url);

    async function getAssets(size: "large" | "small", image: "imageBig" | "imageSmall") {
        const source = valid(image);
        if (!source) return {};
        let key: string | null = null;
        try {
            key = await getImageKey(context, appId, source);
            if (key === null) context.log(`Discord does not know the ${size} image`);
        } catch {
            isComplete = false;
        }
        return {
            [`${size}_image`]: key,
            [`${size}_text`]: valid(`${image}Tooltip`),
            [`${size}_url`]: valid(`${image}URL`)
        };
    }

    const withoutEmpty = (object: Record<string, unknown>) => Object.fromEntries(Object.entries(object).filter(([, value]) => value));
    const [large, small] = await Promise.all([getAssets("large", "imageBig"), getAssets("small", "imageSmall")]);
    const assets = withoutEmpty({ ...large, ...small });
    const timestamps = getTimestamps(values, appliedAt);

    const activity = {
        type,
        ...withoutEmpty({
            application_id: appId,
            name: valid("appName"),
            flags: 1 << 0,
            details: valid("details"),
            details_url: valid("detailsURL"),
            state: valid("state"),
            state_url: valid("stateURL"),
            url: type === TYPES.streaming && valid("streamLink"),
            buttons: buttons.length && buttons.map(({ label }) => label),
            metadata: buttons.length && { button_urls: buttons.map(({ url }) => url) },
            party: values.partySize && values.partyMaxSize && { size: [values.partySize, values.partyMaxSize] },
            assets: Object.keys(assets).length && assets,
            timestamps: Object.keys(timestamps).length && timestamps
        })
    };
    return { activity, isComplete };
}

function show(context: RpcContext, activity: Record<string, any> | null) {
    const account = accounts(context);
    const { presence, activity: old } = account;
    if (isDeepStrictEqual(activity, old)) return;
    account.activity = activity;
    if (!Array.isArray(presence?.activities)) return;
    presence.activities = presence.activities.filter((other: unknown) => other !== old);
    if (activity) presence.activities.push(activity);
    context.send(PRESENCE, presence);
}

async function update(context: RpcContext) {
    const account = accounts(context);
    const { enablePresence, appName } = context.settings;
    account.cancelTimer();
    const revision = ++account.revision;
    if (!enablePresence || !appName || isInvalid(context.settings, "appName")) return show(context, null);

    const { activity, isComplete } = await createActivity(context, account.appliedAt);
    if (revision !== account.revision) return;
    // After the last one it waits for changed settings or the next sign-in
    if (!isComplete && account.failures < MAX_RETRIES) account.cancelTimer = context.after(FIRST_RETRY_MS << account.failures++, () => update(context));
    show(context, activity);
}

function apply(context: RpcContext) {
    const account = accounts(context);
    account.appliedAt = Date.now();
    account.failures = 0;
    if (context.settings.enablePresence) {
        for (const key of Object.keys(VALIDATORS) as TextKey[]) {
            if (isInvalid(context.settings, key)) context.log(`${key} is not valid and is left out`);
        }
    }
    return update(context);
}

// Vencord gives the activity to the client. Here it is added to the presence on its way to Discord, and the last
// presence is sent again when the activity changes.
export default definePhoenixPlugin({
    name: "CustomRPC",
    description: "Add a fully customisable Rich Presence (Game status) to your Discord profile",
    authors: ["n3k4a-Edu", "Captain", "AutumnVN", "nin0dev", "c0nnorgg"],
    vencord: "CustomRPC",
    automatic: "Sets your status and registers its images with Discord",
    settings,
    sends: [PRESENCE],

    start(context) {
        accounts(context).wasEnabled = context.settings.enablePresence;
        return apply(context);
    },

    stop(context) {
        const account = accounts(context);
        account.revision++;
        show(context, null);
    },

    onSend({ d }, context) {
        if (!Array.isArray(d?.activities)) return;
        const account = accounts(context);
        account.presence = d;
        if (account.activity) d.activities.push(account.activity);
    },

    onSettingsChange(context) {
        const account = accounts(context);
        const isSwitched = account.wasEnabled !== context.settings.enablePresence;
        account.wasEnabled = context.settings.enablePresence;
        account.cancelTimer();
        // A text that is still being typed must not cause a lookup and a presence for every letter
        account.cancelTimer = context.after(isSwitched ? 0 : TYPING_PAUSE_MS, () => apply(context));
    }
});
