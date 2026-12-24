/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { deflateSync } from "node:zlib";

import { copyTerm, decodeEtf, encodeEtf } from "./etf.ts";

// Terms are written by hand from the description of the format, so that the codec is not only compared with itself.
const u32 = (value: number) => Buffer.from([value >>> 24, value >>> 16, value >>> 8, value]);
const document = (...parts: Buffer[]) => Buffer.concat([Buffer.from([131]), ...parts]);
const atom = (name: string) => Buffer.concat([Buffer.from([119, name.length]), Buffer.from(name)]);
const oldAtom = (name: string) => Buffer.concat([Buffer.from([100, 0, name.length]), Buffer.from(name)]);
const binary = (content: string | Buffer) => Buffer.concat([Buffer.from([109]), u32(Buffer.from(content as string).length), Buffer.from(content as string)]);
const byte = (value: number) => Buffer.from([97, value]);
const list = (...items: Buffer[]) => Buffer.concat([Buffer.from([108]), u32(items.length), ...items, Buffer.from([106])]);
const map = (...entries: [Buffer, Buffer][]) => Buffer.concat([Buffer.from([116]), u32(entries.length), ...entries.flat()]);
const hex = (text: string) => Buffer.from(text.replaceAll(" ", ""), "hex");

test("reads and writes every kind of term Discord uses", () => {
    const terms: [string, Buffer, unknown][] = [
        ["true", atom("true"), true],
        ["false", atom("false"), false],
        ["nil", atom("nil"), null],
        ["zero", byte(0), 0],
        ["byte", byte(255), 255],
        ["integer", hex("62 00000100"), 256],
        ["negative", hex("62 ffffffff"), -1],
        ["smallest 32 bit integer", hex("62 80000000"), -(2 ** 31)],
        ["integer over 32 bits", hex("6e 04 00 00000080"), 2 ** 31],
        ["negative over 32 bits", hex("6e 04 01 01000080"), -(2 ** 31) - 1],
        ["largest safe integer", hex("6e 07 00 ffffffffffff1f"), Number.MAX_SAFE_INTEGER],
        ["2^53", hex("6e 07 00 00000000000020"), 2n ** 53n],
        ["snowflake", hex("6e 08 00 0100000000000080"), 2n ** 63n + 1n],
        ["negative snowflake", hex("6e 08 01 0100000000000080"), -(2n ** 63n) - 1n],
        ["96 bit integer", hex("6e 0c 00 000000000000000000000001"), 2n ** 88n],
        ["float", hex("46 3ff8000000000000"), 1.5],
        ["text", binary("مرحبا 👋"), "مرحبا 👋"],
        ["replacement character", binary("\ufffd"), "\ufffd"],
        ["empty text", binary(""), ""],
        ["not UTF-8", binary(hex("ff00fe80")), hex("ff00fe80")],
        ["empty list", hex("6a"), []],
        ["nested lists", list(list(byte(1)), hex("6a")), [[1], []]],
        ["empty map", map(), {}]
    ];
    for (const [name, term, value] of terms) {
        const data = document(term);
        assert.deepEqual(decodeEtf(data), value, name);
        // Nothing tells which tag atoms had when there are none.
        assert.deepEqual(encodeEtf(value), data, name);
        const inside = document(map([atom("a"), term], [atom("b"), list(term, term)]));
        assert.deepEqual(encodeEtf(decodeEtf(inside)), inside, `${name} in a map`);
    }
});

test("keeps what JavaScript values do not show", () => {
    for (const key of [atom, oldAtom]) {
        const data = document(map(
            [key("d"), map(
                [key("whole"), hex("46 4000000000000000")],
                [key("minus zero"), hex("46 8000000000000000")],
                [key("status"), key("idle")],
                [key("mixed"), list(key("online"), binary("online"), hex("46 3ff0000000000000"), byte(1), key("nil"))],
                [key("tuple"), Buffer.concat([hex("68 02"), key("ok"), byte(5)])],
                [key("counts"), map([binary("41771983423143937"), byte(1)], [binary("name"), byte(2)], [binary("kebab-case"), byte(3)])],
                // Small numbers are first because JavaScript puts them there. The order in a map has no meaning.
                [key("by_id"), map([byte(7), byte(2)], [hex("6e 07 00 0100000000006a"), byte(1)])]
            )],
            [key("op"), byte(0)],
            [key("t"), key("READY")]
        ));
        const value = decodeEtf(data);
        assert.equal(value.d.whole, 2);
        assert.equal(value.d.status, "idle");
        assert.deepEqual(value.d.mixed, ["online", "online", 1, 1, null]);
        assert.deepEqual(value.d.tuple, ["ok", 5]);
        assert.deepEqual(Object.keys(value), ["d", "op", "t"]);
        assert.equal(value.d.by_id["29836347531329537"], 1);
        assert.deepEqual(encodeEtf(value), data);
    }
});

test("a changed value keeps the style of its sender", () => {
    const value = decodeEtf(document(map([oldAtom("d"), map([oldAtom("status"), oldAtom("idle")], [oldAtom("size"), hex("46 4000000000000000")])])));
    value.d.status = "online";
    value.d.size = 3;
    value.d.content = "new";
    value.d.muted = true;
    value.d.missing = undefined;
    value.d["123"] = 1;
    assert.deepEqual(encodeEtf(value), document(map([oldAtom("d"), map(
        [binary("123"), byte(1)],
        [oldAtom("status"), oldAtom("online")],
        [oldAtom("size"), hex("46 4008000000000000")],
        [oldAtom("content"), binary("new")],
        [oldAtom("muted"), oldAtom("true")]
    )])));
});

test("a new value can take the style of an earlier one", () => {
    const earlier = decodeEtf(document(map([oldAtom("op"), byte(0)], [oldAtom("t"), oldAtom("READY")])));
    const frame = { op: 0, t: "MESSAGE_CREATE", d: { id: "1", nonce: null } };
    assert.deepEqual(encodeEtf(frame, earlier), document(map(
        [oldAtom("op"), byte(0)],
        [oldAtom("t"), oldAtom("MESSAGE_CREATE")],
        [oldAtom("d"), map([oldAtom("id"), binary("1")], [oldAtom("nonce"), oldAtom("nil")])]
    )));
    // Discord refuses atom keys from clients.
    assert.deepEqual(encodeEtf({ op: 1, d: null }), document(map([binary("op"), byte(1)], [binary("d"), atom("nil")])));
});

test("leaves out one key without reading it", () => {
    const d = map(
        [atom("a"), list(byte(1), hex("62 00000100"), hex("6e 08 00 0100000000000080"), hex("6f 00000001 00 05"))],
        [atom("b"), Buffer.concat([hex("68 02"), binary("text"), hex("46 3ff8000000000000")])],
        [oldAtom("c"), hex("6b 0003 010203")],
        [atom("d"), Buffer.concat([hex("69 00000001"), map([byte(1), hex("6a")])])]
    );
    const data = document(map([atom("d"), d], [atom("op"), byte(0)], [atom("s"), byte(9)], [atom("t"), atom("READY")]));
    assert.deepEqual(decodeEtf(data, "d"), { op: 0, s: 9, t: "READY" });
    assert.deepEqual(decodeEtf(data).d.c, [1, 2, 3]);
    assert.deepEqual(decodeEtf(document(map([atom("x"), map([atom("d"), byte(1)])])), "d"), { x: { d: 1 } });
});

test("reads compressed terms", () => {
    const term = map([atom("op"), byte(10)]);
    assert.deepEqual(decodeEtf(Buffer.concat([hex("83 50"), u32(term.length), deflateSync(term)])), { op: 10 });
});

test("refuses broken terms instead of guessing", () => {
    const data = document(map([atom("d"), list(binary("text"), hex("6e 08 00 0100000000000080"))], [atom("op"), byte(0)]));
    for (let size = 0; size < data.length; size++) {
        assert.throws(() => decodeEtf(data.subarray(0, size)));
        assert.throws(() => decodeEtf(data.subarray(0, size), "d"));
    }
    for (const broken of [
        document(byte(1), byte(1)),
        document(hex("6c ffffffff")),
        document(hex("6c 00000001 6101 6102")),
        document(hex("67")),
        document(map([atom("__proto__"), map()])),
        document(map([atom("a"), byte(1)], [binary("a"), byte(2)])),
        document(map([list(byte(1)), byte(2)])),
        Buffer.from("{}")
    ]) assert.throws(() => decodeEtf(broken));
    assert.throws(() => encodeEtf({ run() { } }));
});

test("values larger than the first buffer", () => {
    const value = { text: "é".repeat(5000), many: Array.from({ length: 5000 }, (_, index) => ({ id: 2n ** 60n + BigInt(index) })) };
    assert.deepEqual(decodeEtf(encodeEtf(value)), value);
});

test("a copy is written like the original and does not change with it", () => {
    const float = hex("46 3ff0000000000000");
    const data = document(map([atom("op"), byte(3)], [atom("d"), map([byte(7), binary(hex("ff00"))], [binary("a"), list(atom("x"), float)])]));
    const value = decodeEtf(data), copy = copyTerm(value);
    assert.deepEqual(copy, value);
    value.d.a.push(1);
    value.op = 4;
    assert.deepEqual(encodeEtf(copy), data);
});
