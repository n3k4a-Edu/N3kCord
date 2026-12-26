/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { Context } from "../../engine/types.ts";
import { KEYS_CODE, sharedHelper } from "./keys.ts";

/**
 * Reads and presses what Phoenix shows to screen readers. One program does it for all plugins, and only what the plugins
 * that are on need. Lines are fields between tabs. What is written in Phoenix never leaves it, except for `report`,
 * which only has names from the list it is given.
 */
export const WINDOW_CODE = `${KEYS_CODE.replace("public class", "using System.Linq; using System.Windows.Automation;\npublic class")}
public class Program : PhoenixKeys {
    [StructLayout(LayoutKind.Sequential)] public struct Rect { public int L, T, R, B; }
    [StructLayout(LayoutKind.Sequential)] struct Mouse { public int X, Y; public uint Data, Flags, Time; public IntPtr Extra; }
    delegate IntPtr OnMouse(int code, IntPtr message, IntPtr data);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out Rect r);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] static extern uint GetDoubleClickTime();
    [DllImport("user32.dll")] static extern void keybd_event(byte key, byte scan, uint flags, IntPtr extra);
    [DllImport("user32.dll")] static extern IntPtr SetWindowsHookEx(int kind, OnMouse run, IntPtr module, uint thread);
    [DllImport("user32.dll")] static extern bool UnhookWindowsHookEx(IntPtr hook);
    [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr message, IntPtr data);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr GetModuleHandle(string name);
    const int SHIFT = 0x10;
    readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer { Interval = 200 };
    readonly OnMouse mouse;
    readonly object turn = new object();
    HashSet<string> on = new HashSet<string>();
    volatile string favorites = "", upload = "";
    /** Goes up with each new thing to press, so that an older one is given up. */
    int ticket;
    int looking;
    string focused = ""; bool wasMenu;
    int count = -1;
    IntPtr hook; uint lastClick; int lastX, lastY;

    Program() { mouse = Clicked; timer.Tick += delegate { if (Interlocked.Exchange(ref looking, 1) == 0) ThreadPool.QueueUserWorkItem(_ => { try { Look(); } catch { } finally { looking = 0; } }); }; }
    protected override void OnFront() { Apply(); if (!IsFront) Tell(-1); }
    void Apply() {
        timer.Enabled = IsFront && (on.Contains("counter") || on.Contains("gifs") || on.Contains("upload"));
        bool wanted = IsFront && on.Contains("clicks");
        if (wanted && hook == IntPtr.Zero) hook = SetWindowsHookEx(14, mouse, GetModuleHandle(null), 0);
        else if (!wanted && hook != IntPtr.Zero) { UnhookWindowsHookEx(hook); hook = IntPtr.Zero; }
        if (!on.Contains("counter")) Tell(-1);
    }
    protected override void OnLine(string line) {
        var parts = line.Split('\\t');
        switch (parts[0]) {
            case "on": on = new HashSet<string>(parts.Skip(1)); Apply(); break;
            case "gifs": favorites = parts[1]; break;
            case "upload": upload = parts[1]; break;
            case "roles": { var names = parts[1].Split('|'); var heading = parts[2]; Later((window, isWanted) => ExpandRoles(window, names, heading, isWanted)); break; }
            case "keys": {
                // Its number, until when it may be pressed, and the keys. One that comes too late is dropped without an answer
                if ((DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalMilliseconds > double.Parse(parts[2], System.Globalization.CultureInfo.InvariantCulture)) break;
                var keys = parts.Skip(3).Select(byte.Parse).ToList();
                foreach (var key in keys) keybd_event(key, 0, 0, IntPtr.Zero);
                foreach (var key in Enumerable.Reverse(keys)) keybd_event(key, 0, 2, IntPtr.Zero);
                Say("keys\\t" + parts[1]);
                break;
            }
            case "report": { var names = new HashSet<string>(parts.Skip(1), StringComparer.OrdinalIgnoreCase); if (!Later((window, isWanted) => Report(window, names))) Say("report\\tPhoenix is not in front"); break; }
        }
    }
    /**
     * Searching can take a moment, and a hook must not wait for that. What comes later wins, and nothing is pressed when
     * Phoenix went out of front in the meantime.
     */
    bool Later(Action<IntPtr, Func<bool>> work) {
        var window = GetForegroundWindow();
        if (!IsPhoenix(window)) return false;
        int mine = Interlocked.Increment(ref ticket);
        Func<bool> isWanted = () => mine == ticket && GetForegroundWindow() == window;
        ThreadPool.QueueUserWorkItem(_ => { lock (turn) try { if (isWanted()) work(window, isWanted); } catch { } });
        return true;
    }
    void Tell(int now) { lock (timer) { if (now != count) Say("count\\t" + (count = now)); } }

    void Look() {
        var window = GetForegroundWindow();
        if (!IsPhoenix(window)) return;
        AutomationElement field; string name, id; ControlType type;
        try { field = AutomationElement.FocusedElement; name = field.Current.Name ?? ""; type = field.Current.ControlType; id = string.Join(".", field.GetRuntimeId()); }
        catch { Tell(-1); return; }
        if (GetForegroundWindow() != window) return;
        if (on.Contains("counter")) Tell(type == ControlType.Edit ? Count(field, window) : -1);
        if (id == focused) return;
        focused = id;
        bool isMenu = type == ControlType.Menu || type == ControlType.MenuItem, isOpened = isMenu && !wasMenu;
        wasMenu = isMenu;
        if (on.Contains("gifs") && type == ControlType.Edit && Regex.IsMatch(name, "^[^#@]*\\b(tenor|klipy|giphy)\\b[^#@]*$", RegexOptions.IgnoreCase))
            // The picker names its search field after the provider. The message box has the name of a channel or person, with # or @.
            // The categories are under the field, and links and texts are none
            Later((w, isWanted) => { var above = field.Current.BoundingRectangle; Press(w, new AndCondition(Named(new[] { favorites }, ""), new NotCondition(new OrCondition(new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Hyperlink), new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Text)))), at => at.Top >= above.Top && at.Top < above.Bottom + 400 && at.Left > above.Left - 80 && at.Right < above.Right + 120, 1000, isWanted); });
        // Once for each menu, so that the arrow keys work in one that was opened with Shift
        if (on.Contains("upload") && isOpened && GetAsyncKeyState(SHIFT) >= 0)
            Later((w, isWanted) => Press(w, Of(ControlType.MenuItem, new[] { upload }, "upload-file"), _ => true, 300, isWanted));
    }
    /** The message box is the wide field in the lower half of the window. Passwords are never read. */
    static int Count(AutomationElement field, IntPtr window) {
        try {
            Rect all; var at = field.Current.BoundingRectangle; object pattern;
            if (field.Current.IsPassword || at.IsEmpty || !GetWindowRect(window, out all)) return -1;
            if (at.Bottom < (all.T + all.B) / 2.0 || at.Width < (all.R - all.L) / 4.0) return -1;
            return field.TryGetCurrentPattern(TextPattern.Pattern, out pattern) ? ((TextPattern)pattern).DocumentRange.GetText(20000).Length : -1;
        } catch { return -1; }
    }
    static Condition Named(string[] names, string id) {
        var all = names.Where(n => n != "").Select(n => (Condition)new PropertyCondition(AutomationElement.NameProperty, n, PropertyConditionFlags.IgnoreCase)).ToList();
        if (id != "") all.Add(new PropertyCondition(AutomationElement.AutomationIdProperty, id));
        return all.Count == 0 ? Condition.FalseCondition : all.Count == 1 ? all[0] : new OrCondition(all.ToArray());
    }
    /** Whether it can be seen, and nothing lies over it. */
    static bool IsOnTop(AutomationElement element) {
        var at = element.Current.BoundingRectangle;
        if (at.IsEmpty) return false;
        var seen = AutomationElement.FromPoint(new System.Windows.Point(at.X + at.Width / 2, at.Y + at.Height / 2));
        // The text on a button can be a part of its own
        return seen != null && (Automation.Compare(seen, element) || seen.Current.ControlType == ControlType.Text && at.Contains(seen.Current.BoundingRectangle));
    }
    static bool Invoke(AutomationElement element, Func<bool> isWanted) {
        object pattern;
        if (!IsOnTop(element) || !element.TryGetCurrentPattern(InvokePattern.Pattern, out pattern) || !isWanted()) return false;
        ((InvokePattern)pattern).Invoke();
        return true;
    }
    /**
     * Presses a thing if it is the only one of its name there. Bots can put buttons with any name into messages, so
     * each use says where the right one has to be.
     */
    static void Press(IntPtr window, Condition wanted, Func<System.Windows.Rect, bool> isThere, int ms, Func<bool> isWanted) {
        var end = DateTime.Now.AddMilliseconds(ms);
        do {
            var found = AutomationElement.FromHandle(window).FindAll(TreeScope.Descendants, wanted).Cast<AutomationElement>()
                .Where(e => { var at = e.Current.BoundingRectangle; return !at.IsEmpty && isThere(at); }).ToList();
            if (found.Count > 1 || found.Count == 1 && Invoke(found[0], isWanted)) return;
            Thread.Sleep(100);
        } while (DateTime.Now < end && isWanted());
    }
    static Condition Of(ControlType type, string[] names, string id) { return new AndCondition(new PropertyCondition(AutomationElement.ControlTypeProperty, type), Named(names, id)); }
    /** The button has to stand under or beside the heading of the roles in a profile. */
    static void ExpandRoles(IntPtr window, string[] names, string heading, Func<bool> isWanted) {
        Press(window, Of(ControlType.Button, names, "user-popout-roles-toggle"), at => AutomationElement.FromHandle(window).FindAll(TreeScope.Descendants, Of(ControlType.Text, new[] { heading }, "")).Cast<AutomationElement>().Any(title => {
            var above = title.Current.BoundingRectangle;
            return !above.IsEmpty && at.Top - above.Top > -20 && at.Top - above.Top < 300 && Math.Abs(at.Left - above.Left) < 350;
        }), 1500, isWanted);
    }

    IntPtr Clicked(int code, IntPtr message, IntPtr data) {
        if (code >= 0 && message == (IntPtr)0x201) {
            var click = (Mouse)Marshal.PtrToStructure(data, typeof(Mouse));
            bool isDouble = click.Time - lastClick <= GetDoubleClickTime() && Math.Abs(click.X - lastX) < 5 && Math.Abs(click.Y - lastY) < 5;
            lastClick = isDouble ? 0 : click.Time; lastX = click.X; lastY = click.Y;
            if (isDouble) Later((window, isWanted) => EditOrReply(window, click.X, click.Y, isWanted));
        }
        return CallNextHookEx(hook, code, message, data);
    }
    /**
     * The bar that Phoenix shows over a message has Edit for the user's own ones, and Reply for the others. Bots can have
     * buttons with these names in a message, so only what is in that bar is pressed.
     */
    static void EditOrReply(IntPtr window, int x, int y, Func<bool> isWanted) {
        var under = AutomationElement.FromPoint(new System.Windows.Point(x, y));
        if (new[] { ControlType.Edit, ControlType.Button, ControlType.Hyperlink, ControlType.MenuItem }.Contains(under.Current.ControlType)) return;
        AutomationElement bar = null; double least = 400;
        foreach (AutomationElement found in AutomationElement.FromHandle(window).FindAll(TreeScope.Descendants, Named(new[] { "Message Actions" }, ""))) {
            var at = found.Current.BoundingRectangle;
            // It is at the top of the message, so just above where the mouse is
            if (at.IsEmpty || at.Top > y + 40 || y - at.Top >= least) continue;
            bar = found; least = y - at.Top;
        }
        if (bar == null) return;
        foreach (var names in new[] { new[] { "Edit", "Edit Message" }, new[] { "Reply" } }) {
            var button = bar.FindFirst(TreeScope.Descendants, Of(ControlType.Button, names, ""));
            if (button != null) { Invoke(button, isWanted); return; }
        }
    }

    /** The parts of the window by kind, those with an id, and those with one of the names. No other name is told. */
    void Report(IntPtr window, HashSet<string> names) {
        var watch = System.Diagnostics.Stopwatch.StartNew();
        var all = AutomationElement.FromHandle(window).FindAll(TreeScope.Descendants, Condition.TrueCondition).Cast<AutomationElement>().Select(e => { try { return e.Current; } catch { return default(AutomationElement.AutomationElementInformation); } }).ToList();
        var lines = new List<string> { all.Count + " parts in " + watch.ElapsedMilliseconds + " ms" };
        Func<AutomationElement.AutomationElementInformation, string> kind = e => { try { return e.ControlType.ProgrammaticName.Replace("ControlType.", ""); } catch { return "?"; } };
        lines.Add(string.Join(", ", all.GroupBy(kind).OrderByDescending(g => g.Count()).Select(g => g.Key + " " + g.Count())));
        foreach (var e in all) try {
            string id = Regex.Replace(e.AutomationId ?? "", "\\\\d{5,}", "#"), name = names.Contains(e.Name ?? "") ? e.Name : "";
            if (name != "" || Regex.IsMatch(id, "^[a-z][a-z0-9#:_-]{0,60}$")) lines.Add(kind(e) + " " + name + (id != "" ? " [" + id + "]" : ""));
        } catch { }
        Say("report\\t" + string.Join("\\t", lines.Distinct().Take(300)));
    }
    public static void Main() { new Program().Run(); }
}`;

type Feature = "counter" | "gifs" | "upload" | "clicks" | "roles" | "keys" | "report";
const active = new Map<Context<any>, Feature>();
const listeners = new Map<string, (rest: string[]) => void>();
/** What the program has to know again when it is started again. */
const options = new Map<string, string>();

const helper = sharedHelper(WINDOW_CODE, line => {
    const [name, ...rest] = line.split("\t");
    listeners.get(name)?.(rest);
}, () => listeners.get("count")?.(["-1"]));

/** Tabs and line ends separate fields and lines. */
const say = (...fields: string[]) => helper.say(fields.map(field => field.replace(/[\t\r\n]/g, " ")).join("\t"));
const tell = () => say("on", ...new Set(active.values()));

/** What a plugin uses of the program. Its context has to be started and stopped with the plugin. */
export const window = {
    start(context: Context<any>, feature: Feature) {
        active.set(context, feature);
        helper.start(context);
        for (const [name, value] of options) say(name, value);
        tell();
    },
    stop(context: Context<any>) {
        active.delete(context);
        tell();
        helper.stop(context);
    },
    say,
    /** Tells the program what something is called, also when it starts again. */
    set(name: "gifs" | "upload", value: string) {
        options.set(name, value);
        say(name, value);
    },
    /** One listener for each kind of line. */
    listen: (name: string, run: (rest: string[]) => void) => void listeners.set(name, run)
};
