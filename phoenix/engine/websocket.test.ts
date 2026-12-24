/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { BINARY, CLOSE, createMessageReader, TEXT, writeFrame } from "./websocket.ts";

const hex = (text: string) => Buffer.from(text.replaceAll(" ", ""), "hex");
const short = ({ opcode, payload }: { opcode: number; payload: Buffer; }) => [opcode, payload.toString()];

test("reads the examples of RFC 6455", () => {
    assert.deepEqual(createMessageReader()(hex("81 05 48656c6c6f")).map(short), [[TEXT, "Hello"]]);
    assert.deepEqual(createMessageReader()(hex("81 85 37fa213d 7f9f4d5158")).map(short), [[TEXT, "Hello"]]);
    assert.deepEqual(createMessageReader()(hex("01 03 48656c 80 02 6c6f")).map(short), [[TEXT, "Hello"]]);
    assert.deepEqual(writeFrame(TEXT, Buffer.from("Hello"), false), hex("81 05 48656c6c6f"));
});

test("reads every size, masked or not, in one piece or byte by byte", () => {
    for (const size of [0, 1, 125, 126, 127, 0xffff, 0x10000, 200_000]) {
        const payload = Buffer.alloc(size, "0123456789abcdef!");
        for (const masked of [false, true]) {
            const frame = writeFrame(BINARY, payload, masked);
            assert.equal(frame.length, size + 2 + (size > 0xffff ? 8 : size > 125 ? 2 : 0) + (masked ? 4 : 0));
            const [whole] = createMessageReader()(frame);
            assert.deepEqual(whole, { opcode: BINARY, extended: false, payload, raw: [frame] });
            if (size > 1000) continue;
            const read = createMessageReader();
            assert.deepEqual([...frame].flatMap(byte => read(Buffer.from([byte]))), [whole]);
        }
    }
});

test("gives control frames between fragments at once", () => {
    const read = createMessageReader();
    const parts = ["02 01 61", "89 01 70", "00 01 62", "8a 00", "80 01 63", "88 02 0fa0"].map(hex);
    const messages = parts.map(part => read(part));
    assert.deepEqual(messages.map(list => list.map(({ opcode }) => opcode)), [[], [9], [], [10], [BINARY], [CLOSE]]);
    assert.deepEqual(messages[4][0].raw, [parts[0], parts[2], parts[4]]);
    assert.equal(messages[4][0].payload.toString(), "abc");
    assert.deepEqual(createMessageReader()(Buffer.concat(parts)), messages.flat());
});

test("tells apart extended messages and refuses broken ones", () => {
    assert.equal(createMessageReader()(hex("c1 00"))[0].extended, true);
    assert.throws(() => createMessageReader()(hex("80 00")));
    assert.throws(() => createMessageReader()(hex("01 00 01 00")));
    assert.throws(() => createMessageReader()(hex("82 7f ffffffffffffffff")));
});

test("a big message in small chunks is not copied again for each", () => {
    const frame = writeFrame(BINARY, Buffer.alloc(32 * 1024 * 1024, 1), false);
    const read = createMessageReader();
    const started = performance.now();
    let found = 0;
    for (let at = 0; at < frame.length; at += 1400) found += read(frame.subarray(at, at + 1400)).length;
    assert.equal(found, 1);
    assert.ok(performance.now() - started < 2000);
});

test("refuses a message that is too big, before it is kept", () => {
    const header = (first: number, size: number) => {
        const data = Buffer.alloc(10);
        data[0] = first;
        data[1] = 127;
        data.writeBigUInt64BE(BigInt(size), 2);
        return data;
    };
    assert.throws(() => createMessageReader()(header(0x82, 2 ** 40)), /too large/);
    // Many fragments count together
    const read = createMessageReader();
    const part = Buffer.alloc(64 * 1024 * 1024);
    assert.throws(() => {
        for (let index = 0; index < 5; index++) read(Buffer.concat([header(index ? 0 : 2, part.length), part]));
    }, /too large/);
});
