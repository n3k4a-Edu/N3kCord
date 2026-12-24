/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { BYTES, fieldAt, FIXED32, FIXED64, readFields, withField, writeFields } from "../engine/proto.ts";
import { type Context, definePhoenixPlugin } from "../engine/types.ts";
import { idIn } from "./_shared.ts";
import { AUDIO, AUDIO_VOLUME, partOf, SETTINGS_PATCH, settingsOf, showPart, STREAM_AUDIO, USER_AUDIO } from "./shared/settings.ts";

/** What Discord's own sliders allow, and the most that may be saved to the account. */
const DISCORD_MAX = 200;
/** The volume of someone for whom it was never changed. */
const USUAL = 100;
const KINDS = { user: USER_AUDIO, stream: STREAM_AUDIO };

type Kind = keyof typeof KINDS;
type Boosts = Record<Kind, Record<string, number>>;

const keyOf = ({ selfId }: Context<any>) => `boosts of ${selfId}`;
const load = (context: Context<any>): Boosts => context.store.get(keyOf(context)) ?? { user: {}, stream: {} };
const maxOf = ({ settings }: Context<any>) => DISCORD_MAX * Number(settings.multiplier);
const hasAny = ({ user, stream }: Boosts) => Object.keys(user).length + Object.keys(stream).length > 0;

function toId(value: Buffer | undefined) {
    if (value?.length !== 8) throw new Error("The list of volumes looks different than expected");
    return String(value.readBigUInt64LE());
}
const readVolume = (entry: Buffer) => {
    const value = fieldAt(entry, 2, AUDIO_VOLUME);
    return value?.length === 4 ? value.readFloatLE() : undefined;
};
function withVolume(entry: Buffer, volume: number) {
    const value = Buffer.alloc(4);
    value.writeFloatLE(volume);
    return withField(entry, [2, AUDIO_VOLUME], value, FIXED32);
}

/** Changes the volumes in the audio part of the settings. `change` returns undefined for one that stays. */
function changeVolumes(part: Buffer, change: (kind: Kind, id: string, volume: number | undefined) => number | undefined) {
    return writeFields(readFields(part).map(field => {
        const kind = (Object.keys(KINDS) as Kind[]).find(name => KINDS[name] === field.no);
        if (!kind || field.type !== BYTES) return field;
        const volume = change(kind, toId(fieldAt(field.value, 1)), readVolume(field.value));
        return volume === undefined ? field : { ...field, value: withVolume(field.value, volume) };
    }));
}

/** The audio settings with these volumes in them. `onlyMissing` leaves those alone that have a volume already. */
function withVolumes(part: Buffer, volumes: Boosts, onlyMissing = false) {
    const known = new Set<string>();
    const changed = changeVolumes(part, (kind, id, volume) => {
        known.add(`${kind} ${id}`);
        return onlyMissing && volume !== undefined ? undefined : volumes[kind][id];
    });
    const added = (Object.keys(KINDS) as Kind[]).flatMap(kind => Object.entries(volumes[kind]).filter(([id]) => !known.has(`${kind} ${id}`)).map(([id, volume]) => {
        const user = Buffer.alloc(8);
        user.writeBigUInt64LE(BigInt(id));
        return { no: KINDS[kind], type: BYTES, value: withVolume(writeFields([{ no: 1, type: FIXED64, value: user }]), volume) };
    }));
    return Buffer.concat([changed, writeFields(added)]);
}

const mapVolumes = (boosts: Boosts, change: (volume: number) => number): Boosts => ({
    user: Object.fromEntries(Object.entries(boosts.user).map(([id, volume]) => [id, change(volume)])),
    stream: Object.fromEntries(Object.entries(boosts.stream).map(([id, volume]) => [id, change(volume)]))
});
/** The volumes that the user wants, within the limit of the settings. */
const wantedIn = (context: Context<any>, boosts = load(context)) => mapVolumes(boosts, volume => Math.min(volume, maxOf(context)));

function show(context: Context<any>) {
    const part = partOf(context, AUDIO);
    if (part && hasAny(load(context))) showPart(context, AUDIO, withVolumes(part, wantedIn(context)));
}

export default definePhoenixPlugin({
    name: "VolumeBooster",
    description: "Send .uservolume @user 300 to hear someone louder than Discord's 200%, .uservolume stream @user 300 for their stream, and off instead of the number to go back. Numbers are the volume itself, so 300 is three times as loud a signal. Your account never gets more than 200, but once you move any volume slider, it may keep that 200 for them. A command instead of a longer slider. Not tried with a real call yet: Phoenix may still limit the volume itself",
    authors: ["n3k4a-Edu", "Nuckyz", "sadan"],
    vencord: "VolumeBooster",
    needsCache: true,
    settings: {
        multiplier: {
            type: "number",
            description: "Volume Multiplier: how many times Discord's 200% can be reached",
            default: 2,
            min: 1,
            max: 5
        }
    },
    dispatches: ["READY", "USER_SETTINGS_PROTO_UPDATE"],
    requests: SETTINGS_PATCH,

    start: show,
    onSettingsChange: show,
    stop(context) {
        const part = partOf(context, AUDIO), boosts = load(context);
        if (part && hasAny(boosts)) showPart(context, AUDIO, withVolumes(part, mapVolumes(boosts, () => USUAL), true));
    },

    onDispatch({ t, d }, context) {
        const holder = t === "READY" ? d : d.settings, key = t === "READY" ? "user_settings_proto" : "proto";
        if (typeof holder?.[key] !== "string" || t !== "READY" && Number(holder.type) !== 1 || !hasAny(load(context))) return;
        const settings = Buffer.from(holder[key], "base64"), part = fieldAt(settings, AUDIO);
        // An update has only the parts that changed
        if (!part && d.partial) return;
        holder[key] = withField(settings, [AUDIO], withVolumes(part ?? Buffer.alloc(0), wantedIn(context))).toString("base64");
    },
    onRequest(request, context) {
        const settings = settingsOf(request), part = settings && fieldAt(settings, AUDIO);
        if (!part) return;
        const boosts = load(context);
        let isChanged = false;
        const next = changeVolumes(part, (kind, id, volume) => {
            if (volume === undefined || volume > DISCORD_MAX) return volume && DISCORD_MAX;
            // The user moved the slider, which ends the boost
            if (volume < DISCORD_MAX && boosts[kind][id] !== undefined) {
                delete boosts[kind][id];
                isChanged = true;
            }
        });
        request.body.settings = withField(settings, [AUDIO], next).toString("base64");
        if (isChanged) context.store.set(keyOf(context), boosts);
    },

    commands: [{
        name: "uservolume",
        description: "Makes a user or their stream louder than Discord allows",
        options: "[stream] <@user> <201 or more, or off>",
        run(args, context) {
            const kind: Kind = args[0] === "stream" ? "stream" : "user", [word, amount = "", ...rest] = kind === "stream" ? args.slice(1) : args;
            const id = idIn(word), volume = Number(amount.replace(/%$/, "")), max = maxOf(context), isOff = amount === "off";
            if (!id || !amount || rest.length || !isOff && !Number.isFinite(volume)) return false;
            if (!isOff && (volume <= DISCORD_MAX || volume > max)) return max > DISCORD_MAX ? `The volume has to be more than ${DISCORD_MAX} and at most ${max}. For less, use Discord's own slider.` : "The multiplier in the settings of VolumeBooster is 1, so nothing can be louder.";

            const boosts = load(context), what = kind === "stream" ? `The stream of <@${id}>` : `<@${id}>`;
            if (isOff && boosts[kind][id] === undefined) return `${what} is not louder than Discord allows.`;
            const part = partOf(context, AUDIO);
            if (!part) return "Your account settings are not known, so nothing was changed. Restart Discord and try again.";
            if (isOff) delete boosts[kind][id];
            else boosts[kind][id] = volume;
            // The client may keep the volume of someone who is not in the settings, so they are put there
            const shown = isOff ? withVolumes(part, { user: {}, stream: {}, [kind]: { [id]: USUAL } }, true) : part;
            const next = withVolumes(shown, wantedIn(context, boosts));
            context.store.set(keyOf(context), boosts);
            showPart(context, AUDIO, next);
            return isOff ? `${what} has the volume of your account settings again.` : `${what} is at ${volume}% now.`;
        }
    }]
});
