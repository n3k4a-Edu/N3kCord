/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";

import { BYTES, writeFields } from "../engine/proto.ts";
import { NOW, runPlugin, runPlugins } from "../engine/testing.ts";
import type { PhoenixPlugin, Setting } from "../engine/types.ts";
import addAttachments from "./addAttachments.ts";
import betterSearch from "./betterSearch.ts";
import copyEmojiMarkdown from "./copyEmojiMarkdown.ts";
import copyFileContents from "./copyFileContents.ts";
import directFileDownload from "./directFileDownload.ts";
import dontRoundMyTimestamps from "./dontRoundMyTimestamps.ts";
import fixImagesQuality from "./fixImagesQuality.ts";
import greetStickerPicker from "./greetStickerPicker.ts";
import hideMedia from "./hideMedia.ts";
import imageFilename from "./imageFilename.ts";
import imageLink from "./imageLink.ts";
import messageLatency from "./messageLatency.ts";
import noMosaic from "./noMosaic.ts";
import openInApp, { apps } from "./openInApp.ts";
import previewMessage from "./previewMessage.ts";
import replaceGoogleSearch from "./replaceGoogleSearch.ts";
import replyTimestamp from "./replyTimestamp.ts";
import revealAllSpoilers from "./revealAllSpoilers.ts";
import reverseImageSearch from "./reverseImageSearch.ts";
import { system } from "./shared/system.ts";
import showTimeoutDuration from "./showTimeoutDuration.ts";
import superReactionTweaks from "./superReactionTweaks.ts";
import translate from "./translate.ts";
import unsuppressEmbeds from "./unsuppressEmbeds.ts";
import validReply from "./validReply.ts";
import validUser from "./validUser.ts";
import viewRaw from "./viewRaw.ts";
import voiceDownload from "./voiceDownload.ts";
import whoReacted from "./whoReacted.ts";

const plugins: PhoenixPlugin<any>[] = [
    addAttachments, betterSearch, copyEmojiMarkdown, copyFileContents, directFileDownload, dontRoundMyTimestamps, fixImagesQuality, greetStickerPicker,
    hideMedia, imageFilename, imageLink, messageLatency, noMosaic, openInApp, previewMessage, replaceGoogleSearch, replyTimestamp, revealAllSpoilers,
    reverseImageSearch, showTimeoutDuration, superReactionTweaks, translate, unsuppressEmbeds, validReply, validUser, viewRaw, voiceDownload, whoReacted
];

const SECOND = 1000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const id = (n: number) => String(300_000_000_000_000_000n + BigInt(n));
/** An id that Discord made at some time. */
const idAt = (time: number, n = 0) => String((BigInt(time - 1_420_070_400_000) << 22n) + BigInt(n));
const ME = id(1), ANN = id(2), BOB = id(3), GUILD = id(10), CHANNEL = id(20), OTHER_CHANNEL = id(21), DM = id(22);
const MESSAGE = idAt(NOW - HOUR);
const MESSAGES = `/channels/${CHANNEL}/messages`;
const LOAD = `GET ${MESSAGES}?limit=1&around=${MESSAGE}`;
const CDN = "https://cdn.discordapp.com/attachments/1/2";
const READY = {
    user: { id: ME, username: "me", global_name: "Me", avatar: "a", email: "me@example.com", phone: "+1" },
    guilds: [{
        id: GUILD, properties: { name: "Guild", owner_id: ME }, channels: [{ id: CHANNEL, type: 0 }, { id: OTHER_CHANNEL, type: 0 }],
        roles: [{ id: GUILD, name: "@everyone", permissions: "0", position: 0 }]
    }],
    merged_members: [[{ user_id: ME, roles: [] }]],
    private_channels: [{ id: DM, type: 1, recipient_ids: [BOB] }],
    users: [{ id: BOB, username: "bob" }]
};

const image = (name = "cat.png", more: object = {}) => ({
    id: id(50), filename: name, size: 1000, url: `${CDN}/${name}?ex=1&hm=2`, proxy_url: `https://media.discordapp.net/attachments/1/2/${name}?ex=1&hm=2`,
    content_type: "image/png", width: 10, height: 20, ...more
});
const message = (more: object = {}): any => ({
    id: MESSAGE, channel_id: CHANNEL, type: 0, author: { id: ANN, username: "ann" }, content: "hello", timestamp: new Date(NOW - HOUR).toISOString(),
    attachments: [], embeds: [], mentions: [], flags: 0, ...more
});
const mine = (more: object = {}) => message({ author: { id: ME, username: "me" }, ...more });
const forwarded = (more: object) => message({ content: "", message_snapshots: [{ message: { content: "", attachments: [], embeds: [], ...more } }] });

type Tester = ReturnType<typeof runPlugin>;
function start(plugin: PhoenixPlugin<any>, settings: Record<string, unknown> = {}, shown?: object) {
    const t = runPlugin(plugin, settings);
    t.signIn(ME, READY);
    if (shown) t.answers[LOAD] = [shown];
    return t;
}
/** What the user is told when they send a command as a reply to MESSAGE. */
const ask = async (t: Tester, text: string, more: object = {}) => (await t.command(text, { channel: CHANNEL, replyTo: MESSAGE, ...more }))?.content;
/** The message as the client gets it, in three ways that have to agree. */
function shows(t: Tester, sent: any) {
    const live = t.dispatch("MESSAGE_CREATE", sent).d, updated = t.dispatch("MESSAGE_UPDATE", sent).d;
    const [listed] = t.response("GET", MESSAGES, [sent]).body;
    assert.deepEqual(live, updated);
    assert.deepEqual(live, listed);
    return live;
}
const staysSame = (t: Tester, sent: any) => assert.deepEqual(shows(t, sent), sent);

let copied: string[];
let downloads: { url: string; name: string; }[];
let opened: string[];
beforeEach(() => {
    copied = [];
    downloads = [];
    opened = [];
    mock.method(system, "copy", async (text: string) => void copied.push(text));
    mock.method(system, "download", async (url: string, name: string) => {
        downloads.push({ url, name });
        return name;
    });
    mock.method(apps, "open", (address: string) => void opened.push(address));
    // No test may reach the internet
    mock.method(globalThis, "fetch", async () => { throw new Error("offline"); });
});
afterEach(() => mock.restoreAll());

/** Answers every fetch, and returns what was asked for. */
function answerFetch(answer: (url: string, options: any) => Response) {
    const calls: { url: string; options: any; }[] = [];
    mock.method(globalThis, "fetch", async (url: string, options: any) => {
        calls.push({ url: String(url), options });
        return answer(String(url), options);
    });
    return calls;
}

test("every plugin says what it is, and its patterns can be used again and again", () => {
    assert.equal(new Set(plugins.map(({ name }) => name)).size, 28);
    for (const plugin of plugins) {
        assert.equal(plugin.vencord, plugin.name);
        assert.equal(plugin.authors[0], "n3k4a-Edu");
        assert.ok(plugin.authors.length > 1 && plugin.description, plugin.name);
        for (const pattern of [plugin.requests, plugin.responses]) assert.ok(!pattern?.global, plugin.name);
        for (const { name, description } of plugin.commands ?? []) assert.ok(/^[a-z]+$/.test(name) && description, plugin.name);
        for (const [key, setting] of Object.entries<Setting>(plugin.settings ?? {})) {
            assert.ok(setting.description, key);
            assert.equal(typeof setting.default, setting.type === "select" ? "string" : setting.type, key);
        }
    }
});

test("only the two for downloads share a command", () => {
    const names = plugins.flatMap(({ commands = [] }) => commands.map(({ name }) => name));
    assert.deepEqual(names.filter((name, i) => names.indexOf(name) !== i), ["download"]);
});

test("commands say so when a message cannot be loaded, and change nothing", async () => {
    const texts: Record<string, string> = { greet: ".greet wumpus" };
    for (const plugin of plugins) {
        for (const { name } of plugin.commands ?? []) {
            if (["attach", "preview", "revealall"].includes(name)) continue;
            const t = start(plugin);
            assert.match(await ask(t, texts[name] ?? `.${name}`), /could not be loaded/, name);
            assert.deepEqual([t.dispatched, copied, downloads, opened, t.calls.map(({ call }) => call)], [[], [], [], [], [LOAD]], name);
        }
    }
});

describe("AddAttachments", () => {
    const NEW = { id: "0", filename: "new.txt", uploaded_filename: "abc/new.txt" };
    const add = (t: Tester, attachments: object[] = [NEW]) => ask(t, ".attach", { attachments });

    test("adds the files next to the old ones", async () => {
        const t = start(addAttachments, {}, mine({ attachments: [image()] }));
        t.answers[`PATCH ${MESSAGES}/${MESSAGE}`] = {};
        assert.equal(await add(t), "Added 1 file.");
        assert.deepEqual(t.calls.at(-1), { call: `PATCH ${MESSAGES}/${MESSAGE}`, body: { attachments: [image(), NEW] } });
    });

    test("only for own messages with room for them", async () => {
        const files = (count: number) => Array.from({ length: count }, () => image());
        for (const [shown, answer] of [
            [message(), /your own messages/],
            [mine({ type: 7 }), /kind of message/],
            [mine({ flags: 1 << 13 }), /kind of message/],
            [mine({ attachments: files(9) }), /room for 1 more file\./],
            [mine({ attachments: files(10) }), /full/]
        ] as const) {
            const t = start(addAttachments, {}, shown);
            assert.match(await add(t, [NEW, { ...NEW, id: "1" }]), answer);
            assert.deepEqual(t.calls.map(({ call }) => call), [LOAD]);
        }
        const t = start(addAttachments);
        assert.match(await add(t, []), /Add the files/);
        assert.deepEqual(t.calls, []);
    });

    test("says when Discord refuses", async () => {
        const t = start(addAttachments, {}, mine());
        t.answers[`PATCH ${MESSAGES}/${MESSAGE}`] = 403;
        assert.match(await add(t), /refused/);
    });
});

describe("BetterSearch", () => {
    const search = (content: string, more: Record<string, string> = {}) =>
        start(betterSearch).requestLater("GET", `/guilds/${GUILD}/messages/search`, null, String(new URLSearchParams({ content, ...more })));

    test("turns filters in the text into those of the search", async () => {
        const { query, outcome } = await search(`cats embedType:image and  embedType: video repliedToUserId:${ANN} mentioneveryone:TRUE slop:5 dogs`, { offset: "25" });
        assert.equal(outcome, "changed");
        assert.deepEqual([...query].sort(), [["content", "cats and dogs"], ["embed_type", "image"], ["embed_type", "video"], ["mention_everyone", "true"], ["offset", "25"], ["replied_to_user_id", ANN], ["slop", "5"]]);
        assert.deepEqual([...(await search("commandName:play embedProvider:YouTube")).query], [["embed_provider", "YouTube"], ["command_name", "play"]]);
    });

    test("leaves other text alone", async () => {
        for (const text of ["slop:101", "slop:05", "mentionEveryone:maybe", "repliedToUserId:ann", "notslop:5", "two  spaces", "includeNsfw:true"]) {
            const { query, outcome } = await search(text);
            assert.deepEqual([outcome, query.get("content"), [...query].length], ["pass", text, 1]);
        }
    });

    test("understands the search with several kinds of results", async () => {
        const body = { tabs: { messages: { content: `slop:2 hi mentionEveryone:false mentionsRoleId:${GUILD}`, limit: 25 }, links: { content: "embedType:gif", embed_type: ["image"] }, files: {} } };
        for (const route of [`/guilds/${GUILD}`, `/channels/${DM}`, "/users/@me"]) {
            const { body: { tabs } } = await start(betterSearch).requestLater("POST", `${route}/messages/search/tabs`, body);
            assert.deepEqual(tabs, { messages: { content: "hi", limit: 25, slop: 2, mention_everyone: false, mentions_role_id: [GUILD] }, links: { embed_type: ["image", "gif"] }, files: {} });
        }
    });
});

describe("CopyEmojiMarkdown", () => {
    test("copies the emojis of the text", async () => {
        const t = start(copyEmojiMarkdown);
        assert.match(await ask(t, ".emoji look <a:dance~1:300000000000000001> 👩‍👧 1 <:cat:300000000000000002> 👩‍👧 ❤", { replyTo: undefined }), /^Copied:\n```\n/);
        assert.deepEqual(copied, ["<a:dance:300000000000000001> 👩‍👧 <:cat:300000000000000002> ❤"]);
        assert.deepEqual(t.calls, []);
    });

    test("copies those of a message, or says that there are none", async () => {
        const t = start(copyEmojiMarkdown, {}, forwarded({ content: "🎉 party" }));
        await ask(t, ".emoji");
        assert.deepEqual(copied, ["🎉"]);
        t.answers[LOAD] = [message({ content: "12 #" })];
        assert.match(await ask(t, ".emoji"), /no emojis/);
        assert.match(await ask(t, ".emoji", { replyTo: undefined }), /`\.emoji \[emojis\]`/);
        assert.equal(copied.length, 1);
    });
});

describe("CopyFileContents", () => {
    const file = (filename: string, content_type = "text/plain; charset=utf-8", more: object = {}) => image(filename, { content_type, ...more });

    test("copies the text file and answers without its contents", async () => {
        const calls = answerFetch(() => new Response("\uFEFFمرحبا secret"));
        const t = start(copyFileContents, {}, message({ attachments: [image(), file("notes.txt", undefined, { size: 2500 })] }));
        assert.equal(await ask(t, ".copyfile"), "Copied `notes.txt` (3 KB).");
        assert.deepEqual([copied, calls.map(({ url }) => url)], [["مرحبا secret"], [`${CDN}/notes.txt?ex=1&hm=2`]]);
    });

    test("reads the encoding that Discord names, and takes a file by its number", async () => {
        answerFetch(url => new Response(url.includes("b.txt") ? Buffer.from([0xe3, 0xd1]) : "first"));
        const t = start(copyFileContents, {}, forwarded({ attachments: [file("a.txt"), file("b.txt", "text/plain; charset=windows-1256")] }));
        await ask(t, ".copyfile 2");
        assert.deepEqual(copied, ["مر"]);
        assert.match(await ask(t, ".copyfile 3"), /has 2 files/);
    });

    test("refuses what is not text, too big or not on Discord", async () => {
        const calls = answerFetch(() => new Response(Buffer.from([0x50, 0, 0xff])));
        for (const [attachments, answer] of [
            [[], /no text file/],
            [[image()], /no text file/],
            [[file("big.txt", undefined, { size: 1_000_001 })], /too big/],
            [[file("a.zip", "application/zip")], /not a text file/],
            [[file("a.txt", "text/plain; charset=nonsense")], /not a text file/],
            [[file("a.txt", undefined, { url: "https://example.com/a.txt" })], null]
        ] as const) {
            const before = calls.length, t = runPlugin(copyFileContents);
            t.signIn(ME);
            t.answers[LOAD] = [message({ attachments })];
            const answered = ask(t, ".copyfile");
            if (answer) assert.match(await answered, answer);
            else await assert.rejects(answered, /CopyFileContents failed/);
            if (!answer) assert.equal(calls.length, before);
        }
        assert.deepEqual(copied, []);
    });
});

describe("DirectFileDownload and VoiceDownload", () => {
    const VOICE = image("voice-message.ogg", { content_type: "audio/ogg", waveform: "AAA", duration_secs: 2 });

    test("saves the only file, one of several or all", async () => {
        const t = start(directFileDownload, {}, message({ attachments: [image()] }));
        assert.equal(await ask(t, ".download"), "Saved in your Downloads folder: `cat.png`");
        assert.deepEqual(downloads.splice(0), [{ url: image().url, name: "cat.png" }]);

        t.answers[LOAD] = [message({ attachments: [image("a.png"), image("b.png")] })];
        assert.match(await ask(t, ".download"), /1\. `a\.png`\n2\. `b\.png`/);
        assert.match(await ask(t, ".download 3"), /has 2 files/);
        assert.match(await ask(t, ".download x"), /has 2 files/);
        assert.deepEqual(downloads, []);
        await ask(t, ".download 2");
        await ask(t, ".download all");
        assert.deepEqual(downloads.map(({ name }) => name), ["b.png", "a.png", "b.png"]);
        t.answers[LOAD] = [message()];
        assert.match(await ask(t, ".download"), /no files/);
    });

    test("both name a voice message by its date", async () => {
        for (const plugin of [directFileDownload, voiceDownload]) {
            const t = start(plugin, {}, message({ flags: 1 << 13, attachments: [VOICE] }));
            assert.equal(await ask(t, ".download"), "Saved in your Downloads folder: `voice-message-2025-12-24.ogg`");
        }
        assert.equal(downloads[1].url, VOICE.url);
    });

    test("VoiceDownload alone leaves other files, and together the first one answers", async () => {
        const t = start(voiceDownload, {}, message({ attachments: [image()] }));
        assert.match(await ask(t, ".download"), /not a voice message/);
        assert.deepEqual(downloads, []);
        const both = runPlugins([directFileDownload, voiceDownload]);
        both.signIn(ME);
        both.answers[LOAD] = [message({ attachments: [image()] })];
        await ask(both, ".download");
        assert.equal(downloads.length, 1);
    });
});

describe("DontRoundMyTimestamps", () => {
    const at = (age: number) => Math.floor((NOW - age) / 1000);
    const text = (age: number) => `since <t:${at(age)}:R>!`;
    const shown = (age: number) => shows(start(dontRoundMyTimestamps), message({ content: text(age) })).content;

    test("rounds down and adds the date", () => {
        for (const [age, words] of [[1.9, "1 day ago"], [25.9, "25 days ago"], [26, "1 month ago"], [89, "2 months ago"], [340, "11 months ago"], [364, "11 months ago"], [7.6 * 365.25, "7 years ago"], [366, "1 year ago"]] as const) {
            // Discord says "a year" from 11 months on
            if (words === "11 months ago") assert.match(shown(age * DAY), /^since 1 year ago/);
            else assert.equal(shown(age * DAY), `since ${words} (<t:${at(age * DAY)}:D>)!`);
        }
    });

    test("leaves those alone that still count, are code, or can be edited", () => {
        const t = start(dontRoundMyTimestamps), old = text(400 * DAY);
        for (const content of [text(DAY - MINUTE), text(-400 * DAY), `\`${old}\``, `\`\`\`${old}\`\`\``, `<t:${at(400 * DAY)}:f>`]) staysSame(t, message({ content }));
        staysSame(t, mine({ content: old }));
        const reply = shows(t, mine({ content: old, referenced_message: message({ content: old }) }));
        assert.deepEqual([reply.content, reply.referenced_message.content], [old, `since 1 year ago (<t:${at(400 * DAY)}:D>)!`]);
        assert.match(shows(t, forwarded({ content: old })).message_snapshots[0].message.content, /1 year ago/);
    });

    test("speaks the language of the client", () => {
        const field = (no: number, value: Buffer) => writeFields([{ no, type: BYTES, value }]);
        for (const [settings, words] of [
            [field(12, field(1, field(1, Buffer.from("de")))), "vor 1 Jahr"],
            [field(12, Buffer.from("not a message")), "1 year ago"],
            [field(12, field(1, field(1, Buffer.from("<b>")))), "1 year ago"]
        ] as const) {
            const t = runPlugin(dontRoundMyTimestamps);
            t.signIn(ME, { ...READY, user_settings_proto: settings.toString("base64") });
            assert.ok(shows(t, message({ content: text(400 * DAY) })).content.startsWith(`since ${words} (`));
        }
    });
});

describe("FixImagesQuality", () => {
    test("loads the original of others' pictures up to the limit", () => {
        const t = start(fixImagesQuality), small = image(), big = image("big.png", { size: 8_000_001 }), video = image("a.mp4", { content_type: "video/mp4" });
        assert.deepEqual(shows(t, message({ attachments: [small, big, video] })).attachments, [{ ...small, proxy_url: small.url }, big, video]);
        assert.equal(shows(t, forwarded({ attachments: [small] })).message_snapshots[0].message.attachments[0].proxy_url, small.url);
        t.set("maxSize", 9);
        assert.equal(shows(t, message({ attachments: [big] })).attachments[0].proxy_url, big.url);
    });

    test("leaves the user's own, and addresses that are not Discord's", () => {
        const t = start(fixImagesQuality);
        staysSame(t, mine({ attachments: [image()] }));
        staysSame(t, message({ attachments: [image("a.png", { url: "https://example.com/a.png" }), image("b.png", { url: "https://media.discordapp.net/b.png" })] }));
        t.dispatch("MESSAGE_UPDATE", { id: MESSAGE, channel_id: CHANNEL, embeds: [] });
    });
});

describe("GreetStickerPicker", () => {
    test("greets with the sticker that was asked for", async () => {
        const t = start(greetStickerPicker, {}, message({ type: 7, content: "" }));
        t.answers[`POST /channels/${CHANNEL}/greet`] = {};
        assert.equal(await ask(t, ".greet Nelly"), "Greeted.");
        assert.deepEqual(t.calls.at(-1), { call: `POST /channels/${CHANNEL}/greet`, body: { sticker_ids: ["751606379340365864"], message_reference: { channel_id: CHANNEL, message_id: MESSAGE } } });
        t.answers[`POST /channels/${CHANNEL}/greet`] = 403;
        assert.match(await ask(t, ".greet nelly"), /refused/);
    });

    test("lists the names, and only greets welcome messages", async () => {
        const t = start(greetStickerPicker, {}, message());
        for (const text of [".greet", ".greet constructor"]) assert.match(await ask(t, text), /wumpus, nelly, clyde/);
        assert.deepEqual(t.calls, []);
        assert.match(await ask(t, ".greet wumpus"), /welcome message/);
        assert.deepEqual(t.calls.map(({ call }) => call), [LOAD]);
    });
});

describe("HideMedia", () => {
    const media = { attachments: [image()], embeds: [{ type: "rich" }], sticker_items: [{ id: "1" }] };

    test("hides the media until the command is used again, also after a restart", async () => {
        const t = start(hideMedia, {}, message(media));
        assert.match(await ask(t, ".hidemedia"), /is hidden/);
        const hidden = { attachments: [], embeds: [], sticker_items: [], content: "hello\n-# Media hidden" };
        assert.deepEqual(t.dispatched, [{ op: 0, t: "MESSAGE_UPDATE", s: null, d: message(hidden) }]);
        assert.deepEqual(shows(t, message(media)), message(hidden));
        staysSame(t, message({ ...media, id: id(99) }));

        const later = runPlugin(hideMedia);
        later.saved.HideMedia = t.saved.HideMedia;
        later.signIn(ME, READY);
        assert.deepEqual(shows(later, message(media)), message(hidden));

        assert.match(await ask(t, ".hidemedia"), /shown again/);
        assert.deepEqual(t.dispatched[1].d, message(media));
        assert.deepEqual(t.saved.HideMedia, { hidden: [] });
        staysSame(t, message(media));
    });

    test("knows ids that are numbers", () => {
        const t = runPlugin(hideMedia);
        t.saved.HideMedia = { hidden: [MESSAGE] };
        t.signIn(ME);
        assert.deepEqual(t.dispatch("MESSAGE_UPDATE", message({ ...media, id: BigInt(MESSAGE), author: { id: BigInt(ANN) } })).d.attachments, []);
    });

    test("hides what is forwarded and what has only components", async () => {
        const t = start(hideMedia, {}, forwarded(media));
        await ask(t, ".hidemedia");
        const { content, message_snapshots: [{ message: inner }] } = t.dispatched[0].d;
        assert.deepEqual([content, inner.content, inner.attachments], ["", "-# Media hidden", []]);

        const other = start(hideMedia, {}, message({ content: "", flags: 1 << 15 | 4, components: [{ type: 17 }] }));
        await ask(other, ".hidemedia");
        assert.deepEqual([other.dispatched[0].d.flags, other.dispatched[0].d.content, other.dispatched[0].d.components], [4, "-# Media hidden", []]);
    });

    test("an edit of an own hidden message keeps its files", async () => {
        const t = start(hideMedia, {}, mine(media)), route = `${MESSAGES}/${MESSAGE}`;
        await ask(t, ".hidemedia");
        assert.deepEqual([t.dispatched[0].d.content, t.dispatched[0].d.attachments], ["hello", []]);
        assert.deepEqual(t.request("PATCH", route, { content: "new", attachments: [] }).body, { content: "new" });
        assert.equal(shows(t, mine({ ...media, content: "" })).content, "-# Media hidden");
        assert.deepEqual(t.request("PATCH", route, { content: "-# Media hidden\nnew" }).body, { content: "new" });
        assert.deepEqual((t.response("PATCH", route, mine(media)).body as any).attachments, []);
        assert.deepEqual(t.request("PATCH", `${MESSAGES}/${id(98)}`, { attachments: [] }).body, { attachments: [] });
    });

    test("says when there is nothing to hide", async () => {
        const t = start(hideMedia, {}, message());
        assert.match(await ask(t, ".hidemedia"), /no media/);
        assert.deepEqual([t.dispatched, t.saved], [[], {}]);
    });
});

describe("ImageFilename", () => {
    test("names images below the message, and as alt text", () => {
        const t = start(imageFilename), described = image("dog_1.JPG", { description: "A dog" });
        const { content, attachments } = shows(t, message({ attachments: [image(), described, image("a.pdf")] }));
        assert.equal(content, "hello\n-# `cat.png`\n-# `dog_1.JPG`");
        assert.deepEqual(attachments.map(({ description }: any) => description), ["cat.png", "A dog", undefined]);
        assert.equal(shows(t, forwarded({ attachments: [image()] })).message_snapshots[0].message.content, "-# `cat.png`");
        t.set("showFullUrl", true);
        assert.equal(shows(t, message({ content: "", attachments: [image()] })).content, `-# <${CDN}/cat.png?ex=1&hm=2>`);
    });

    test("gives the link of GIFs, unless it can be read already", () => {
        const t = start(imageFilename), url = "https://tenor.com/view/cat-1", embeds = [{ type: "gifv", url }];
        assert.equal(shows(t, message({ content: url, embeds })).content, `${url}\n-# <${url}>`);
        staysSame(t, message({ content: `look ${url}`, embeds }));
        staysSame(t, message({ embeds: [{ type: "rich", url: "https://example.com/a.png" }, { type: "image", url: "https://example.com/a" }] }));
        assert.equal(shows(t, message({ content: "https://example.com/x/a.png", embeds: [{ type: "image", url: "https://example.com/x/a.png" }] })).content, "https://example.com/x/a.png\n-# `a.png`");
        staysSame(t, mine({ attachments: [image()] }));
    });
});

describe("ImageLink", () => {
    const url = "https://example.com/a.png", embeds = [{ type: "image", url }];

    test("marks a message that is only a link to media", () => {
        const t = start(imageLink);
        for (const shown of [message({ content: url, embeds }), mine({ content: url, embeds: [{ type: "gifv" }] })]) assert.equal(shows(t, shown).content, `${url} \u2060`);
        for (const more of [{ content: url }, { content: `see ${url}`, embeds }, { content: `<${url}>`, embeds }, { content: url, embeds: [{ type: "article" }] }]) staysSame(t, message(more));
    });

    test("takes the mark out of what the user sends", () => {
        const t = start(imageLink);
        assert.deepEqual(t.request("PATCH", `${MESSAGES}/${MESSAGE}`, { content: `${url} \u2060 hi` }).body, { content: `${url} hi` });
        assert.deepEqual(t.request("POST", MESSAGES, { content: `${url} \u2060` }).body, { content: url });
        assert.equal(t.request("POST", MESSAGES, { content: "a\u2060b" }).outcome, "pass");
    });
});

describe("MessageLatency", () => {
    const KOTLIN = 1_471_228_928;
    const sent = (delay: number, more: object = {}) => message({ id: idAt(NOW), nonce: idAt(NOW - delay), ...more });
    const note = (delay: number, settings = {}, more = {}) => start(messageLatency, settings).dispatch("MESSAGE_CREATE", sent(delay, more)).d.content;

    test("says how late a message is, or how far ahead the clock", () => {
        assert.equal(note(5400), "hello\n-# This message was sent with a delay of 5 seconds");
        assert.equal(note(DAY + 2 * HOUR + SECOND), "hello\n-# This message was sent with a delay of 1 day, 2 hours and 1 second");
        assert.equal(note(-3 * MINUTE), "hello\n-# This user's clock is 3 minutes ahead");
        assert.equal(note(5400, { showMillis: true }), "hello\n-# This message was sent with a delay of 5 seconds and 400 milliseconds");
        assert.deepEqual([note(1400), note(1500, { latency: 3 }), note(1000, { latency: 1 })], ["hello", "hello", "hello\n-# This message was sent with a delay of 1 second"]);
    });

    test("knows old Android clients", () => {
        assert.equal(note(-KOTLIN), "hello\n-# User is suspected to be on an old Discord Android client");
        assert.match(note(-KOTLIN + 5000), /delay of 5 seconds\. User is suspected/);
        assert.equal(note(-KOTLIN, { detectDiscordKotlin: false }), "hello");
    });

    test("skips bots, own messages and nonces that are no ids, and reads numbers", () => {
        for (const more of [{ author: { id: ANN, bot: true } }, { author: { id: ME } }, { nonce: undefined }, { nonce: "abc" }]) assert.equal(note(5000, {}, more), "hello");
        assert.match(note(5000, {}, { id: BigInt(idAt(NOW)), nonce: BigInt(idAt(NOW - 5000)), author: { id: BigInt(ANN) } }), /5 seconds/);
    });

    test("the line stays when Discord adds embeds", () => {
        const t = start(messageLatency);
        t.dispatch("MESSAGE_CREATE", sent(5000));
        assert.match(t.dispatch("MESSAGE_UPDATE", message({ id: idAt(NOW), embeds: [{}] })).d.content, /5 seconds$/);
        assert.deepEqual(t.dispatch("MESSAGE_UPDATE", { id: idAt(NOW), channel_id: CHANNEL }).d, { id: idAt(NOW), channel_id: CHANNEL });
        assert.equal(t.dispatch("MESSAGE_UPDATE", message()).outcome, "pass");
    });
});

describe("NoMosaic", () => {
    test("puts images below each other and keeps other files", () => {
        const t = start(noMosaic), a = image("a.png"), b = image("b.png", { flags: 1 << 5, content_scan_version: 1 }), video = image("c.mp4", { content_type: "video/mp4" });
        const { attachments, embeds } = shows(t, message({ attachments: [a, video, b], embeds: [{ type: "link" }] }));
        assert.deepEqual(attachments, [video]);
        assert.deepEqual(embeds.map(({ type, url }: any) => [type, url]), [["image", a.url], ["image", b.url], ["link", undefined]]);
        const { url, proxy_url, width, height } = embeds[0].thumbnail;
        assert.deepEqual({ url, proxy_url, width, height }, { url: a.url, proxy_url: a.proxy_url, width: 10, height: 20 });
        assert.equal(embeds[1].content_scan_version, 1);
        assert.equal(shows(t, forwarded({ attachments: [a, b] })).message_snapshots[0].message.embeds.length, 2);
    });

    test("never uncovers an image", () => {
        const t = start(noMosaic);
        for (const covered of [image("SPOILER_a.png"), image("a.png", { flags: 1 << 3 }), image("a.png", { flags: 1 << 4 | 1 << 5 }), image("a.png", { flags: 1 << 6 })]) {
            staysSame(t, message({ attachments: [covered, image("b.png")] }));
            assert.deepEqual(shows(t, message({ attachments: [covered, image("b.png"), image("c.png")] })).attachments, [covered]);
        }
    });

    test("leaves one image, own messages and too many embeds", () => {
        const t = start(noMosaic), two = [image("a.png"), image("b.png")];
        staysSame(t, message({ attachments: [image()] }));
        staysSame(t, mine({ attachments: two }));
        staysSame(t, message({ attachments: two, embeds: Array.from({ length: 9 }, () => ({ type: "rich" })) }));
    });
});

describe("OpenInApp", () => {
    const open = async (text: string, settings = {}) => {
        const answer = await ask(start(openInApp, settings), `.open ${text}`, { replyTo: undefined });
        return [answer, ...opened.splice(0)];
    };

    test("makes the address of each app", async () => {
        assert.deepEqual(await open("https://open.spotify.com/intl-de/track/4cOdK2wGLETKBW3PvgPWqT?si=x"), ["Opened in Spotify.", "spotify://track/4cOdK2wGLETKBW3PvgPWqT"]);
        assert.deepEqual(await open("<https://store.steampowered.com/app/570/Dota_2/>"), ["Opened in Steam.", "steam://openurl/https://store.steampowered.com/app/570/Dota_2/"]);
        assert.deepEqual(await open("https://store.epicgames.com/en-US/p/fortnite?x=1"), ["Opened in the Epic Games Launcher.", "com.epicgames.launcher://store/en-US/p/fortnite"]);
        assert.deepEqual(await open("https://tidal.com/browse/album/123?u"), ["Opened in Tidal.", "tidal://album/123"]);
        assert.deepEqual(await open("https://music.apple.com/eg/album/some-name/1440?i=1"), ["Opened in iTunes.", "itunes://music.apple.com/us/album/some-name/1440"]);
    });

    test("opens nothing else", async () => {
        for (const text of ["https://example.com", "https://open.spotify.com.evil.com/track/1", "http://open.spotify.com/track/1", "steam://run/570", "https://store.epicgames.com/", "calc.exe"])
            assert.deepEqual(await open(text), ["There is no link to one of the apps in it."], text);
        assert.deepEqual(await open("https://open.spotify.com/track/1", { spotify: false }), ["There is no link to one of the apps in it."]);
        assert.deepEqual(await open("https://store.epicgames.com/a/../../apps/x"), ["Opened in the Epic Games Launcher.", "com.epicgames.launcher://store/apps/x"]);
        const [, address] = await open("https://steamcommunity.com/a,b;c$(d'");
        assert.doesNotMatch(address, /[,;$('"\s]/);
    });

    test("follows short links with a single request", async () => {
        const calls = answerFetch(() => new Response(null, { status: 307, headers: { location: "https://open.spotify.com/album/abc?si=1" } }));
        assert.deepEqual(await open("https://spotify.link/xyz"), ["Opened in Spotify.", "spotify://album/abc"]);
        assert.deepEqual(calls.map(({ url, options }) => [url, options.method, options.redirect]), [["https://spotify.link/xyz", "HEAD", "manual"]]);
        answerFetch(() => new Response(null, { status: 302, headers: { location: "file:///C:/Windows/notepad.exe" } }));
        assert.deepEqual(await open("https://s.team/p/abc"), ["There is no link to one of the apps in it."]);
    });

    test("finds the link in a message", async () => {
        const t = start(openInApp, {}, message({ content: "a https://example.com [song](https://open.spotify.com/track/1)" }));
        assert.equal(await ask(t, ".open"), "Opened in Spotify.");
        assert.deepEqual(opened, ["spotify://track/1"]);
        assert.match(await ask(t, ".open", { replyTo: undefined }), /`\.open \[link\]`/);
    });
});

describe("PreviewMessage", () => {
    test("shows the text as the user's own, only to them", async () => {
        const t = start(previewMessage);
        const shown = await t.command(".preview **hi**\nthere", { channel: CHANNEL });
        assert.equal(shown!.content, "**hi**\nthere\n-# This is only a preview. The text is copied.");
        assert.deepEqual([shown!.flags, shown!.author.username, shown!.type], [64, "me", 0]);
        assert.ok(!("email" in shown!.author) && !("phone" in shown!.author));
        assert.deepEqual([copied, t.calls], [["**hi**\nthere"], []]);
        t.set("copyText", false);
        assert.equal((await t.command(".preview x", { channel: CHANNEL }))!.content, "x\n-# This is only a preview.");
        assert.equal(copied.length, 1);
    });

    test("shows the reply and names the files", async () => {
        const t = start(previewMessage, {}, message());
        const shown = await t.command(".preview", { channel: CHANNEL, replyTo: MESSAGE, attachments: [{ id: "0", filename: "a.png", uploaded_filename: "x" }] });
        assert.equal(shown!.content, "-# Files: `a.png`\n-# This is only a preview.");
        assert.deepEqual([shown!.type, shown!.referenced_message.content, shown!.message_reference.message_id], [19, "hello", MESSAGE]);
        assert.match(await ask(t, ".preview"), /`\.preview <text>`/);
        assert.deepEqual(copied, []);
    });
});

describe("ReplaceGoogleSearch and ReverseImageSearch", () => {
    const links = async (t: Tester, text: string, more: object = {}) => {
        const answer = await t.command(text, { channel: CHANNEL, ...more });
        return answer!.embeds[0]?.description.split("\n") ?? answer!.content;
    };

    test("links every engine, or only the chosen one", async () => {
        const t = start(replaceGoogleSearch, { customEngineName: "Mine", customEngineURL: "https://example.com/?s=" });
        const all = await links(t, ".search cats & (dogs)");
        assert.equal(all.length, 12);
        assert.deepEqual([all[0], all[11]], ["[Google](<https://www.google.com/search?q=cats%20%26%20%28dogs%29>)", "[Mine](<https://example.com/?s=cats%20%26%20%28dogs%29>)"]);
        t.set("replacementEngine", "Kagi");
        assert.deepEqual(await links(t, ".search x"), ["[Kagi](<https://kagi.com/search?q=x>)"]);
        t.set("replacementEngine", "custom");
        assert.deepEqual(await links(t, ".search x"), ["[Mine](<https://example.com/?s=x>)"]);
        t.set("customEngineURL", "javascript:alert(1)//");
        assert.equal((await links(t, ".search x")).length, 11);
    });

    test("searches for the text of a message, cut to what an engine reads", async () => {
        const t = start(replaceGoogleSearch, { replacementEngine: "Bing" }, forwarded({ content: "👍".repeat(400) }));
        assert.deepEqual(await links(t, ".search", { replyTo: MESSAGE }), [`[Bing](<https://www.bing.com/search?q=${encodeURIComponent("👍".repeat(300))}>)`]);
        t.answers[LOAD] = [message({ content: "" })];
        assert.match(await links(t, ".search", { replyTo: MESSAGE }), /no text/);
        assert.match(await links(t, ".search"), /`\.search \[words\]`/);
    });

    test("links the picture that was asked for", async () => {
        const t = start(reverseImageSearch, {}, message({
            attachments: [image("a.txt", { content_type: "text/plain" }), image()], embeds: [{ thumbnail: { url: "https://example.com/t.png" } }, {}],
            sticker_items: [{ id: "7", format_type: 3 }, { id: "8", format_type: 1 }]
        }));
        const first = await links(t, ".imagesearch", { replyTo: MESSAGE });
        assert.equal(first.length, 7);
        assert.equal(first[0], `[Google](<https://lens.google.com/uploadbyurl?url=${encodeURIComponent(image().url)}>)`);
        assert.match((await links(t, ".imagesearch 2", { replyTo: MESSAGE }))[2], /saucenao\.com\/search\.php\?url=https%3A%2F%2Fexample\.com%2Ft\.png/);
        assert.match((await links(t, ".imagesearch 3", { replyTo: MESSAGE }))[2], /stickers%2F8\.png/);
        assert.match(await links(t, ".imagesearch 4", { replyTo: MESSAGE }), /has 3 pictures/);
        t.answers[LOAD] = [message()];
        assert.match(await links(t, ".imagesearch", { replyTo: MESSAGE }), /no picture/);
    });
});

describe("ReplyTimestamp", () => {
    const seconds = (time: number) => Math.floor(time / 1000);
    const reply = (age: number, original: object = {}) => mine({ id: idAt(NOW), type: 19, referenced_message: message({ id: idAt(NOW - age), ...original }) });

    test("puts the time before the text in the preview", () => {
        const t = start(replyTimestamp);
        const shown = shows(t, reply(0));
        assert.deepEqual([shown.content, shown.referenced_message.content], ["hello", `<t:${seconds(NOW)}:t> hello`]);
        assert.equal(shows(t, reply(3 * DAY)).referenced_message.content, `<t:${seconds(NOW - 3 * DAY)}:f> hello`);
        assert.equal(shows(t, reply(0, { content: "", attachments: [image()] })).referenced_message.content, `<t:${seconds(NOW)}:t> *Click to see attachment*`);
        const { d } = t.dispatch("MESSAGE_CREATE", { ...reply(0), id: BigInt(idAt(NOW)), referenced_message: { id: BigInt(idAt(NOW)), content: "x" } });
        assert.match(d.referenced_message.content, /:t> x$/);
    });

    test("the time never gets into an edited message", () => {
        const t = start(replyTimestamp), edit = (content: string) => t.request("PATCH", `${MESSAGES}/${idAt(NOW)}`, { content }).body as any;
        const shown = (original: object) => shows(t, reply(0, original)).referenced_message.content;
        assert.deepEqual(edit(shown({ content: "two words" })), { content: "two words" });
        assert.deepEqual(edit(shown({ content: "", embeds: [{}] })), { content: "" });
        assert.deepEqual(edit(`<t:${seconds(NOW) + 1}:t> x`), { content: `<t:${seconds(NOW) + 1}:t> x` });
    });

    test("leaves deleted ones and those without text", () => {
        const t = start(replyTimestamp);
        for (const shown of [message(), mine({ referenced_message: null }), reply(0, { content: "", type: 7 })]) staysSame(t, shown);
    });
});

describe("RevealAllSpoilers", () => {
    const SPOILED = { content: "a ||b|| `||c||` ||d `x`||", attachments: [image("SPOILER_x.png", { flags: 1 << 3 | 1 << 5 })], embeds: [{ description: "||e||", fields: [{ name: "n", value: "||f||" }] }], components: [{ type: 11, spoiler: true }] };
    const CLEAR = { content: "a b `||c||` d `x`", attachments: [image("x.png", { flags: 1 << 5, url: image("SPOILER_x.png").url, proxy_url: image("SPOILER_x.png").proxy_url })], embeds: [{ description: "e", fields: [{ name: "n", value: "f" }] }], components: [{ type: 11, spoiler: false }] };

    test("reveals one message, loaded or not", async () => {
        const t = start(revealAllSpoilers, {}, message(SPOILED));
        assert.match(await ask(t, ".reveal"), /revealed/);
        assert.deepEqual(t.dispatched[0].d, message(CLEAR));
        t.response("GET", MESSAGES, [message(SPOILED)]);
        t.calls.length = 0;
        await ask(t, ".reveal");
        assert.deepEqual([t.calls, t.dispatched[1].d], [[], message(CLEAR)]);
        assert.match(await ask(start(revealAllSpoilers, {}, message()), ".reveal"), /no spoilers/);
    });

    test("never changes the user's own messages, as they are edited from what is shown", async () => {
        const t = start(revealAllSpoilers, {}, mine(SPOILED));
        assert.equal(await ask(t, ".reveal"), CLEAR.content);
        t.response("GET", MESSAGES, [mine(SPOILED)]);
        assert.match(await ask(t, ".revealall", { replyTo: undefined }), /no spoilers/);
        assert.deepEqual(t.dispatched, []);
    });

    test("reveals the loaded messages of this channel only", async () => {
        const t = start(revealAllSpoilers);
        t.response("GET", MESSAGES, [message({ id: id(3), content: "||1||" }), message({ id: id(2) })]);
        t.response("GET", `/channels/${OTHER_CHANNEL}/messages`, [message({ id: id(4), channel_id: OTHER_CHANNEL, content: "||x||" })]);
        t.dispatch("MESSAGE_CREATE", message({ id: BigInt(id(5)), channel_id: BigInt(CHANNEL), author: { id: BigInt(ANN) }, content: "||2||" }));
        assert.match(await ask(t, ".revealall", { replyTo: undefined }), /2 messages/);
        assert.deepEqual(t.dispatched.map(({ d }) => [String(d.id), d.content]), [[id(3), "1"], [id(5), "2"]]);
    });
});

describe("ShowTimeoutDuration", () => {
    const until = (ms: number) => new Date(NOW + ms).toISOString();
    const member = (communication_disabled_until: string | null, more: object = {}) => ({ guild_id: GUILD, user: { id: ANN, username: "ann" }, roles: [], communication_disabled_until, ...more });
    const line = (ms: number) => `hello\n-# timeout ends <t:${Math.floor((NOW + ms) / 1000)}:R>`;
    const contents = (t: Tester) => t.dispatched.splice(0).map(({ d }) => d.content);

    test("shows the line while a timeout lasts", async () => {
        const t = start(showTimeoutDuration);
        t.response("GET", MESSAGES, [message(), message({ id: id(2), author: { id: BOB, username: "bob" } })]);
        t.dispatch("GUILD_MEMBER_UPDATE", member(until(HOUR)));
        assert.deepEqual(contents(t), [line(HOUR)]);
        assert.deepEqual(t.response("GET", MESSAGES, [message()]).body, [message({ content: line(HOUR) })]);
        assert.equal(t.dispatch("MESSAGE_UPDATE", message({ guild_id: GUILD })).d.content, line(HOUR));
        // A new nickname says nothing about it
        t.dispatch("GUILD_MEMBER_UPDATE", member(until(HOUR), { nick: "Annie" }));
        assert.deepEqual(contents(t), []);
        await t.pass(HOUR);
        assert.deepEqual(contents(t), ["hello"]);
        assert.deepEqual(t.calls, []);
    });

    test("changes with the timeout and goes away when it is lifted", async () => {
        const t = start(showTimeoutDuration);
        t.response("GET", MESSAGES, [message()]);
        t.dispatch("GUILD_MEMBER_UPDATE", member(until(HOUR)));
        t.dispatch("GUILD_MEMBER_UPDATE", member(until(MINUTE)));
        t.dispatch("GUILD_MEMBER_UPDATE", member(null));
        assert.deepEqual(contents(t), [line(HOUR), line(MINUTE), "hello"]);
        await t.pass(HOUR);
        assert.deepEqual(contents(t), []);
        t.dispatch("GUILD_MEMBER_UPDATE", member(until(-HOUR)));
        assert.deepEqual(contents(t), []);
    });

    test("takes the line away for members known from the cache too", async () => {
        const t = runPlugin(showTimeoutDuration);
        t.signIn(ME, { ...READY, guilds: [{ ...READY.guilds[0], members: [member(until(HOUR))] }] });
        assert.equal((t.response("GET", MESSAGES, [message()]).body as any)[0].content, line(HOUR));
        await t.pass(HOUR);
        assert.deepEqual(contents(t), ["hello"]);
    });

    test("only for those who may time out members, and with ids that are numbers", () => {
        for (const [owner, expected] of [[ME, [line(HOUR)]], [BOB, []]] as const) {
            const t = runPlugin(showTimeoutDuration);
            const big = BigInt;
            t.signIn(ME, { user: { id: big(ME), username: "me" }, guilds: [{ id: big(GUILD), owner_id: big(owner), channels: [{ id: big(CHANNEL), type: 0 }], roles: [] }], merged_members: [[{ user_id: big(ME), roles: [] }]] });
            t.response("GET", MESSAGES, [message()]);
            t.dispatch("GUILD_MEMBER_UPDATE", { guild_id: big(GUILD), user: { id: big(ANN), username: "ann" }, roles: [], communication_disabled_until: until(HOUR) });
            assert.deepEqual(contents(t), expected);
        }
    });
});

describe("SuperReactionTweaks", () => {
    const reaction = (user: string, more: object = {}) => ({ user_id: user, channel_id: CHANNEL, message_id: MESSAGE, emoji: { id: null, name: "👍" }, burst: true, type: 1, burst_colors: ["#fff"], ...more });
    const plays = (t: Tester, user: string) => t.dispatch("MESSAGE_REACTION_ADD", reaction(user)).d.burst;

    test("lets only so many play at once", async () => {
        const t = start(superReactionTweaks, { superReactionPlayingLimit: 2 });
        assert.deepEqual([id(5), id(6), id(7)].map(user => plays(t, user)), [true, true, false]);
        assert.deepEqual(t.dispatch("MESSAGE_REACTION_ADD", reaction(id(8))).d, { user_id: id(8), channel_id: CHANNEL, message_id: MESSAGE, emoji: { id: null, name: "👍" }, burst: false, type: 0 });
        assert.equal(plays(t, ME), true);
        await t.pass(5000);
        assert.equal(plays(t, id(9)), true);
        // The client has to take away the kind it was given
        const removed = (user: string) => t.dispatch("MESSAGE_REACTION_REMOVE", { ...reaction(user), burst_colors: undefined }).d;
        assert.deepEqual([removed(id(7)).type, removed(id(5)).type, removed(id(7)).type], [0, 1, 1]);
    });

    test("0 lets none play, and normal ones are never touched", () => {
        const t = start(superReactionTweaks, { superReactionPlayingLimit: 0 });
        assert.equal(plays(t, id(5)), false);
        assert.equal(t.dispatch("MESSAGE_REACTION_ADD", reaction(id(5), { burst: false, type: 0 })).outcome, "pass");
    });

    test("makes reactions of the picker super only with Nitro and when asked to", async () => {
        const route = `${MESSAGES}/${MESSAGE}/reactions/${encodeURIComponent("cat:300000000000000040")}/@me`;
        const react = async (settings: object, premium_type: number, query = "location=Message%20Reaction%20Picker&type=0") => {
            const t = runPlugin(superReactionTweaks, settings as any);
            t.signIn(ME, { ...READY, user: { ...READY.user, premium_type } });
            const { query: sent } = await t.requestLater("PUT", route, null, query);
            return { t, type: sent.get("type") };
        };
        const on = { superReactByDefault: true };
        assert.equal((await react({}, 2)).type, "0");
        assert.equal((await react(on, 0)).type, "0");
        assert.equal((await react(on, 2, "location=Message%20Hover%20Bar&type=0")).type, "0");
        const { t, type } = await react(on, 2);
        assert.equal(type, "1");
        const own = reaction(ME, { emoji: { id: "300000000000000040", name: "cat" } });
        assert.equal(t.dispatch("MESSAGE_REACTION_ADD", own).d.burst, true);
        t.dispatch("MESSAGE_REACTION_ADD", own);
        assert.deepEqual(t.dispatched.map(({ t: name, d }) => [name, d.type, d.burst]), [["MESSAGE_REACTION_REMOVE", 0, false]]);
    });
});

describe("Translate", () => {
    const google = (translation = "Hallo", sourceLanguage = "en") => answerFetch(() => Response.json({ translation, sourceLanguage }));
    const send = (t: Tester, content: string, more: object = {}) => t.requestLater("POST", MESSAGES, { content, nonce: "77", ...more });

    test("shows the translation below someone's message", async () => {
        const calls = google("One\n\n```Two```", "de");
        const t = start(translate, { receivedOutput: "ar" }, message({ content: "Eins" }));
        assert.match(await ask(t, ".translate"), /below the message/);
        assert.deepEqual(t.dispatched.map(({ d }) => d), [message({ content: "Eins\n-# One\n-# Two\n-# Translated from German to Arabic by Google Translate" })]);
        const { searchParams, host } = new URL(calls[0].url);
        assert.deepEqual([host, searchParams.get("query.text"), searchParams.get("query.sourceLanguage"), searchParams.get("query.targetLanguage")], ["translate-pa.googleapis.com", "Eins", "auto", "ar"]);
    });

    test("tells the user privately about their own message, and reads forwarded ones", async () => {
        google();
        const t = start(translate, {}, mine());
        assert.match(await ask(t, ".translate"), /^Hallo\n-# Translated from English/);
        assert.deepEqual(t.dispatched, []);
        t.answers[LOAD] = [forwarded({ content: "inner" })];
        await ask(t, ".translate");
        assert.equal(t.dispatched.length, 1);
        t.answers[LOAD] = [message({ content: "" })];
        assert.match(await ask(t, ".translate"), /no text/);
        assert.match(await ask(t, ".translate", { replyTo: undefined }), /Reply to a message/);
    });

    test("asking how it is used sends nothing", async () => {
        const calls = google(), t = start(translate);
        assert.match((await send(t, ".translate --help") as any).outcome.body.content, /Reply to a message/);
        assert.equal(calls.length, 0);
    });

    test("sends the translation of a text, and of every one when asked to", async () => {
        const calls = google();
        const t = start(translate, { sentOutput: "de" });
        assert.deepEqual((await send(t, ".translate hello there", { flags: 4 })).body, { content: "Hallo", nonce: "77", flags: 4 });
        assert.equal((await send(t, "hello")).outcome, "pass");
        assert.equal(calls.length, 1);
        t.set("autoTranslate", true);
        assert.equal((await send(t, "hello")).body.content, "Hallo");
        assert.equal((await send(t, "")).outcome, "pass");
        assert.equal(calls.length, 2);
    });

    test("sends nothing when it fails or takes too long, and gives the text back", async () => {
        const t = start(translate, { autoTranslate: true }), long = "x".repeat(1999);
        for (const answer of [() => new Response("", { status: 400 }), () => { throw new Error("offline"); }, () => Response.json({ translation: "" })]) {
            answerFetch(answer);
            const { outcome } = await send(t, "secret") as any;
            assert.match(outcome.body.content, /was not sent:\nsecret$/);
        }
        const { outcome } = await send(t, long) as any;
        assert.equal([outcome.body.content, ...t.dispatched.map(({ d }) => d.content)].join("").match(/x/g)!.length, 1999);
        assert.ok(t.dispatched.every(({ d }) => !("nonce" in d) && d.flags === 64));

        mock.method(globalThis, "fetch", () => new Promise(() => { }));
        const slow = send(t, "secret") as Promise<any>;
        await t.pass(8000);
        assert.match((await slow).outcome.body.content, /took too long\. Your message was not sent/);
        assert.ok(!t.logs.some(line => line.includes("secret")));
    });

    test("asks DeepL and Kagi in their own way", async () => {
        const deepl = answerFetch(() => Response.json({ translations: [{ detected_source_language: "AR", text: "Hi" }] }));
        const t = start(translate, { service: "deepl", deeplApiKey: "key", sentInput: "zh-CN" });
        assert.equal((await send(t, ".translate x")).body.content, "Hi");
        assert.deepEqual([deepl[0].url, deepl[0].options.headers.Authorization, JSON.parse(deepl[0].options.body)], ["https://api-free.deepl.com/v2/translate", "DeepL-Auth-Key key", { text: ["x"], target_lang: "en-us", source_lang: "zh" }]);
        t.set("service", "deepl-pro");
        await send(t, ".translate x");
        assert.equal(deepl[1].url, "https://api.deepl.com/v2/translate");

        const kagi = answerFetch(() => Response.json({ translation: "Hi", detected_language: { label: "Arabic" } }));
        t.set("service", "kagi");
        assert.match((await send(t, ".translate x") as any).outcome.body.content, /Kagi session token/);
        t.set("kagiSession", "session");
        assert.equal((await send(t, ".translate x")).body.content, "Hi");
        assert.deepEqual([kagi.length, kagi[0].options.headers.Cookie], [1, "kagi_session=session"]);
    });

    test("never gives the text to another service than the chosen one", async () => {
        const calls = answerFetch(() => new Response("", { status: 456 }));
        const t = start(translate, { service: "deepl" });
        assert.match((await send(t, ".translate x") as any).outcome.body.content, /Add your DeepL API key/);
        assert.equal(calls.length, 0);
        t.set("deeplApiKey", "key");
        assert.match((await send(t, ".translate x") as any).outcome.body.content, /quota/);
        assert.deepEqual(calls.map(({ url }) => new URL(url).host), ["api-free.deepl.com"]);
    });
});

describe("UnsuppressEmbeds", () => {
    test("changes only the flags, in both directions", async () => {
        for (const [flags, embeds, sent, answer] of [[4 | 1 << 12, [], 1 << 12, /sees its embeds again/], [0, [{}], 4, /gone for everybody/]] as const) {
            const t = start(unsuppressEmbeds, {}, message({ flags, embeds }));
            t.answers[`PATCH ${MESSAGES}/${MESSAGE}`] = {};
            assert.match(await ask(t, ".embeds"), answer);
            assert.deepEqual(t.calls.at(-1), { call: `PATCH ${MESSAGES}/${MESSAGE}`, body: { flags: sent } });
        }
    });

    test("says when it has none or Discord refuses", async () => {
        const t = start(unsuppressEmbeds, {}, message());
        assert.match(await ask(t, ".embeds"), /no embeds/);
        assert.equal(t.calls.length, 1);
        t.answers[LOAD] = [message({ flags: 4 })];
        t.answers[`PATCH ${MESSAGES}/${MESSAGE}`] = 403;
        assert.match(await ask(t, ".embeds"), /refused/);
    });
});

describe("ValidReply", () => {
    const reply = (n: number, original = MESSAGE, more: object = {}) => message({ id: id(100 + n), type: 19, content: `reply ${n}`, message_reference: { channel_id: CHANNEL, message_id: original }, ...more });
    const list = (t: Tester, messages: object[]) => (t.response("GET", MESSAGES, messages).body as any[]).map(({ referenced_message }) => referenced_message);

    test("takes the original from the same list, without asking Discord", async () => {
        const t = start(validReply);
        assert.equal(list(t, [reply(1), message({ referenced_message: message() })])[0].content, "hello");
        t.dispatch("MESSAGE_UPDATE", message({ content: "edited" }));
        assert.equal(list(t, [reply(2)])[0].content, "edited");
        t.dispatch("MESSAGE_DELETE", { id: MESSAGE, channel_id: CHANNEL });
        assert.equal(list(t, [reply(3)])[0], null);
        await t.pass();
        assert.deepEqual([t.calls, t.dispatched], [[], []]);
    });

    test("loads it once, and shows whether it is gone", async () => {
        const gone = idAt(NOW - DAY), t = start(validReply, {}, message({ referenced_message: message() }));
        t.answers[`GET ${MESSAGES}?limit=1&around=${gone}`] = [message()];
        assert.deepEqual(list(t, [reply(1), reply(2), reply(3, gone)]), [undefined, undefined, undefined]);
        await t.pass();
        assert.equal(t.calls.length, 2);
        assert.deepEqual(t.dispatched.map(({ t: name, d }) => [name, d.id, d.referenced_message?.content]), [["MESSAGE_UPDATE", id(101), "hello"], ["MESSAGE_UPDATE", id(102), "hello"], ["MESSAGE_UPDATE", id(103), undefined]]);
        assert.equal(t.dispatched[2].d.referenced_message, null);
        assert.ok(!("referenced_message" in t.dispatched[0].d.referenced_message));
    });

    test("uses numbers where the connection does", () => {
        const t = start(validReply);
        list(t, [message()]);
        const { d } = t.dispatch("MESSAGE_CREATE", reply(1, BigInt(MESSAGE) as any, { id: BigInt(id(101)), channel_id: BigInt(CHANNEL), message_reference: { channel_id: BigInt(CHANNEL), message_id: BigInt(MESSAGE) } }));
        assert.deepEqual([d.referenced_message.id, d.referenced_message.author.id], [BigInt(MESSAGE), BigInt(ANN)]);
    });

    test("leaves deleted originals, forwards and closed channels, and asks only a few times", async () => {
        const t = start(validReply);
        t.dispatch("MESSAGE_CREATE", reply(1));
        list(t, [reply(2, MESSAGE, { referenced_message: null }), reply(3, MESSAGE, { type: 0 })]);
        await t.pass();
        assert.deepEqual(t.calls, []);
        list(t, Array.from({ length: 30 }, (_, i) => reply(10 + i, id(500 + i))));
        await t.pass();
        assert.equal(t.calls.length, 10);
        assert.deepEqual(t.dispatched, []);
    });
});

describe("ValidUser", () => {
    const LOST = id(77), lost = { id: LOST, username: "lost", global_name: "Lost" };
    const mentions = (t: Tester, more: object) => (t.response("GET", MESSAGES, [message(more)]).body as any)[0].mentions;

    test("loads an unknown user once and adds them", async () => {
        const t = start(validUser);
        t.answers[`GET /users/${LOST}`] = lost;
        assert.deepEqual(mentions(t, { content: `hi <@${LOST}>`, embeds: [{ description: `<@!${LOST}>` }] }), []);
        await t.pass();
        assert.deepEqual(t.dispatched.map(({ t: name, d }) => [name, d.mentions]), [["MESSAGE_UPDATE", [lost]]]);
        assert.deepEqual(mentions(t, { content: "", embeds: [{ fields: [{ name: "x", value: `<@${LOST}>` }] }] }), [lost]);
        const { d } = t.dispatch("MESSAGE_CREATE", message({ id: BigInt(MESSAGE), channel_id: BigInt(CHANNEL), author: { id: BigInt(ANN), username: "ann" }, content: `<@${LOST}>` }));
        assert.equal(d.mentions[0].id, BigInt(LOST));
        assert.equal(t.calls.length, 1);
    });

    test("does not ask for people the client knows, for the user, or for code", async () => {
        const t = start(validUser);
        const known = { id: id(78), username: "known" };
        assert.deepEqual(mentions(t, { content: `<@${ME}> <@${BOB}> <@${known.id}> \`<@${LOST}>\` \`\`\`<@${LOST}>\`\`\``, mentions: [known] }), [known]);
        assert.deepEqual(mentions(t, { content: `<@${ME}>`, author: { id: ANN, username: "ann" } }), []);
        t.dispatch("MESSAGE_CREATE", message({ channel_id: OTHER_CHANNEL, content: `<@${LOST}>` }));
        await t.pass();
        assert.deepEqual(t.calls, []);
    });

    test("remembers who does not exist, and asks only a few times", async () => {
        const t = start(validUser);
        mentions(t, { content: `<@${LOST}>` });
        await t.pass();
        mentions(t, { content: `<@${LOST}>` });
        await t.pass();
        assert.equal(t.calls.length, 1);
        t.response("GET", MESSAGES, Array.from({ length: 30 }, (_, i) => message({ id: id(300 + i), content: `<@${id(200 + i)}>` })));
        await t.pass();
        assert.deepEqual([t.calls.length, t.dispatched], [5, []]);
    });
});

describe("ViewRaw", () => {
    test("shows and copies a message, sorted and without private fields", async () => {
        const t = start(viewRaw, {}, mine({ content: "```js\n1```", author: { username: "me", id: ME, email: "me@example.com", phone: "+1" } }));
        const answer = await ask(t, ".raw");
        const data = JSON.parse(copied[0]);
        assert.deepEqual([data.author, Object.keys(data)], [{ id: ME, username: "me" }, Object.keys(data).toSorted((a, b) => a.localeCompare(b))]);
        assert.match(answer, /^Message data, copied to your clipboard:\n```json\n\{/);
        assert.equal(answer.match(/```/g).length, 2);

        t.set("stripSensitiveData", false);
        t.set("sortKeys", false);
        await ask(t, ".raw");
        assert.deepEqual([JSON.parse(copied[1]).author.email, Object.keys(JSON.parse(copied[1]))[0]], ["me@example.com", "id"]);
        assert.ok(!t.logs.length);
    });

    test("gives the text, the channel and the server", async () => {
        const t = start(viewRaw, {}, forwarded({ content: "**inner**" }));
        assert.match(await ask(t, ".raw text"), /^Text, .*\n```\n\*\*inner\*\*\n```$/s);
        assert.equal(copied[0], "**inner**");
        t.answers[`GET /channels/${CHANNEL}`] = { id: CHANNEL, name: "general" };
        t.answers[`GET /guilds/${GUILD}`] = { id: GUILD, emojis: Array.from({ length: 200 }, (_, i) => i) };
        assert.match(await ask(t, ".raw channel", { replyTo: undefined }), /"name": "general"/);
        const server = await ask(t, ".raw server", { replyTo: undefined });
        assert.match(server, /only the beginning/);
        assert.ok(server.length <= 2000 && JSON.parse(copied[2]).emojis.length === 200);
        assert.match((await t.command(".raw server", { channel: DM }))!.content, /not a server/);
    });

    test("explains itself", async () => {
        const t = start(viewRaw, {}, message({ content: "" }));
        for (const text of [".raw", ".raw text", ".raw nonsense"]) assert.match(await ask(t, text, { replyTo: undefined }), /`\.raw \[text \| channel \| server\]`/);
        assert.match(await ask(t, ".raw text"), /no text/);
        assert.deepEqual(copied, []);
    });
});

describe("WhoReacted", () => {
    const REACTIONS = `GET ${MESSAGES}/${MESSAGE}/reactions`;
    const user = (n: number) => ({ id: id(n), username: `user ${n}` });
    const reaction = (name: string, count: number, more: object = {}) => ({ emoji: { id: null, name }, count, count_details: { normal: count, burst: 0 }, ...more });
    /** Lets the pauses pass until the command answers. */
    async function list(t: Tester) {
        const answer = t.command(".whoreacted", { channel: CHANNEL, replyTo: MESSAGE });
        for (let i = 0; i < 12; i++) await t.pass(250);
        return (await answer)!;
    }

    test("lists who reacted, one emoji after another", async () => {
        const t = start(whoReacted, {}, message({ reactions: [reaction("👍", 3), reaction("cat", 2, { emoji: { id: "40", name: "cat", animated: true }, count_details: { normal: 1, burst: 1 } }), reaction("🎉", 1)] }));
        t.answers[`${REACTIONS}/%F0%9F%91%8D?limit=100&type=0`] = [user(1), user(2)];
        t.answers[`${REACTIONS}/cat%3A40?limit=100&type=0`] = [user(1)];
        t.answers[`${REACTIONS}/cat%3A40?limit=100&type=1`] = [user(3)];
        const { embeds: [{ description }], mentions } = await list(t);
        assert.deepEqual(description.split("\n"), [`👍 <@${id(1)}> <@${id(2)}> and 1 more`, `<a:cat:40> <@${id(1)}> <@${id(3)}>`, "Discord refused this: error 404"]);
        assert.deepEqual(mentions, [user(1), user(2), user(3)]);
        assert.equal(t.calls.length, 5);
    });

    test("stops at the first refusal", async () => {
        const t = start(whoReacted, {}, message({ reactions: Array.from({ length: 8 }, (_, i) => reaction(`e${i}`, 1)) }));
        t.answers[`${REACTIONS}/e0?limit=100&type=0`] = [user(1)];
        t.answers[`${REACTIONS}/e1?limit=100&type=0`] = 429;
        assert.match((await list(t)).embeds[0].description, /^e0 <@\d+>\nDiscord asks you to wait/);
        assert.equal(t.calls.length, 3);
    });

    test("keeps to its limits", async () => {
        const t = start(whoReacted, { reactionLimit: 2, reactorLimit: 5 }, message({ reactions: [reaction("👍", 6), reaction("🎉", 5), reaction("❤️", 1)] }));
        t.answers[`${REACTIONS}/%F0%9F%8E%89?limit=100&type=0`] = [1, 2, 3, 4, 5].map(user);
        const { embeds: [{ description }] } = await list(t);
        const [first, second, third] = description.split("\n");
        assert.deepEqual([first, second.split(" ").length, third, t.calls.length], ["👍 6 users", 6, "-# 1 more reactions are not listed.", 2]);
        t.answers[LOAD] = [message()];
        assert.match((await list(t)).content, /Nobody reacted/);
    });
});

test("they work together in the order they are meant for", () => {
    const t = runPlugins([replyTimestamp, hideMedia, imageLink, messageLatency, fixImagesQuality, imageFilename, noMosaic]);
    t.signIn(ME, READY);
    const shown = shows(t, message({ attachments: [image("a.png"), image("b.png")] }));
    assert.equal(shown.content, "hello\n-# `a.png`\n-# `b.png`");
    assert.deepEqual(shown.embeds.map(({ thumbnail }: any) => [thumbnail.proxy_url === thumbnail.url, thumbnail.description]), [[true, "a.png"], [true, "b.png"]]);
});
