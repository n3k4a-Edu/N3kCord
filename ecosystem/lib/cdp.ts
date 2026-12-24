/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

type Listener = (params: any) => void;

export interface CdpTarget { id: string; type: string; url: string; title: string; webSocketDebuggerUrl: string; }

export async function listTargets(port: number): Promise<CdpTarget[]> {
    const res = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(3000) });
    return res.json() as Promise<CdpTarget[]>;
}

/** Minimal Chrome DevTools Protocol client over Node's built-in WebSocket. */
export async function connect(url: string) {
    const ws = new WebSocket(url);
    await new Promise<void>((resolve, reject) => {
        ws.onopen = () => resolve();
        ws.onerror = () => reject(new Error("CDP connection failed"));
    });

    let nextId = 0;
    const pending = new Map<number, { resolve(v: any): void; reject(e: Error): void; timer: NodeJS.Timeout; }>();
    const listeners = new Map<string, Set<Listener>>();

    ws.onmessage = ev => {
        const msg = JSON.parse(String(ev.data));
        if (msg.id === undefined) {
            listeners.get(msg.method)?.forEach(l => l(msg.params));
            return;
        }
        const call = pending.get(msg.id);
        if (!call) return;
        pending.delete(msg.id);
        clearTimeout(call.timer);
        msg.error ? call.reject(new Error(msg.error.message)) : call.resolve(msg.result);
    };
    ws.onclose = () => {
        for (const call of pending.values()) { clearTimeout(call.timer); call.reject(new Error("CDP connection closed")); }
        pending.clear();
    };

    const send = (method: string, params: object = {}, timeoutMs = 30_000) => new Promise<any>((resolve, reject) => {
        const id = ++nextId;
        const timer = setTimeout(() => { pending.delete(id); reject(new Error(`${method} timed out`)); }, timeoutMs);
        pending.set(id, { resolve, reject, timer });
        ws.send(JSON.stringify({ id, method, params }));
    });

    return {
        send,
        on(method: string, listener: Listener) {
            if (!listeners.has(method)) listeners.set(method, new Set());
            listeners.get(method)!.add(listener);
        },
        async evaluate<T = any>(expression: string, timeoutMs = 30_000): Promise<T> {
            const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true }, timeoutMs);
            if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
            return r.result.value;
        },
        close: () => ws.close(),
        get open() { return ws.readyState === WebSocket.OPEN; }
    };
}

export type Cdp = Awaited<ReturnType<typeof connect>>;
