/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// The little of Protocol Buffers that the account settings need. Fields that nobody asks for stay exactly as they were.

/** `value` is as it is in the message: digits of a varint, 8 or 4 bytes, or the content of a string or message without its length. */
export interface Field { no: number; type: number; value: Buffer; }

export const VARINT = 0, FIXED64 = 1, BYTES = 2, FIXED32 = 5;

export function varint(value: number | bigint) {
    const bytes: number[] = [];
    let rest = BigInt.asUintN(64, BigInt(value));
    for (; rest > 0x7fn; rest >>= 7n) bytes.push(Number(rest & 0x7fn) | 0x80);
    return Buffer.from([...bytes, Number(rest)]);
}

export function readFields(data: Buffer): Field[] {
    const fields: Field[] = [];
    let at = 0;
    function take(size: number) {
        if (at + size > data.length) throw new Error("Message is cut off");
        at += size;
        return data.subarray(at - size, at);
    }
    function takeVarint() {
        const start = at;
        while (take(1)[0] & 0x80) if (at - start > 9) throw new Error("Number is too long");
        return data.subarray(start, at);
    }
    const toNumber = (digits: Buffer) => digits.reduceRight((sum, byte) => sum * 128 + (byte & 0x7f), 0);
    while (at < data.length) {
        const tag = toNumber(takeVarint()), type = tag % 8;
        let value: Buffer;
        if (type === VARINT) value = takeVarint();
        else if (type === FIXED64) value = take(8);
        else if (type === BYTES) value = take(toNumber(takeVarint()));
        else if (type === FIXED32) value = take(4);
        else throw new Error("Unsupported kind of field");
        fields.push({ no: Math.floor(tag / 8), type, value });
    }
    return fields;
}

export const writeFields = (fields: Field[]) => Buffer.concat(fields.flatMap(({ no, type, value }) =>
    [varint(no * 8 + type), ...type === BYTES ? [varint(value.length)] : [], value]));

/** The value of a field, found by the numbers of the fields it is in. */
export function fieldAt(data: Buffer, ...path: number[]): Buffer | undefined {
    let value: Buffer | undefined = data;
    for (const no of path) value = value && readFields(value).findLast(field => field.no === no)?.value;
    return value;
}

/** A copy of the message with one field set, together with those it is in. Null removes it. */
export function withField(data: Buffer, [no, ...rest]: number[], value: Buffer | null, type = BYTES): Buffer {
    const fields = readFields(data), at = fields.findIndex(field => field.no === no);
    if (rest.length) {
        const inner = withField(fieldAt(data, no) ?? Buffer.alloc(0), rest, value, type);
        return withField(data, [no], inner);
    }
    const others = fields.filter(field => field.no !== no);
    if (value) others.splice(at === -1 ? others.length : at, 0, { no, type, value });
    return writeFields(others);
}
