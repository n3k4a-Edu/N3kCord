/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { isUtf8 } from "node:buffer";
import { inflateSync } from "node:zlib";

import { MAX_MESSAGE } from "./websocket.ts";

type KeyKind = "atom" | "binary" | "integer";

/** The parts of a term that its JavaScript value does not show. Kept beside the value so that plugins see plain objects. */
interface Form {
    /** Tag of the atoms in this document. Only on the outermost value. */
    atomTag?: number;
    /** Whether names of keys are atoms. Only on the outermost value. */
    atomKeys?: boolean;
    /** Keys that `usualKey` gets wrong. */
    keys?: Map<string, KeyKind>;
    values?: Map<string | number, "atom" | "float">;
    tuple?: boolean;
}

const forms = new WeakMap<object, Form>();

const VERSION = 131;
const COMPRESSED = 80;
const SMALL_ATOM_UTF8 = 119;

/** Atoms are names. Ids and other text used as a key are not. */
const usualKey = (key: string, atomKeys = false): KeyKind => atomKeys && /^[a-z_]\w*$/i.test(key) ? "atom" : "binary";

function readBigint(data: Buffer, at: number, size: number, negative: boolean) {
    let value: bigint;
    if (size === 8) {
        value = data.readBigUInt64LE(at);
    } else {
        const digits = Buffer.from(data.subarray(at, at + size)).reverse().toString("hex");
        value = BigInt("0x" + (digits || "0"));
    }
    if (negative) value = -value;
    const number = Number(value);
    return Number.isSafeInteger(number) ? number : value;
}

function unwrap(data: Buffer) {
    if (data[0] !== VERSION) throw new Error("Not an external term");
    if (data[1] !== COMPRESSED) return data.subarray(1);
    return inflateSync(data.subarray(6), { maxOutputLength: Math.min(data.readUInt32BE(2), MAX_MESSAGE) || 1 });
}

/**
 * Reads a term. Maps become objects, lists and tuples arrays, atoms and binaries strings (a Buffer when a binary is not
 * UTF-8), and integers beyond 2^53 bigints. `encodeEtf` gives the same term again, also after the value was changed.
 *
 * @param without A key of the outermost map to leave out without decoding its value
 */
export function decodeEtf(input: Buffer, without?: string): any {
    const data = unwrap(input);
    let at = 0;
    let atomTag: number | undefined;
    let atomKeys: boolean | undefined;
    let lastKind: "atom" | "float" | "integer" | "binary" | undefined;

    function bytes(size: number) {
        if (at + size > data.length) throw new Error("Term is cut off");
        at += size;
        return at - size;
    }
    const u8 = () => data[bytes(1)];
    const u16 = () => data.readUInt16BE(bytes(2));
    const u32 = () => data.readUInt32BE(bytes(4));

    function readAtom(tag: number, size: number) {
        atomTag ??= tag;
        const start = bytes(size);
        const text = data.toString(tag === 100 || tag === 115 ? "latin1" : "utf8", start, at);
        if (text === "true") return true;
        if (text === "false") return false;
        if (text === "nil") return null;
        lastKind = "atom";
        return text;
    }

    function readList(size: number, tuple: boolean) {
        // Every element takes at least one byte, so a wrong size fails before anything is allocated for it.
        if (size > data.length - at) throw new Error("Term is cut off");
        const list: unknown[] = [];
        let values: Form["values"];
        for (let index = 0; index < size; index++) {
            list.push(read());
            if (lastKind === "atom" || lastKind === "float") (values ??= new Map()).set(index, lastKind);
        }
        if (tuple || values) forms.set(list, { tuple, values });
        return list;
    }

    function readMap(size: number, skipped?: string) {
        const map: Record<string, unknown> = {};
        let keys: Form["keys"];
        let values: Form["values"];
        for (let index = 0; index < size; index++) {
            const raw = read();
            const kind = lastKind;
            // true, false and nil are atoms too, but have a value of their own.
            const keyKind = raw === null || typeof raw === "boolean" ? "atom" : kind;
            const key = raw === null ? "nil" : String(raw);
            if (!keyKind || keyKind === "float" || key === "__proto__" || Object.hasOwn(map, key)) throw new Error("Unsupported map key");
            if (keyKind !== "integer") atomKeys ??= keyKind === "atom";
            if (keyKind !== usualKey(key, atomKeys)) (keys ??= new Map()).set(key, keyKind);
            if (key === skipped) {
                skip();
                continue;
            }
            map[key] = read();
            if (lastKind === "atom" || lastKind === "float") (values ??= new Map()).set(key, lastKind);
        }
        if (keys || values) forms.set(map, { keys, values });
        return map;
    }

    function read(skipped?: string): any {
        const tag = u8();
        lastKind = undefined;
        switch (tag) {
            case 97: lastKind = "integer"; return u8();
            case 98: lastKind = "integer"; return data.readInt32BE(bytes(4));
            case 110:
            case 111: {
                const size = tag === 110 ? u8() : u32();
                const negative = u8() === 1;
                const value = readBigint(data, bytes(size), size, negative);
                lastKind = "integer";
                return value;
            }
            case 70:
            case 99: {
                const value = tag === 70 ? data.readDoubleBE(bytes(8)) : parseFloat(data.toString("latin1", bytes(31), at));
                // Other floats cannot be mistaken for an integer.
                if (Number.isInteger(value)) lastKind = "float";
                return value;
            }
            case 100:
            case 118: return readAtom(tag, u16());
            case 115:
            case 119: return readAtom(tag, u8());
            case 109: {
                const size = u32();
                const start = bytes(size);
                const text = data.toString("utf8", start, at);
                if (text.includes("\ufffd") && !isUtf8(data.subarray(start, at))) return Buffer.from(data.subarray(start, at));
                lastKind = "binary";
                return text;
            }
            case 106: return [];
            // Erlang writes lists of small integers as if they were text.
            case 107: {
                const size = u16();
                return [...data.subarray(bytes(size), at)];
            }
            case 108: {
                const list = readList(u32(), false);
                if (u8() !== 106) throw new Error("Unsupported improper list");
                lastKind = undefined;
                return list;
            }
            case 104:
            case 105: {
                const list = readList(tag === 104 ? u8() : u32(), true);
                lastKind = undefined;
                return list;
            }
            case 116: {
                const map = readMap(u32(), skipped);
                lastKind = undefined;
                return map;
            }
            default: throw new Error(`Unsupported term ${tag}`);
        }
    }

    function skip() {
        for (let left = 1; left > 0; left--) {
            const tag = u8();
            switch (tag) {
                case 97: bytes(1); break;
                case 98: bytes(4); break;
                case 70: bytes(8); break;
                case 99: bytes(31); break;
                case 100:
                case 107:
                case 118: bytes(u16()); break;
                case 115:
                case 119: bytes(u8()); break;
                case 109: bytes(u32()); break;
                case 110: bytes(u8() + 1); break;
                case 111: bytes(u32() + 1); break;
                case 106: break;
                case 104: left += u8(); break;
                case 105: left += u32(); break;
                case 108: left += u32() + 1; break;
                case 116: left += 2 * u32(); break;
                default: throw new Error(`Unsupported term ${tag}`);
            }
        }
        lastKind = undefined;
    }

    const value = read(without);
    if (at !== data.length) throw new Error("Data after the term");
    if (value !== null && typeof value === "object") forms.set(value, { ...forms.get(value), atomTag, atomKeys });
    return value;
}

/** Copies a value with everything `encodeEtf` needs to write it like the original. */
export function copyTerm<T>(value: T): T {
    if (value === null || typeof value !== "object" || ArrayBuffer.isView(value)) return value;
    const copy = Array.isArray(value) ? value.map(copyTerm) : Object.fromEntries(Object.entries(value).map(([key, item]) => [key, copyTerm(item)]));
    const form = forms.get(value);
    if (form) forms.set(copy, form);
    return copy as T;
}

/**
 * Ids are bigints on an ETF connection and strings in REST. This converts what has ids from REST for such a connection.
 * Parts without any are returned as they are.
 */
export function withBigintIds(value: any, key = ""): any {
    if (typeof value === "string") return /(?:^|(?<!^custom)_)ids?$|^(?:mention_)?roles$/.test(key) && /^\d{15,20}$/.test(value) ? BigInt(value) : value;
    if (value === null || typeof value !== "object" || ArrayBuffer.isView(value)) return value;
    const entries = Object.entries(value), converted = entries.map(([name, item]) => withBigintIds(item, Array.isArray(value) ? key : name));
    if (entries.every(([, item], i) => item === converted[i])) return value;
    const copy = Array.isArray(value) ? converted : Object.fromEntries(entries.map(([name], i) => [name, converted[i]]));
    const form = forms.get(value);
    if (form) forms.set(copy, form);
    return copy;
}

/** The other way around: a copy in which all ids are strings, whatever the connection uses. */
export function withStringIds(value: any, key = ""): any {
    if (typeof value === "bigint" || typeof value === "number" && /(?:^|_)ids?$|^(?:mention_)?roles$/.test(key)) return String(value);
    if (value === null || typeof value !== "object" || ArrayBuffer.isView(value)) return value;
    if (Array.isArray(value)) return value.map(item => withStringIds(item, key));
    return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, withStringIds(item, name)]));
}

/**
 * Writes a value as a term. What `decodeEtf` returned keeps its atoms, floats, tuples and kinds of keys.
 *
 * @param like An earlier value from the same sender. New values are written the way that sender does it. Without it,
 * strings and keys are binaries, which is what Discord asks clients for.
 */
export function encodeEtf(value: unknown, like?: object): Buffer {
    const own = value !== null && typeof value === "object" ? forms.get(value) : undefined;
    const sample = like && forms.get(like);
    const atomKeys = own?.atomKeys ?? sample?.atomKeys ?? false;
    const atomTag = own?.atomTag ?? sample?.atomTag ?? SMALL_ATOM_UTF8;
    let data = Buffer.allocUnsafe(4096);
    let at = 0;

    function bytes(size: number) {
        if (at + size > data.length) {
            const larger = Buffer.allocUnsafe(Math.max(data.length * 2, at + size));
            data.copy(larger, 0, 0, at);
            data = larger;
        }
        at += size;
        return at - size;
    }
    function u8(byte: number) {
        const start = bytes(1);
        data[start] = byte;
    }
    // The buffer may be replaced by bytes(), so it must run before `data` is read.
    function u32(number: number) {
        const start = bytes(4);
        data.writeUInt32BE(number, start);
    }

    function writeAtom(text: string) {
        const encoding = atomTag === 100 || atomTag === 115 ? "latin1" : "utf8";
        const size = Buffer.byteLength(text, encoding);
        u8(atomTag);
        if (atomTag === 100 || atomTag === 118) {
            const start = bytes(2);
            data.writeUInt16BE(size, start);
        } else {
            if (size > 255) throw new Error("Atom is too long");
            u8(size);
        }
        const start = bytes(size);
        data.write(text, start, encoding);
    }

    function writeBinary(content: string | Uint8Array) {
        const size = typeof content === "string" ? Buffer.byteLength(content) : content.length;
        u8(109);
        u32(size);
        const start = bytes(size);
        if (typeof content === "string") data.write(content, start);
        else data.set(content, start);
    }

    function writeInteger(number: number | bigint) {
        if (number >= 0 && number <= 255) {
            u8(97);
            u8(Number(number));
        } else if (number >= -0x80000000 && number <= 0x7fffffff) {
            u8(98);
            const start = bytes(4);
            data.writeInt32BE(Number(number), start);
        } else {
            const big = BigInt(number);
            let digits = (big < 0n ? -big : big).toString(16);
            if (digits.length % 2) digits = "0" + digits;
            const content = Buffer.from(digits, "hex").reverse();
            if (content.length > 255) throw new Error("Integer is too large");
            u8(110);
            u8(content.length);
            u8(big < 0n ? 1 : 0);
            const start = bytes(content.length);
            data.set(content, start);
        }
    }

    function writeKey(key: string, kind: KeyKind) {
        if (kind === "atom") writeAtom(key);
        else if (kind === "integer") writeInteger(BigInt(key));
        else writeBinary(key);
    }

    function write(item: unknown, kind?: "atom" | "float") {
        if (item === null || item === undefined) return writeAtom("nil");
        switch (typeof item) {
            case "boolean": return writeAtom(String(item));
            case "string": return kind === "atom" ? writeAtom(item) : writeBinary(item);
            case "bigint": return writeInteger(item);
            case "number": {
                if (!Number.isFinite(item)) return writeAtom("nil");
                if (kind !== "float" && Number.isSafeInteger(item)) return writeInteger(item);
                u8(70);
                const start = bytes(8);
                data.writeDoubleBE(item, start);
                return;
            }
            case "object": break;
            default: throw new Error(`Cannot encode a ${typeof item}`);
        }
        if (item instanceof Uint8Array) return writeBinary(item);

        const form = forms.get(item) ?? (item === value ? sample : undefined);
        if (Array.isArray(item)) {
            if (form?.tuple) {
                if (item.length < 256) {
                    u8(104);
                    u8(item.length);
                } else {
                    u8(105);
                    u32(item.length);
                }
            } else {
                if (!item.length) return u8(106);
                u8(108);
                u32(item.length);
            }
            for (let index = 0; index < item.length; index++) write(item[index], form?.values?.get(index));
            if (!form?.tuple) u8(106);
            return;
        }
        const entries = Object.entries(item).filter(entry => entry[1] !== undefined);
        u8(116);
        u32(entries.length);
        for (const [key, content] of entries) {
            writeKey(key, form?.keys?.get(key) ?? usualKey(key, atomKeys));
            write(content, form?.values?.get(key));
        }
    }

    u8(VERSION);
    write(value);
    return data.subarray(0, at);
}
