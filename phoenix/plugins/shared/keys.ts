/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { spawn } from "node:child_process";
import { join } from "node:path";

import type { Context } from "../../engine/types.ts";

/**
 * A C# class that takes keys from Phoenix while its window is in front, and gives them back at once when it is not.
 * `OnFront`, `OnKey` and `OnLine` run on the thread of its windows. It ends when nobody writes to it any more.
 */
export const KEYS_CODE = String.raw`
using System; using System.Collections.Generic; using System.Drawing; using System.Runtime.InteropServices;
using System.Text; using System.Text.RegularExpressions; using System.Threading; using System.Windows.Forms;
public class PhoenixKeys : NativeWindow {
    delegate void OnEvent(IntPtr hook, uint name, IntPtr window, int o, int child, uint thread, uint time);
    [DllImport("user32.dll")] protected static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr window, int id, uint modifiers, uint key);
    [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr window, int id);
    [DllImport("user32.dll")] static extern IntPtr SetWinEventHook(uint first, uint last, IntPtr module, OnEvent run, uint process, uint thread, uint flags);
    [DllImport("user32.dll")] protected static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] protected static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint process);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr process, uint flags, StringBuilder path, ref int size);
    const int WM_HOTKEY = 0x312;
    readonly HashSet<int> taken = new HashSet<int>();
    // Windows calls it later, so it must not be collected
    readonly OnEvent listener;
    protected bool IsFront;

    public PhoenixKeys() {
        SetThreadDpiAwarenessContext((IntPtr)(-4));
        CreateHandle(new CreateParams());
        listener = delegate { Check(); };
        SetWinEventHook(3, 3, IntPtr.Zero, listener, 0, 0, 0);
    }
    protected static bool IsPhoenix(IntPtr window) {
        uint id; GetWindowThreadProcessId(window, out id);
        var process = OpenProcess(0x1000, false, id);
        if (process == IntPtr.Zero) return false;
        var path = new StringBuilder(1024); int size = path.Capacity;
        bool isKnown = QueryFullProcessImageName(process, 0, path, ref size);
        CloseHandle(process);
        return isKnown && Regex.IsMatch(path.ToString(), Environment.GetEnvironmentVariable("N3KCORD_WINDOW"), RegexOptions.IgnoreCase);
    }
    void Check() {
        bool isFront = IsPhoenix(GetForegroundWindow());
        if (isFront == IsFront) return;
        IsFront = isFront;
        OnFront();
    }
    /** Modifiers: 1 = Alt, 2 = Ctrl, 4 = Shift. */
    protected void Take(int id, uint modifiers, uint key) {
        if (RegisterHotKey(Handle, id, modifiers, key)) taken.Add(id);
        else Say("taken " + id);
    }
    protected void Release(int id) { if (taken.Remove(id)) UnregisterHotKey(Handle, id); }
    // Node writes and reads UTF-8, and the console's own reader and writer use an old code page
    static readonly System.IO.StreamReader input = new System.IO.StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
    static readonly System.IO.StreamWriter output = new System.IO.StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true };
    protected void Say(string line) { lock (output) output.WriteLine(line); }
    protected virtual void OnFront() {}
    protected virtual void OnKey(int id) {}
    protected virtual void OnLine(string line) {}
    protected override void WndProc(ref Message message) {
        if (message.Msg == WM_HOTKEY) OnKey((int)message.WParam);
        base.WndProc(ref message);
    }
    protected void Run() {
        var windows = new WindowsFormsSynchronizationContext();
        new Thread(() => {
            string line;
            while ((line = input.ReadLine()) != null) { var text = line; windows.Post(_ => { OnLine(text); Say("done"); }, null); }
            // After what it was told last, unless that does not end
            windows.Post(_ => Environment.Exit(0), null);
            Thread.Sleep(2000);
            Environment.Exit(0);
        }) { IsBackground = true }.Start();
        Check();
        Say("ready");
        Application.Run();
    }
}`;

/** The window of Phoenix, by the path of its program. */
const PHOENIX = String.raw`\\phoenix-[^\\]+\\Discord\.exe$`;

export interface Helper { say(line: string): void; stop(): void; }

/** Compiles and runs C# in Windows' own PowerShell. A program's class has to be `Program`. */
function run(code: string, { onLine, onEnd, window = PHOENIX }: { onLine?(line: string): void; onEnd?(): void; window?: string; } = {}): Helper {
    const program = join(process.env.SystemRoot ?? "C:\\Windows", String.raw`System32\WindowsPowerShell\v1.0\powershell.exe`);
    const child = spawn(program, ["-NoProfile", "-NonInteractive", "-Command", `Add-Type -ReferencedAssemblies System.Drawing, System.Windows.Forms${/using System\.Windows\.Automation;/.test(code) ? ", System.Core, UIAutomationClient, UIAutomationTypes, WindowsBase" : ""} -TypeDefinition $env:N3KCORD_CODE; [Program]::Main()`], {
        windowsHide: true, stdio: ["pipe", "pipe", "ignore"], env: { ...process.env, N3KCORD_CODE: code, N3KCORD_WINDOW: window }
    });
    let isWanted = true, rest = "";
    const end = () => {
        if (isWanted) onEnd?.();
        isWanted = false;
    };
    child.on("error", end);
    child.on("exit", end);
    child.stdin.on("error", () => { });
    child.stdout.setEncoding("utf8").on("data", (text: string) => {
        const lines = (rest + text).split(/\r?\n/);
        rest = lines.pop()!;
        if (isWanted) lines.forEach(line => onLine?.(line));
    });
    return {
        say: line => void child.stdin.write(`${line}\n`),
        // It sees that its input ended
        stop() {
            isWanted = false;
            child.stdin.end();
        }
    };
}

/** Tests replace `run`, so that they take no keys. */
export const windows = { run };

/** Keeps one helper for all accounts, from the first that starts to the last that stops. */
export function sharedHelper(code: string, onLine: (line: string, context: Context<any>) => void = () => { }, onEnd = () => { }) {
    const users = new Set<Context<any>>();
    let helper: Helper | null = null;
    return {
        say: (line: string) => helper?.say(line),
        start(context: Context<any>) {
            users.add(context);
            helper ??= windows.run(code, {
                onLine: line => onLine(line, [...users].at(-1)!),
                onEnd() {
                    helper = null;
                    onEnd();
                    [...users].at(-1)?.log("Windows did not run what this needs");
                }
            });
        },
        stop(context: Context<any>) {
            users.delete(context);
            if (users.size) return;
            helper?.stop();
            helper = null;
        }
    };
}
