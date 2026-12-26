/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// From Vencord Arabic, https://github.com/viciouscal/Vencord at 6ac77e829. Changed by n3k4a-Edu for N3kCord in 2026

import "./styles.css";

import { get, set } from "@api/DataStore";
import { definePluginSettings } from "@api/Settings";
import { Button } from "@components/Button";
import { Heading } from "@components/Heading";
import { Paragraph } from "@components/Paragraph";
import { Logger } from "@utils/Logger";
import definePlugin, { OptionType } from "@utils/types";
import { createRoot, React, showToast, TextInput, useEffect, useMemo, useRef, useState } from "@webpack/common";
import type { Root } from "react-dom/client";

const logger = new Logger("PasscodeLock");
const OVERLAY_ID = "vc-passcode-lock";
const PBKDF2_ITERATIONS = 210_000;

type CodeType = "four" | "six" | "custom";

/** Kept apart from the settings, because those are part of backups and of Vencord's cloud sync. */
interface Secret {
    hash?: string;
    salt?: string;
    iterations?: number;
    locked?: boolean;
    attempts?: number;
    cooldownUntil?: number;
}

const DATASTORE_KEY = "PasscodeLock";
let secret: Secret = {};

const load = async () => secret = await get<Secret>(DATASTORE_KEY) ?? {};

function update(changes: Secret) {
    secret = { ...secret, ...changes };
    return set(DATASTORE_KEY, secret);
}

const settings = definePluginSettings({
    setup: {
        type: OptionType.COMPONENT,
        description: "Set or change the passcode",
        component: PasscodeSettings
    },
    codeType: {
        type: OptionType.SELECT,
        description: "Passcode format",
        options: [
            { label: "4-digit numeric code", value: "four", default: true },
            { label: "6-digit numeric code", value: "six" },
            { label: "Custom numeric code", value: "custom" }
        ],
        onChange: () => {
            void update({ hash: undefined, salt: undefined, iterations: undefined });
            showToast({ text: "Code type changed. Set a new passcode.", variant: "default" });
        }
    },
    autoLock: {
        type: OptionType.SELECT,
        description: "Lock Discord after the window has been unfocused for this long",
        options: [
            { label: "Disabled", value: 0, default: true },
            { label: "1 minute", value: 60_000 },
            { label: "5 minutes", value: 300_000 },
            { label: "15 minutes", value: 900_000 },
            { label: "1 hour", value: 3_600_000 },
            { label: "5 hours", value: 18_000_000 }
        ]
    },
    keybind: {
        type: OptionType.STRING,
        description: "Keyboard shortcut used to lock Discord (example: Ctrl+L)",
        default: "Ctrl+L"
    },
    lockOnStartup: {
        type: OptionType.BOOLEAN,
        description: "Always lock Discord when the plugin starts",
        default: true
    }
});

function bytesToBase64(bytes: Uint8Array): string {
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
    return Uint8Array.from(atob(value), char => char.charCodeAt(0));
}

async function deriveHash(passcode: string, salt: Uint8Array, iterations: number): Promise<string> {
    const saltBuffer = Uint8Array.from(salt).buffer;
    const material = await crypto.subtle.importKey(
        "raw",
        new TextEncoder().encode(passcode),
        "PBKDF2",
        false,
        ["deriveBits"]
    );
    const bits = await crypto.subtle.deriveBits(
        {
            name: "PBKDF2",
            hash: "SHA-256",
            salt: saltBuffer,
            iterations
        },
        material,
        256
    );
    return bytesToBase64(new Uint8Array(bits));
}

async function setPasscode(passcode: string): Promise<void> {
    const salt = crypto.getRandomValues(new Uint8Array(32));
    const hash = await deriveHash(passcode, salt, PBKDF2_ITERATIONS);
    await update({ hash, salt: bytesToBase64(salt), iterations: PBKDF2_ITERATIONS, locked: false, attempts: 0, cooldownUntil: 0 });
}

async function verifyPasscode(passcode: string): Promise<boolean> {
    const { hash, salt, iterations } = secret;
    if (!hash || !salt || !iterations) return false;

    const candidate = await deriveHash(passcode, base64ToBytes(salt), iterations);
    if (candidate.length !== hash.length) return false;

    let mismatch = 0;
    for (let i = 0; i < hash.length; i++) {
        mismatch |= hash.charCodeAt(i) ^ candidate.charCodeAt(i);
    }
    return mismatch === 0;
}

function requiredLength(): number | null {
    const type = settings.store.codeType as CodeType;
    return type === "four" ? 4 : type === "six" ? 6 : null;
}

function validatePasscode(value: string): string | null {
    if (!/^\d+$/.test(value)) return "The passcode must contain only numbers.";
    const length = requiredLength();
    if (length != null && value.length !== length) return `Enter exactly ${length} digits.`;
    if (length == null && (value.length < 4 || value.length > 32)) return "Enter between 4 and 32 digits.";
    return null;
}

function PasscodeSettings() {
    const [first, setFirst] = useState("");
    const [second, setSecond] = useState("");
    const [busy, setBusy] = useState(false);
    const [hasPasscode, setHasPasscode] = useState(Boolean(secret.hash));

    // The settings can be opened while the plugin is off, when nothing is loaded yet
    useEffect(() => { void load().then(({ hash }) => setHasPasscode(Boolean(hash))); }, []);

    const save = async () => {
        const error = validatePasscode(first);
        if (error) return showToast({ text: error, variant: "critical" });
        if (first !== second) return showToast({ text: "The passcodes do not match.", variant: "critical" });

        setBusy(true);
        try {
            await setPasscode(first);
            setHasPasscode(true);
            setFirst("");
            setSecond("");
            showToast({ text: "Passcode saved securely.", variant: "success" });
        } catch (error) {
            logger.error("Failed to save passcode", error);
            showToast({ text: "Could not save the passcode.", variant: "critical" });
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="vc-pcl-settings">
            <Heading tag="h3">{hasPasscode ? "Change passcode" : "Create passcode"}</Heading>
            <Paragraph>
                This prevents casual access to Discord. For real device security, lock your operating-system account.
            </Paragraph>
            <div className="vc-pcl-settings-inputs">
                <TextInput
                    type="password"
                    value={first}
                    placeholder="New numeric passcode"
                    onChange={setFirst}
                    maxLength={32}
                />
                <TextInput
                    type="password"
                    value={second}
                    placeholder="Repeat passcode"
                    onChange={setSecond}
                    maxLength={32}
                    onKeyDown={(event: React.KeyboardEvent) => {
                        if (event.key === "Enter") void save();
                    }}
                />
            </div>
            <div className="vc-pcl-settings-buttons">
                <Button disabled={busy || !first || !second} onClick={() => void save()}>
                    {busy ? "Saving…" : "Save passcode"}
                </Button>
                <Button
                    variant="secondary"
                    disabled={!hasPasscode}
                    onClick={() => lock()}
                >
                    Lock now
                </Button>
            </div>
        </div>
    );
}

interface LockScreenProps {
    onUnlock(): void;
}

function LockScreen({ onUnlock }: LockScreenProps) {
    const maxLength = requiredLength() ?? 32;
    const [code, setCode] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [now, setNow] = useState(Date.now());
    const inputRef = useRef<HTMLInputElement>(null);

    const cooldownUntil = secret.cooldownUntil ?? 0;
    const cooldownSeconds = Math.max(0, Math.ceil((cooldownUntil - now) / 1000));

    useEffect(() => {
        inputRef.current?.focus();
        if (cooldownSeconds <= 0) return;
        const timer = window.setInterval(() => setNow(Date.now()), 250);
        return () => window.clearInterval(timer);
    }, [cooldownSeconds > 0]);

    const submit = async (candidate = code) => {
        if (busy || cooldownUntil > Date.now() || !candidate) return;
        setBusy(true);
        setError("");

        try {
            if (await verifyPasscode(candidate)) {
                void update({ attempts: 0, cooldownUntil: 0 });
                onUnlock();
                return;
            }

            const attempts = (secret.attempts ?? 0) + 1;
            setCode("");
            if (attempts >= 3) {
                const delay = Math.min(30_000, 5_000 * (attempts - 2));
                void update({ attempts, cooldownUntil: Date.now() + delay });
                setNow(Date.now());
                setError("Too many attempts.");
            } else {
                void update({ attempts });
                setError("Incorrect passcode.");
            }
        } catch (verificationError) {
            logger.error("Passcode verification failed", verificationError);
            setError("Could not verify the passcode.");
        } finally {
            setBusy(false);
            inputRef.current?.focus();
        }
    };

    const append = (digit: string) => {
        if (busy || cooldownSeconds > 0 || code.length >= maxLength) return;
        const next = code + digit;
        setCode(next);
        const length = requiredLength();
        if (length != null && next.length === length) void submit(next);
    };

    const dots = useMemo(
        () => Array.from({ length: Math.min(code.length, 32) }, (_, index) => <span key={index} />),
        [code.length]
    );

    return (
        <div
            className="vc-pcl-screen"
            role="dialog"
            aria-modal="true"
            aria-label="Discord is locked"
            // The hidden input reads the keys, so a click must not take the focus from it
            onMouseDown={event => event.preventDefault()}
        >
            <div className="vc-pcl-card">
                <svg className="vc-pcl-icon" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M18 10h-1V7a5 5 0 0 0-10 0v3H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2ZM9 7a3 3 0 0 1 6 0v3H9V7Zm4 10.73V19h-2v-1.27a2 2 0 1 1 2 0Z" />
                </svg>
                <h1>Discord is locked</h1>
                <p>Enter your passcode to continue</p>

                <input
                    ref={inputRef}
                    className="vc-pcl-hidden-input"
                    type="password"
                    inputMode="numeric"
                    autoComplete="off"
                    value={code}
                    maxLength={maxLength}
                    aria-label="Passcode"
                    onChange={event => {
                        const next = event.currentTarget.value.replace(/\D/g, "").slice(0, maxLength);
                        setCode(next);
                        const length = requiredLength();
                        if (length != null && next.length === length) void submit(next);
                    }}
                    onKeyDown={event => {
                        if (event.key === "Enter") void submit();
                        if (event.key === "Escape") event.preventDefault();
                    }}
                />

                <div className="vc-pcl-dots" aria-hidden="true">{dots}</div>
                <div className="vc-pcl-status" aria-live="polite">
                    {cooldownSeconds > 0 ? `Try again in ${cooldownSeconds}s` : error}
                </div>

                <div className="vc-pcl-keypad">
                    {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map(digit => (
                        <button key={digit} type="button" onClick={() => append(digit)}>{digit}</button>
                    ))}
                    <button type="button" aria-label="Clear" onClick={() => setCode("")}>C</button>
                    <button type="button" onClick={() => append("0")}>0</button>
                    <button type="button" aria-label="Delete digit" onClick={() => setCode(value => value.slice(0, -1))}>⌫</button>
                </div>

                {requiredLength() == null && (
                    <Button className="vc-pcl-unlock" disabled={busy || !code || cooldownSeconds > 0} onClick={() => void submit()}>
                        Unlock
                    </Button>
                )}
            </div>
        </div>
    );
}

let overlayRoot: Root | null = null;
let overlayElement: HTMLDivElement | null = null;
let autoLockTimer: number | undefined;
let blurredAt = 0;
let isOn = false;

function blockUnderlyingInput(event: Event): void {
    if (!overlayElement) return;
    // Shortcuts of Discord and Vencord must not work from the lock screen either
    const isShortcut = event instanceof KeyboardEvent && (event.ctrlKey || event.altKey || event.metaKey);
    if (!isShortcut && overlayElement.contains(event.target as Node)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
}

function addInputGuards(): void {
    window.addEventListener("keydown", blockUnderlyingInput, true);
    window.addEventListener("keyup", blockUnderlyingInput, true);
    window.addEventListener("pointerdown", blockUnderlyingInput, true);
    window.addEventListener("contextmenu", blockUnderlyingInput, true);
    window.addEventListener("wheel", blockUnderlyingInput, { capture: true, passive: false });
}

function removeInputGuards(): void {
    window.removeEventListener("keydown", blockUnderlyingInput, true);
    window.removeEventListener("keyup", blockUnderlyingInput, true);
    window.removeEventListener("pointerdown", blockUnderlyingInput, true);
    window.removeEventListener("contextmenu", blockUnderlyingInput, true);
    window.removeEventListener("wheel", blockUnderlyingInput, true);
}

function unlock(): void {
    removeInputGuards();
    overlayRoot?.unmount();
    overlayElement?.remove();
    overlayRoot = null;
    overlayElement = null;
}

function lock(): void {
    if (overlayElement) return;
    if (!secret.hash) {
        showToast({ text: "Set a passcode in PasscodeLock settings first.", variant: "critical" });
        return;
    }

    void update({ locked: true });
    overlayElement = document.createElement("div");
    overlayElement.id = OVERLAY_ID;
    document.body.appendChild(overlayElement);
    overlayRoot = createRoot(overlayElement);
    overlayRoot.render(<LockScreen onUnlock={() => { unlock(); void update({ locked: false }); }} />);
    // After React has seen them, so that Discord does not
    for (const type of ["keydown", "keyup", "paste"]) overlayElement.addEventListener(type, event => event.stopPropagation());
    addInputGuards();
}

function normalizeKey(value: string): string {
    const key = value.toLowerCase();
    if (key === "control") return "ctrl";
    if (key === " ") return "space";
    return key;
}

function matchesKeybind(event: KeyboardEvent, keybind: string): boolean {
    const parts = keybind.toLowerCase().split("+").map(part => part.trim()).filter(Boolean);
    if (parts.length === 0) return false;

    const modifiers = new Set(parts.filter(part => ["ctrl", "control", "alt", "shift", "meta", "win"].includes(part)));
    const key = parts.find(part => !modifiers.has(part));
    if (!key) return false;

    return event.ctrlKey === (modifiers.has("ctrl") || modifiers.has("control"))
        && event.altKey === modifiers.has("alt")
        && event.shiftKey === modifiers.has("shift")
        && event.metaKey === (modifiers.has("meta") || modifiers.has("win"))
        // With an Arabic keyboard, L gives another letter
        && (normalizeKey(event.key) === normalizeKey(key) || [`key${key}`, `digit${key}`].includes(event.code.toLowerCase()));
}

function onGlobalKeyDown(event: KeyboardEvent): void {
    if (overlayElement || !matchesKeybind(event, settings.store.keybind)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    lock();
}

function onWindowBlur(): void {
    window.clearTimeout(autoLockTimer);
    blurredAt = Date.now();
    const delay = settings.store.autoLock;
    if (!delay || overlayElement || !secret.hash) return;
    // The window also loses focus to a video or an activity inside of it, and then the document still has it
    autoLockTimer = window.setTimeout(() => document.hasFocus() ? onWindowBlur() : lock(), delay);
}

function onWindowFocus(): void {
    window.clearTimeout(autoLockTimer);
    // The timer stands still while the computer sleeps
    const delay = settings.store.autoLock;
    if (delay && blurredAt && secret.hash && Date.now() - blurredAt >= delay) lock();
    blurredAt = 0;
}

export default definePlugin({
    name: "PasscodeLock",
    description: "Locks Discord with a passcode that stays on this computer. It keeps people out who pass by, not a determined one",
    authors: [{ name: "Yazan", id: 1098240987983269918n }],
    settings,

    async start() {
        isOn = true;
        await load();
        if (!isOn) return;
        document.addEventListener("keydown", onGlobalKeyDown, true);
        window.addEventListener("blur", onWindowBlur);
        window.addEventListener("focus", onWindowFocus);

        if (secret.hash && (secret.locked || settings.store.lockOnStartup)) lock();
    },

    stop() {
        isOn = false;
        document.removeEventListener("keydown", onGlobalKeyDown, true);
        window.removeEventListener("blur", onWindowBlur);
        window.removeEventListener("focus", onWindowFocus);
        window.clearTimeout(autoLockTimer);
        unlock();
        if (secret.locked) void update({ locked: false });
    }
});
