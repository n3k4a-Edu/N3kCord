/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { parseCommand, splitText } from "./commands.ts";
import { runPlugin, runPlugins } from "./testing.ts";
import type { Command, CommandMessage, PhoenixPlugin } from "./types.ts";

const plugin = (commands: Command<any>[], parts: Partial<PhoenixPlugin<any>> = {}): PhoenixPlugin<any> => ({ name: "Test", description: "", authors: [], commands, ...parts });
const command = (parts: Partial<Command<any>> = {}): Command<any> => ({ name: "test", description: "Tests it", run: () => "done", ...parts });

test("a command starts with a dot or slash and a name", () => {
    assert.deepEqual(parseCommand("  .Test  one \"two three\" \"\"\n<@1>  "), { name: "test", text: "one \"two three\" \"\"\n<@1>", args: ["one", "two three", "", "<@1>"] });
    assert.deepEqual(parseCommand("/test"), { name: "test", text: "", args: [] });
    for (const text of ["test", "...", ".5", "./test", "/r/test", ". test", ".test,", "hi .test", "", null, 5]) assert.equal(parseCommand(text), null, String(text));
});

test("Discord does not get a command, and the answer is private", async () => {
    let seen!: CommandMessage, words: string[] = [];
    const t = runPlugin(plugin([command({ options: "[text]", run(args, _context, message) { seen = message; words = args; return "done"; } })]));
    const attachments = [{ id: "0", uploaded_filename: "x" }];
    const answer = await t.command(".test a \"b c\"", { channel: "9", replyTo: "8", attachments });
    assert.deepEqual([answer!.content, answer!.channel_id, answer!.nonce, answer!.flags, answer!.author.username], ["done", "9", "77", 64, "N3kCord"]);
    assert.deepEqual([words, seen.text, seen.channelId, seen.replyTo, seen.body.attachments], [["a", "b c"], "a \"b c\"", "9", "8", attachments]);
    assert.equal((await t.command("/test"))!.content, "done");
    assert.equal(seen.replyTo, null);
});

test("other messages, and commands of apps and of plugins that are off, go to Discord", async () => {
    const t = runPlugin(plugin([command()]));
    for (const text of [".other", ".testing", "test", "/other test"]) assert.equal(await t.command(text), null);
    assert.ok(!t.hub.wantsRequest("POST", "/interactions") && !t.hub.wantsRequest("PATCH", "/channels/1/messages/2"));
    t.request("POST", "/interactions", { type: 2, data: { name: "test" }, content: "/test" });
    t.set("enabled", false);
    assert.ok(!t.hub.wantsRequest("POST", "/channels/1/messages"));
    assert.equal(await t.command(".test"), null);
});

test("help, unknown text and a missing reply are answered in one place", async () => {
    let runs = 0;
    const run = () => { runs++; return "done"; };
    const t = runPlugin(plugin([command({ run }), command({ name: "more", options: "<@user>", needsReply: true, run: () => false })]));
    assert.match((await t.command(".test please"))!.content, /does not take anything.+\n`\.test`\nTests it/);
    assert.equal((await t.command(".test --help"))!.content, "`.test`\nTests it");
    assert.equal(runs, 0);
    const usage = "Reply to a message with `.more <@user>`\nTests it";
    for (const answer of [await t.command(".more"), await t.command(".more x", { replyTo: "8" })]) assert.equal(answer!.content, usage);
});

test("commands run before other plugins see the text, and the first plugin that has one answers", async () => {
    const shout: PhoenixPlugin<any> = { ...plugin([]), name: "Shout", requests: /messages$/, onRequest: ({ body }) => { body.content = body.content.toUpperCase(); } };
    const t = runPlugins([shout, plugin([command({ run: () => "one" })]), { ...plugin([command({ run: () => "two" })]), name: "Other" }]);
    assert.equal((await t.command(".test"))!.content, "one");
    t.set("enabled", false, "Test");
    assert.equal((await t.command(".test"))!.content, "two");
    assert.equal(t.request("POST", "/channels/1/messages", { content: "hi" }).body.content, "HI");
});

test("an answer can have embeds and any field of a message, and stays private", async () => {
    const t = runPlugin(plugin([command({ run: async () => ({ embeds: [{ title: "x" }], author: { id: "7" }, flags: 1 << 12 }) })]));
    const { embeds, author, flags, content } = (await t.command(".test"))!;
    assert.deepEqual([embeds, author, flags, content], [[{ title: "x" }], { id: "7" }, 1 << 12 | 64, ""]);
});

test("a slow command says so, and its answer takes that message's place", async () => {
    const hold = Promise.withResolvers<string>();
    const t = runPlugin(plugin([command({ run: () => hold.promise })], { needsCache: true }));
    t.signIn("1", { guilds: [{ id: "3", channels: [{ id: "5" }] }] });
    const running = t.command(".test");
    await t.pass(5000);
    const placeholder = (await running)!;
    assert.match(placeholder.content, /still working/);
    hold.resolve("late");
    await t.pass();
    assert.deepEqual(t.dispatched.map(({ t, d }) => [t, d.id, d.content, d.guild_id]), [["MESSAGE_UPDATE", placeholder.id, "late", "3"]]);
});

test("Discord does not get a command of a plugin that was stopped after errors", async () => {
    const t = runPlugin(plugin([command()], { responses: /x$/, onResponse() { throw new Error("x"); } }));
    for (let i = 0; i < 3; i++) assert.throws(() => t.response("GET", "/x", {}));
    t.logs.length = 0;
    assert.match((await t.command(".test me"))!.content, /`\.test` was not run, as Test was stopped after errors/);
    assert.equal(await t.command(".other"), null);
    t.set("enabled", false);
    assert.equal(await t.command(".test"), null);
    t.set("enabled", true);
    assert.equal((await t.command(".test"))!.content, "done");
});

test("an answer that is ready while the client reconnects comes afterwards", async () => {
    const hold = Promise.withResolvers<string>();
    const t = runPlugin(plugin([command({ run: () => hold.promise })]));
    t.signIn("1");
    const running = t.command(".test");
    await t.pass(5000);
    await running;
    t.close();
    hold.resolve("late");
    await t.pass();
    const next = t.connect();
    next.send(6, { session_id: "session of 1" });
    assert.deepEqual([t.dispatched, next.dispatched], [[], []]);
    next.dispatch("RESUMED", {});
    assert.deepEqual(next.dispatched.map(({ t, d }) => [t, d.content]), [["MESSAGE_UPDATE", "late"]]);
});

test("a command that fails is answered and does not stop the plugin", async () => {
    for (const run of [() => { throw new Error("secret"); }, async () => { throw new Error("secret"); }]) {
        const t = runPlugin(plugin([command({ run })]));
        for (let i = 0; i < 4; i++) {
            const { outcome }: any = await t.hub.request({ method: "POST", route: "/channels/1/messages", query: new URLSearchParams(), body: { content: ".test" } }, async () => ({ status: 200, body: null }));
            assert.match(outcome?.body.content ?? "`.test` did not work", /did not work/);
        }
        assert.equal(t.logs.filter(line => /^Test failed: Error at /.test(line)).length, 4);
        assert.ok(!t.logs.join().includes("secret"));
    }
});

test("a long answer comes in parts that are complete messages", async () => {
    const lines = Array.from({ length: 300 }, (_, i) => `line ${i}`);
    const text = `Start\n\`\`\`js\n${lines.join("\n")}\n\`\`\`\nend`;
    const parts = splitText(text);
    assert.ok(parts.length > 1 && parts.every(part => part.length <= 2000 && part.match(/```/g)!.length === 2));
    assert.deepEqual(parts.join("\n").split("\n").filter(line => /^line/.test(line)), lines);
    assert.deepEqual(splitText("x".repeat(5000)).join(""), "x".repeat(5000));

    const t = runPlugin(plugin([command({ run: () => ({ content: text, embeds: [{}] }) })]));
    t.signIn("1");
    const first = (await t.command(".test"))!;
    const all = [first, ...t.dispatched.map(({ d }) => d)];
    assert.deepEqual(all.map(({ content }) => content), parts);
    assert.deepEqual(all.map(({ embeds }) => embeds.length), parts.map((_, i) => i === parts.length - 1 ? 1 : 0));
    assert.ok(all.every(({ id }, i) => !i || BigInt(id) > BigInt(all[i - 1].id)));
});

test("plugins can store things, draw, and know the others", async () => {
    const box = plugin([command({
        options: "[plugin]",
        run([name], { engine, overlay, store }) {
            if (name) return String(engine.setEnabled(name, !engine.plugins().find(plugin => plugin.name === name)?.enabled));
            store.set("runs", (store.get("runs") ?? 0) + 1);
            overlay.show({ id: "a", place: "top", text: "hi" });
            overlay.show({ id: "b", place: "mouse", animate: "oneko" });
            overlay.hide("b");
            return engine.plugins().map(({ name, running, commands }) => `${name} ${running} ${commands.map(({ name }) => name)}`).join();
        }
    })], { name: "VencordToolbox" });
    const t = runPlugins([box, plugin([command({ name: "other", options: "[plugin]", run: ([name], { engine }) => String(engine.setEnabled(name, false)) })])]);
    assert.equal((await t.command(".test"))!.content, "VencordToolbox true test,Test true other");
    assert.deepEqual([t.saved, t.overlay], [{ VencordToolbox: { runs: 1 } }, { "VencordToolbox/a": { id: "a", place: "top", text: "hi" } }]);
    assert.equal((await t.command(".other VencordToolbox"))!.content, "false", "only one plugin may do it");
    assert.equal((await t.command(".test Unknown"))!.content, "false");
    assert.equal((await t.command(".test Test"))!.content, "true");
    assert.equal(await t.command(".other x"), null);
    t.set("enabled", false);
    assert.deepEqual(t.overlay, {});
});
