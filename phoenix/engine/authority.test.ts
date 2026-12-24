/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { X509Certificate } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { after, mock, test } from "node:test";
import tls from "node:tls";

import { createChain, loadAuthority } from "./authority.ts";

const root = mkdtempSync(join(tmpdir(), "n3kcord-authority-"));
after(() => rmSync(root, { recursive: true, force: true }));
const folder = (name: string) => join(root, name);
const DAY = 24 * 60 * 60 * 1000;

/** Connects Node's own TLS client to a server with this context. */
async function handshake(secureContext: tls.SecureContext, ca: X509Certificate, servername: string) {
    const server = tls.createServer({ SNICallback: (_name, done) => done(null, secureContext) }, socket => socket.on("error", () => { }).end());
    server.on("tlsClientError", () => { });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const socket = tls.connect({ host: "127.0.0.1", port: (server.address() as AddressInfo).port, servername, ca: ca.toString() });
    try {
        await once(socket, "secureConnect");
        return socket.getPeerCertificate(true);
    } finally {
        socket.destroy();
        server.close();
    }
}

const openssl = (() => {
    const names = ["openssl", "C:/Program Files/Git/usr/bin/openssl.exe", "C:/Program Files/Git/mingw64/bin/openssl.exe"];
    return names.find(name => spawnSync(name, ["version"]).status === 0);
})();

function opensslVerify(chain: ReturnType<typeof createChain>, name: string, ...options: string[]) {
    writeFileSync(join(root, "ca.pem"), chain.authority.toString());
    writeFileSync(join(root, "server.pem"), chain.server.toString());
    const result = spawnSync(openssl!, ["verify", "-x509_strict", "-purpose", "sslserver", ...options, "-CAfile", join(root, "ca.pem"), "-verify_hostname", name, join(root, "server.pem")], { encoding: "utf8" });
    return { ok: result.status === 0, output: result.stdout + result.stderr };
}

test("Node's TLS client accepts Discord hosts and gets the authority in the chain", async () => {
    const authority = loadAuthority(folder("tls"));
    const ca = new X509Certificate(readFileSync(authority.certificate));
    for (const host of ["discord.com", "canary.discord.com", "gateway-us-east1-b.discord.gg", "cdn.discordapp.com", "media.discordapp.net", "a.discord.media"]) {
        const peer = await handshake(authority.contextFor(host), ca, host);
        assert.deepEqual(peer.issuerCertificate.raw, ca.raw, host);
    }
});

test("there is no certificate for other hosts", async () => {
    const authority = loadAuthority(folder("tls"));
    for (const host of ["example.com", "discord.com.example.com", "notdiscord.com", "com", "", "a.b.discord.com"]) {
        assert.throws(() => authority.contextFor(host), /No certificate/, host);
    }
    const ca = new X509Certificate(readFileSync(authority.certificate));
    await assert.rejects(handshake(authority.contextFor("discord.com"), ca, "example.com"), { code: "ERR_TLS_CERT_ALTNAME_INVALID" });
});

test("a certificate outside the name constraints is refused", async () => {
    for (const name of ["example.com", "notdiscord.com", "discord.com.example.com"]) {
        const chain = createChain([name]);
        const context = tls.createSecureContext({ key: chain.key, cert: chain.server.toString() + chain.authority.toString() });
        await assert.rejects(handshake(context, chain.authority, name), /permitted subtree violation/, name);
    }
});

test("openssl accepts the chain and refuses names outside the constraints", { skip: !openssl && "openssl is not installed" }, () => {
    const good = opensslVerify(createChain(["discord.com", "*.discord.com"]), "canary.discord.com");
    assert.ok(good.ok, good.output);
    const bad = opensslVerify(createChain(["discord.com", "example.com"]), "example.com");
    assert.ok(!bad.ok);
    assert.match(bad.output, /permitted subtree violation/i);
});

test("openssl reads the constraints as intended", { skip: !openssl && "openssl is not installed" }, () => {
    const { certificate } = loadAuthority(folder("tls"));
    const text = execFileSync(openssl!, ["x509", "-inform", "DER", "-in", certificate, "-noout", "-text"], { encoding: "utf8" });
    assert.match(text, /X509v3 Basic Constraints: critical\s+CA:TRUE, pathlen:0/);
    assert.match(text, /X509v3 Key Usage: critical\s+Certificate Sign\s/);
    const constraints = text.match(/X509v3 Name Constraints: critical\s+Permitted:\s+([\s\S]*?)Excluded:\s+([\s\S]*?)X509v3|X509v3 Name Constraints: critical\s+Permitted:\s+([\s\S]*?)Excluded:\s+([\s\S]*?)Signature Algorithm/)!;
    assert.deepEqual((constraints[1] ?? constraints[3]).match(/DNS:\S+/g), ["DNS:discord.com", "DNS:discord.gg", "DNS:discordapp.com", "DNS:discordapp.net", "DNS:discord.media"]);
    assert.equal((constraints[2] ?? constraints[4]).match(/IP:/g)!.length, 2);
    assert.match(text, /prime256v1/);
});

// Phoenix asks Windows, not OpenSSL. The hook only forgives an unknown root, so nothing else may be wrong. Windows does
// not look at name constraints below an unknown root, so those are only tested with the other two.
test("Windows finds nothing wrong except the unknown root", { skip: process.platform !== "win32" }, () => {
    const chain = createChain(["discord.com", "*.discord.com", "*.discord.gg"]);
    writeFileSync(join(root, "win-ca.der"), chain.authority.raw);
    writeFileSync(join(root, "win-server.der"), chain.server.raw);
    const script = `
        $chain = New-Object Security.Cryptography.X509Certificates.X509Chain
        $chain.ChainPolicy.RevocationMode = 'NoCheck'
        [void]$chain.ChainPolicy.ApplicationPolicy.Add((New-Object Security.Cryptography.Oid '1.3.6.1.5.5.7.3.1'))
        [void]$chain.ChainPolicy.ExtraStore.Add((New-Object Security.Cryptography.X509Certificates.X509Certificate2 "$env:DIR\\win-ca.der"))
        [void]$chain.Build((New-Object Security.Cryptography.X509Certificates.X509Certificate2 "$env:DIR\\win-server.der"))
        "$($chain.ChainElements.Count) $(($chain.ChainStatus | ForEach-Object Status) -join ',')"`;
    const status = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8", env: { ...process.env, DIR: root } });
    assert.equal(status.trim(), "2 UntrustedRoot");
});

test("the files are reused, and replaced 30 days before they end", () => {
    const dir = folder("reuse");
    const first = readFileSync(loadAuthority(dir).certificate);
    assert.deepEqual(readFileSync(loadAuthority(dir).certificate), first);

    const { validTo } = new X509Certificate(first);
    mock.timers.enable({ apis: ["Date"], now: Date.parse(validTo) - 31 * DAY });
    try {
        assert.deepEqual(readFileSync(loadAuthority(dir).certificate), first);
        mock.timers.setTime(Date.parse(validTo) - 29 * DAY);
        assert.notDeepEqual(readFileSync(loadAuthority(dir).certificate), first);
    } finally {
        mock.timers.reset();
    }
});

test("damaged or mixed files are replaced by a working pair", async () => {
    const dir = folder("damaged");
    const other = loadAuthority(folder("other")).certificate;
    const { certificate } = loadAuthority(dir);
    for (const damage of [
        () => writeFileSync(certificate, "nothing"),
        () => writeFileSync(certificate, readFileSync(other)),
        () => writeFileSync(join(dir, "identity.pem"), ""),
        () => rmSync(certificate)
    ]) {
        damage();
        const context = loadAuthority(dir).contextFor("discord.com");
        await handshake(context, new X509Certificate(readFileSync(certificate)), "discord.com");
    }
});

test("every folder has its own keys and the authority's key is never stored", () => {
    const [a, b] = ["one", "two"].map(name => {
        const { certificate } = loadAuthority(folder(name));
        assert.deepEqual(readdirSync(folder(name)).sort(), ["authority.der", "identity.pem"]);
        const pem = readFileSync(join(folder(name), "identity.pem"), "utf8");
        assert.equal(pem.match(/PRIVATE KEY-----/g)!.length, 2);
        assert.ok(!new X509Certificate(readFileSync(certificate)).publicKey.equals(new X509Certificate(pem.slice(pem.indexOf("-----BEGIN CERT"))).publicKey));
        return pem;
    });
    assert.notEqual(a, b);
});

test("only the current user can open the key", { skip: process.platform !== "win32" }, () => {
    loadAuthority(folder("private"));
    const path = join(folder("private"), "identity.pem");
    const lines = execFileSync("C:/Windows/System32/icacls.exe", [path], { encoding: "utf8" }).replace(path, "").trim().split(/\r?\n/);
    const rules = lines.filter(line => /:\(/.test(line));
    assert.equal(rules.length, 1, rules.join("\n"));
    assert.ok(rules[0].toLowerCase().includes(`\\${userInfo().username.toLowerCase()}:(f)`), rules[0]);
});
