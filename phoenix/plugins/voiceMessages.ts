/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { createHash, randomInt, randomUUID } from "node:crypto";

import { type CommandMessage, type Context, definePhoenixPlugin } from "../engine/types.ts";
import { escapeText, refusalOf } from "./_shared.ts";
import { uploadFile } from "./shared/files.ts";
import { closePages, showPage } from "./shared/pages.ts";

const IS_VOICE_MESSAGE = 1 << 13;

// Remuxes the Opus packets of a WebM file, which Chromium's MediaRecorder makes, into an Ogg container. Voice messages
// must be OggOpus to play everywhere.
const EBML_MASTER_IDS = new Set([
    0x18538067, // Segment
    0x1654AE6B, // Tracks
    0xAE, // TrackEntry
    0x1F43B675 // Cluster
]);
const EBML_CODEC_PRIVATE = 0x63A2;
const EBML_SIMPLE_BLOCK = 0xA3;
const OGG_BOS = 0x02;
const OGG_EOS = 0x04;

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, i) => {
    let r = i << 24;
    for (let j = 0; j < 8; j++) r = r & 0x80000000 ? (r << 1) ^ 0x04C11DB7 : r << 1;
    return r >>> 0;
});

function readVint(data: Uint8Array, pos: number, keepMarker: boolean) {
    const first = data[pos], length = Math.clz32(first) - 23;
    let value = keepMarker ? first : first & (0xFF >> length);
    for (let i = 1; i < length; i++) value = value * 256 + data[pos + i];
    return { value, length };
}

function parseWebm(data: Uint8Array) {
    let opusHead: Uint8Array | undefined;
    const packets: Uint8Array[] = [];
    let pos = 0;
    while (pos < data.length) {
        const id = readVint(data, pos, true);
        pos += id.length;
        const size = readVint(data, pos, false);
        pos += size.length;
        // Steps into master elements instead of skipping them. This also handles a Segment and Clusters of unknown size
        if (EBML_MASTER_IDS.has(id.value)) continue;
        const body = data.subarray(pos, pos + size.value);
        pos += size.value;
        if (id.value === EBML_CODEC_PRIVATE) opusHead = body;
        // After the track number come a timecode of 16 bits and flags
        else if (id.value === EBML_SIMPLE_BLOCK) packets.push(body.subarray(readVint(body, 0, false).length + 3));
    }
    if (!opusHead) throw new Error("WebM file has no OpusHead");
    return { opusHead, packets };
}

function getOpusSampleCount(packet: Uint8Array) {
    const config = packet[0] >> 3;
    const frameSize = config < 12
        ? [480, 960, 1920, 2880][config & 3] // SILK
        : config < 16
            ? [480, 960][config & 1] // Hybrid
            : [120, 240, 480, 960][config & 3]; // CELT
    return frameSize * [1, 2, 2, packet[1] & 0x3F][packet[0] & 3];
}

function createOggPage(packets: Uint8Array[], granulePosition: number, serial: number, sequence: number, headerType: number) {
    const lacing = packets.flatMap(({ length }) => [...Array(Math.floor(length / 255)).fill(255), length % 255]);
    const header = Buffer.alloc(27);
    header.write("OggS");
    header[5] = headerType;
    header.writeBigUInt64LE(BigInt(granulePosition), 6);
    header.writeUInt32LE(serial, 14);
    header.writeUInt32LE(sequence, 18);
    header[26] = lacing.length;
    const page = Buffer.concat([header, Buffer.from(lacing), ...packets]);
    let crc = 0;
    for (const byte of page) crc = (crc << 8) ^ CRC_TABLE[(crc >>> 24) ^ byte];
    page.writeUInt32LE(crc >>> 0, 22);
    return page;
}

export function webmToOgg(webm: Uint8Array) {
    const { opusHead, packets } = parseWebm(webm), serial = randomInt(2 ** 32);
    const vendor = "N3kCord", tags = Buffer.alloc(16 + vendor.length);
    tags.write("OpusTags");
    tags.writeUInt32LE(vendor.length, 8);
    tags.write(vendor, 12);
    const pages = [createOggPage([opusHead], 0, serial, 0, OGG_BOS), createOggPage([tags], 0, serial, 1, 0)];

    let pagePackets: Uint8Array[] = [], pageSegments = 0, granulePosition = 0;
    for (const packet of packets) {
        const segments = Math.floor(packet.length / 255) + 1;
        if (pageSegments + segments > 255) {
            pages.push(createOggPage(pagePackets, granulePosition, serial, pages.length, 0));
            pagePackets = [];
            pageSegments = 0;
        }
        pagePackets.push(packet);
        pageSegments += segments;
        granulePosition += getOpusSampleCount(packet);
    }
    pages.push(createOggPage(pagePackets, granulePosition, serial, pages.length, OGG_EOS));
    return Buffer.concat(pages);
}

/** The loudness over time, up to 256 steps. The page has a copy of this function, so it uses nothing from outside. */
export function getWaveform(samples: Float32Array, duration: number) {
    const count = Math.max(Math.min(Math.floor(duration * 10), 256), Math.min(32, samples.length)), size = Math.floor(samples.length / count);
    const bins = Array.from({ length: count }, (_, bin) => {
        let squares = 0;
        for (let i = 0; i < size; i++) squares += samples[bin * size + i] ** 2;
        return Math.min(0xFF, Math.trunc(Math.sqrt(squares / size) * 0xFF));
    });
    // Quiet recordings are drawn louder, but not silence
    const max = Math.max(1, ...bins), ratio = 1 + (0xFF / max - 1) * Math.min(1, 100 * (max / 0xFF) ** 3);
    return bins.map(bin => Math.min(0xFF, Math.trunc(bin * ratio)));
}

const script = (audio: object) => `
const getWaveform = ${getWaveform};
const id = name => document.getElementById(name), say = text => { id("status").textContent = text; };
let recorder, blob, meta;
const show = isRecording => {
    id("record").textContent = isRecording ? "Stop" : blob ? "Record again" : "Record";
    id("pause").hidden = !isRecording;
    id("pause").textContent = recorder?.state === "paused" ? "Resume" : "Pause";
    id("send").disabled = isRecording || !meta;
    id("preview").hidden = isRecording || !blob;
};
async function use(next) {
    blob = next;
    meta = null;
    try {
        const sound = await new AudioContext().decodeAudioData(await blob.arrayBuffer());
        meta = { duration: sound.duration, waveform: btoa(String.fromCharCode(...getWaveform(sound.getChannelData(0), sound.duration))) };
        URL.revokeObjectURL(id("preview").src);
        id("preview").src = URL.createObjectURL(blob);
        say(/^audio\\/(webm|ogg)/.test(blob.type) ? "Listen to it, then send it." : "This is not an OggOpus file, so it does not play on iOS.");
    } catch {
        blob = null;
        say("This audio could not be read.");
    }
    show(false);
}
async function record() {
    id("preview").pause();
    let stream;
    try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: ${JSON.stringify(audio)} });
    } catch {
        return say("There is no access to a microphone. Allow it in this window and in Windows' privacy settings.");
    }
    const parts = [];
    recorder = new MediaRecorder(stream, { mimeType: "audio/webm; codecs=opus" });
    recorder.ondataavailable = ({ data }) => parts.push(data);
    recorder.onstop = () => { stream.getTracks().forEach(track => track.stop()); use(new Blob(parts, { type: "audio/webm" })); };
    recorder.start();
    say("Recording...");
    show(true);
}
id("record").onclick = () => recorder && recorder.state !== "inactive" ? recorder.stop() : record();
id("pause").onclick = () => { if (recorder.state === "paused") recorder.resume(); else recorder.pause(); show(true); };
id("file").onchange = ({ target }) => { if (target.files[0]) use(target.files[0]); };
id("cancel").onclick = () => window.close();
id("send").onclick = async () => {
    for (const button of document.querySelectorAll("button")) button.disabled = true;
    say("Sending...");
    let isSent = false;
    try {
        const response = await fetch("?" + new URLSearchParams({ ...meta, type: blob.type }), { method: "POST", body: blob });
        isSent = response.ok;
        say(await response.text());
    } catch {
        say("N3kCord does not answer. Is it still open?");
    }
    if (isSent) return setTimeout(() => window.close(), 1500);
    for (const button of document.querySelectorAll("button")) button.disabled = false;
    show(false);
};`;

const BODY = `<div class="row"><button id="record" autofocus>Record</button><button id="pause" class="quiet" hidden>Pause</button><label class="button">Choose a file<input id="file" type="file" accept="audio/*" style="position: absolute; opacity: 0; width: 1px"></label></div>
<audio id="preview" controls hidden></audio>
<p id="status" role="status">Nothing is sent before you choose Send.</p>
<div class="row" style="margin-top: auto"><button id="send" disabled>Send</button><button id="cancel" class="quiet">Cancel</button></div>`;

/** `key` is another one for each command. */
async function send(context: Context<any>, { channelId, body: { message_reference, allowed_mentions }, send: sendMessage }: CommandMessage, key: string, data: Buffer, query: URLSearchParams) {
    const type = query.get("type") ?? "", waveform = query.get("waveform") ?? "", duration = Number(query.get("duration"));
    if (!data.length || !(duration > 0) || !/^[\w+/=]{1,400}$/.test(waveform)) return { text: "There is nothing to send.", isDone: false };
    const isOgg = /^audio\/(?:webm|ogg)/.test(type);
    const file = type.startsWith("audio/webm") ? webmToOgg(data) : data;
    const filename = `voice-message.${isOgg ? "ogg" : /^audio\/(?:mp4|x-m4a|aac)/.test(type) ? "m4a" : /wav/.test(type) ? "wav" : "mp3"}`;
    const upload = await uploadFile(context, channelId, filename, file);
    if ("problem" in upload) return { text: upload.problem, isDone: false };
    const reply = await sendMessage({
        // If the answer got lost and the user sends the recording again, Discord does not make a second message
        nonce: createHash("sha256").update(key).update(data).digest("base64url").slice(0, 25), enforce_nonce: true,
        flags: IS_VOICE_MESSAGE, channel_id: channelId, content: "", sticker_ids: [], type: 0,
        attachments: [{ id: "0", filename, uploaded_filename: upload.name, waveform, duration_secs: duration }],
        ...message_reference != null && { message_reference }, ...allowed_mentions != null && { allowed_mentions }
    });
    const problem = refusalOf(reply);
    return { text: problem ?? "Sent.", isDone: !problem };
}

/** A server's channel by its name, and a private one by the people in it. */
function nameOf({ cache }: Context<any>, channelId: string) {
    const channel = cache.channels.get(channelId);
    if (channel?.guild_id) return `#${channel.name} in ${cache.guilds.get(channel.guild_id)?.name ?? "a server"}`;
    const people = channel?.recipient_ids?.map((id: string) => cache.users.get(id)).map((user: any) => user?.global_name ?? user?.username ?? "someone");
    return channel?.name || people?.join(", ") || "this channel";
}

// Vencord adds this to Discord's upload menu. The overlay cannot be clicked and hears nothing, so a page in a window of
// Edge records.
export default definePhoenixPlugin({
    name: "VoiceMessages",
    description: "Allows you to send voice messages like on mobile. Send .voice, also as a reply, to open a small window of Microsoft Edge where you record, listen and send. Edge asks for your microphone the first time",
    authors: ["n3k4a-Edu", "Ven", "Vap0r1ze", "Nickyux"],
    vencord: "VoiceMessages",
    settings: {
        noiseSuppression: {
            type: "boolean",
            description: "Noise Suppression",
            default: true
        },
        echoCancellation: {
            type: "boolean",
            description: "Echo Cancellation",
            default: true
        }
    },
    needsCache: true,
    stop: closePages,

    commands: [{
        name: "voice",
        description: "Opens a window to record a voice message for this channel. Nothing is sent before you choose Send there",
        async run(_args, context, message) {
            const { noiseSuppression, echoCancellation } = context.settings, name = nameOf(context, message.channelId), key = randomUUID();
            await showPage(context, {
                title: "Voice message", media: "blob:", body: `<h1>Voice message to ${escapeText(name)}</h1>${BODY}`, script: script({ noiseSuppression, echoCancellation }),
                onPost: (data, query) => send(context, message, key, data, query)
            });
            return "A window opens to record your voice message.";
        }
    }]
});
