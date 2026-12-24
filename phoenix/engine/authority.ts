/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { execFileSync, type ExecFileSyncOptionsWithStringEncoding } from "node:child_process";
import { createHash, generateKeyPairSync, type KeyObject, randomBytes, sign, X509Certificate } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { createSecureContext, type SecureContext } from "node:tls";

export interface Authority {
    /** Path of the DER file that Phoenix is told to trust. */
    certificate: string;
    contextFor(host: string): SecureContext;
}

const DAY = 24 * 60 * 60 * 1000;
const DOMAINS = ["discord.com", "discord.gg", "discordapp.com", "discordapp.net", "discord.media"];
// Names the computer, so that a folder copied to another one gets its own keys there
const NAME = `N3kCord ${createHash("sha256").update(hostname()).digest("hex").slice(0, 16)}`;

function der(tag: number, ...parts: Buffer[]) {
    const body = Buffer.concat(parts);
    if (body.length < 0x80) return Buffer.concat([Buffer.from([tag, body.length]), body]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(body.length);
    const digits = length.subarray(length.findIndex(byte => byte !== 0));
    return Buffer.concat([Buffer.from([tag, 0x80 | digits.length]), digits, body]);
}
const sequence = (...parts: Buffer[]) => der(0x30, ...parts);
const oid = (hex: string) => der(0x06, Buffer.from(hex, "hex"));
const octets = (...parts: Buffer[]) => der(0x04, ...parts);
const bits = (unused: number, value: Buffer) => der(0x03, Buffer.from([unused]), value);
const time = (at: number) => der(0x17, Buffer.from(new Date(at).toISOString().replace(/[-:T]/g, "").slice(2, 14) + "Z"));
const TRUE = der(0x01, Buffer.from([0xff]));

const dnsName = (name: string) => der(0x82, Buffer.from(name));
const ECDSA_SHA256 = sequence(oid("2a8648ce3d040302"));
const extension = (id: string, critical: boolean, value: Buffer) => sequence(oid(id), ...critical ? [TRUE] : [], octets(value));
const commonName = (name: string) => sequence(der(0x31, sequence(oid("550403"), der(0x0c, Buffer.from(name)))));

const spki = (key: KeyObject) => key.export({ type: "spki", format: "der" });
const keyId = (key: KeyObject) => createHash("sha256").update(spki(key)).digest().subarray(0, 20);

function certificate(options: { subject: string; publicKey: KeyObject; issuer: string; issuerKeys: { publicKey: KeyObject; privateKey: KeyObject; }; days: number; extensions: Buffer[]; }) {
    const { subject, publicKey, issuer, issuerKeys, days, extensions } = options;
    const serial = randomBytes(16);
    // Positive and without a leading zero byte
    serial[0] = serial[0] & 0x7f | 0x40;
    const content = sequence(
        der(0xa0, der(0x02, Buffer.from([2]))),
        der(0x02, serial),
        ECDSA_SHA256,
        commonName(issuer),
        sequence(time(Date.now() - DAY), time(Date.now() + days * DAY)),
        commonName(subject),
        spki(publicKey),
        der(0xa3, sequence(
            extension("551d0e", false, octets(keyId(publicKey))),
            extension("551d23", false, sequence(der(0x80, keyId(issuerKeys.publicKey)))),
            ...extensions
        ))
    );
    return new X509Certificate(sequence(content, ECDSA_SHA256, bits(0, sign("sha256", content, issuerKeys.privateKey))));
}

/**
 * Makes a new authority and one server certificate for `names`. The authority's own key is thrown away here, so nobody
 * can make another certificate with it later.
 */
export function createChain(names: string[], days = 365) {
    const authorityKeys = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const serverKeys = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const issued = { issuer: NAME, issuerKeys: authorityKeys, days };
    const authority = certificate({
        ...issued,
        subject: NAME,
        publicKey: authorityKeys.publicKey,
        extensions: [
            extension("551d13", true, sequence(TRUE, der(0x02, Buffer.from([0])))),
            // keyCertSign
            extension("551d0f", true, bits(2, Buffer.from([0x04]))),
            extension("551d1e", true, sequence(
                der(0xa0, ...DOMAINS.map(domain => sequence(dnsName(domain)))),
                // A constraint on DNS names says nothing about IP addresses, so all of IPv4 and IPv6 is excluded
                der(0xa1, ...[8, 32].map(size => sequence(der(0x87, Buffer.alloc(size)))))
            ))
        ]
    });
    const server = certificate({
        ...issued,
        subject: `${NAME} server`,
        publicKey: serverKeys.publicKey,
        extensions: [
            extension("551d13", true, sequence()),
            // digitalSignature
            extension("551d0f", true, bits(7, Buffer.from([0x80]))),
            // serverAuth
            extension("551d25", false, sequence(oid("2b06010505070301"))),
            extension("551d11", false, sequence(...names.map(dnsName)))
        ]
    });
    return { authority, server, key: serverKeys.privateKey.export({ type: "pkcs8", format: "pem" }) as string };
}

function writePrivate(path: string, text: string) {
    const draft = `${path}.new`;
    rmSync(draft, { force: true });
    try {
        // Closed to everyone else before the key is in it
        writeFileSync(draft, "", { mode: 0o600, flag: "wx" });
        if (process.platform === "win32") {
            const system = join(process.env.SystemRoot ?? "C:\\Windows", "System32");
            const options: ExecFileSyncOptionsWithStringEncoding = { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "pipe"] };
            const user = execFileSync(join(system, "whoami.exe"), ["/user", "/fo", "csv", "/nh"], options).match(/S-1-[\d-]+/)![0];
            execFileSync(join(system, "icacls.exe"), [draft, "/inheritance:r", "/grant:r", `*${user}:F`], options);
            // An elevated process gives new files rules of their own for SYSTEM and Administrators, which are not inherited
            const others = ["S-1-5-18", "S-1-5-32-544", "S-1-5-32-545", "S-1-5-11", "S-1-1-0"].filter(id => id !== user);
            execFileSync(join(system, "icacls.exe"), [draft, "/remove:g", ...others.map(id => `*${id}`)], options);
        }
        writeFileSync(draft, text);
        renameSync(draft, path);
    } catch (error) {
        rmSync(draft, { force: true });
        throw error;
    }
}

function read(certificatePath: string, identityPath: string) {
    try {
        const authority = new X509Certificate(readFileSync(certificatePath));
        const identity = readFileSync(identityPath, "utf8");
        const server = new X509Certificate(identity.slice(identity.indexOf("-----BEGIN CERTIFICATE-----")));
        const context = createSecureContext({ key: identity, cert: server.toString() + authority.toString() });
        const lasts = [authority, server].every(it => Date.parse(it.validTo) - Date.now() > 30 * DAY);
        return lasts && authority.subject === `CN=${NAME}` && server.verify(authority.publicKey) ? context : null;
    } catch {
        // Missing or damaged files are replaced
        return null;
    }
}

/**
 * The certificates the engine shows to Phoenix. They are made once, kept in `dir` and replaced 30 days before they end.
 * Only the server key is stored, readable by the current user, and it is only good for Discord's own domains.
 */
export function loadAuthority(dir: string): Authority {
    const certificatePath = join(dir, "authority.der");
    const identityPath = join(dir, "identity.pem");
    let context = read(certificatePath, identityPath);
    if (!context) {
        const { authority, server, key } = createChain(DOMAINS.flatMap(domain => [domain, `*.${domain}`]));
        mkdirSync(dir, { recursive: true });
        writePrivate(identityPath, key + server.toString());
        writeFileSync(certificatePath, authority.raw);
        context = createSecureContext({ key, cert: server.toString() + authority.toString() });
    }
    return {
        certificate: certificatePath,
        contextFor(host) {
            // Like the wildcards in the certificate, this allows one label before the domain
            if (!DOMAINS.includes(host) && !DOMAINS.includes(host.slice(host.indexOf(".") + 1))) throw new Error(`No certificate for ${host}`);
            return context;
        }
    };
}
