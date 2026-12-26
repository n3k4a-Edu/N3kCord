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
    [DllImport("user32.dll")] static extern uint GetClipboardSequenceNumber();
    [DllImport("user32.dll")] static extern bool GetCursorPos(out Point at);
    [DllImport("user32.dll")] static extern void keybd_event(byte key, byte scan, uint flags, IntPtr extra);
    [DllImport("user32.dll")] static extern IntPtr SetWindowsHookEx(int kind, OnMouse run, IntPtr module, uint thread);
    [DllImport("user32.dll")] static extern bool UnhookWindowsHookEx(IntPtr hook);
    [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr message, IntPtr data);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr GetModuleHandle(string name);
    /** What SendInput takes, with a key. The end fills it up to the size of one with a mouse. */
    [StructLayout(LayoutKind.Sequential)] struct Input { public uint Type; public IntPtr Start; public uint Time; public IntPtr Extra; public long End; public ushort Code { set { Start = (IntPtr)((long)Start & ~0xFFFFL | value); } } public uint Flags { set { Start = (IntPtr)((long)Start & 0xFFFFFFFFL | (long)value << 32); } } }
    [DllImport("user32.dll")] static extern uint SendInput(uint count, Input[] inputs, int size);
    const int SHIFT = 0x10, PASTE = 1, NO_REPEAT = 0x4000;
    const byte BACKSPACE = 0x08, CTRL = 0x11, V = 0x56;
    readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer { Interval = 200 };
    readonly OnMouse mouse;
    readonly object turn = new object();
    HashSet<string> on = new HashSet<string>();
    volatile string favorites = "", upload = "", joined = "";
    /** What the mouse was over when it was last looked at, if a click there joins a voice channel. */
    readonly object hovering = new object();
    System.Windows.Rect voice = System.Windows.Rect.Empty;
    string hovered = "", row;
    bool isHeld;
    volatile bool isSelected;
    bool isTaken; volatile bool isLink; uint clipboard;
    readonly System.Windows.Forms.Timer pasting = new System.Windows.Forms.Timer { Interval = 15 };
    IntPtr pasteInto;
    int hoverings;
    /** Goes up with each new thing to press, so that an older one is given up. */
    int ticket;
    int looking;
    string focused = ""; bool wasMenu;
    int count = -1;
    IntPtr hook; uint lastClick; int lastX, lastY;

    Program() { mouse = Clicked; pasting.Tick += delegate { Paste(); }; timer.Tick += delegate { TakePaste(); if (on.Contains("joins") && Interlocked.Exchange(ref hoverings, 1) == 0) ThreadPool.QueueUserWorkItem(_ => { try { Hover(); } finally { hoverings = 0; } }); if (Interlocked.Exchange(ref looking, 1) == 0) ThreadPool.QueueUserWorkItem(_ => { try { Look(); } catch { } finally { looking = 0; } }); }; }
    protected override void OnFront() { Apply(); if (!IsFront) Tell(-1); }
    void Apply() {
        timer.Enabled = IsFront && on.Overlaps(new[] { "counter", "gifs", "upload", "joins", "paste" });
        timer.Interval = on.Contains("joins") ? 80 : 200;
        bool wanted = IsFront && (on.Contains("clicks") || on.Contains("joins"));
        if (wanted && hook == IntPtr.Zero) hook = SetWindowsHookEx(14, mouse, GetModuleHandle(null), 0);
        else if (!wanted && hook != IntPtr.Zero) { UnhookWindowsHookEx(hook); hook = IntPtr.Zero; isHeld = false; }
        if (!timer.Enabled || !on.Contains("joins")) lock (hovering) voice = System.Windows.Rect.Empty;
        if (!timer.Enabled || !on.Contains("paste")) isSelected = false;
        TakePaste();
        if (!on.Contains("counter")) Tell(-1);
    }
    protected override void OnLine(string line) {
        var parts = line.Split('\\t');
        switch (parts[0]) {
            case "on": on = new HashSet<string>(parts.Skip(1)); Apply(); break;
            case "gifs": favorites = parts[1]; break;
            case "upload": upload = parts[1]; break;
            case "joined": joined = parts[1]; break;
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
        SetThreadDpiAwarenessContext((IntPtr)(-4));
        AutomationElement field; string name, id; ControlType type;
        try { field = AutomationElement.FocusedElement; name = field.Current.Name ?? ""; type = field.Current.ControlType; id = string.Join(".", field.GetRuntimeId()); }
        catch { Tell(-1); isSelected = false; return; }
        if (GetForegroundWindow() != window) return;
        isSelected = on.Contains("paste") && type == ControlType.Edit && HasSelection(field);
        if (on.Contains("counter")) Tell(type == ControlType.Edit ? Count(field, window) : -1);
        if (id == focused) return;
        focused = id;
        bool isMenu = type == ControlType.Menu || type == ControlType.MenuItem, isOpened = isMenu && !wasMenu;
        wasMenu = isMenu;
        if (on.Contains("gifs") && type == ControlType.Edit && Regex.IsMatch(name, @"^[^#@]*\\b(tenor|klipy|giphy)\\b[^#@]*$", RegexOptions.IgnoreCase))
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
            // Phoenix gets neither half of the first click
            if (on.Contains("joins") && !isDouble) lock (hovering) isHeld = voice.Contains(click.X, click.Y);
            else isHeld = false;
            if (isHeld) return (IntPtr)1;
            if (isDouble && on.Contains("clicks")) Later((window, isWanted) => EditOrReply(window, click.X, click.Y, isWanted));
        }
        if (code >= 0 && message == (IntPtr)0x202 && isHeld) { isHeld = false; return (IntPtr)1; }
        return CallNextHookEx(hook, code, message, data);
    }
    /** Asks for all that is needed of an element at once, as each question to another program takes time. */
    static CacheRequest Asked() {
        var asked = new CacheRequest();
        foreach (var property in new[] { AutomationElement.NameProperty, AutomationElement.ControlTypeProperty, AutomationElement.BoundingRectangleProperty, AutomationElement.ProcessIdProperty, AutomationElement.RuntimeIdProperty }) asked.Add(property);
        return asked;
    }
    /** Remembers whether the mouse is over a voice channel, as a hook has no time to ask. */
    void Hover() {
        var found = System.Windows.Rect.Empty;
        try {
            var window = GetForegroundWindow();
            SetThreadDpiAwarenessContext((IntPtr)(-4));
            Point mouse; GetCursorPos(out mouse);
            var at = new System.Windows.Point(mouse.X, mouse.Y);
            AutomationElement under;
            using (Asked().Activate()) under = AutomationElement.FromPoint(at);
            uint process; GetWindowThreadProcessId(window, out process);
            if (IsPhoenix(window) && under.Cached.ProcessId == process) {
                string id = string.Join(".", (int[])under.GetCachedPropertyValue(AutomationElement.RuntimeIdProperty)) + under.Cached.Name;
                if (id != hovered) { row = RowOf(window, under, at); hovered = id; }
                // The part under the mouse, as the row has other buttons too
                if (row != null && (joined == "" || !IsNamed(row, joined))) found = under.Cached.BoundingRectangle;
            }
        } catch { hovered = ""; }
        lock (hovering) voice = found;
    }
    static readonly Regex VOICE = new Regex(@"\\((voice|stage) channel\\)", RegexOptions.IgnoreCase);
    static bool IsRow(AutomationElement.AutomationElementInformation e) { return VOICE.IsMatch(e.Name ?? "") && e.ControlType != ControlType.Text && e.ControlType != ControlType.Edit && e.ControlType != ControlType.Document; }
    /**
     * The name of the voice channel there. Its name or icon can be a part of its own, and Phoenix does not say to which row that belongs. A menu can
     * lie over the row, so a name has to be the channel's, and for the rest the row has to be on top.
     */
    static string RowOf(IntPtr window, AutomationElement under, System.Windows.Point at) {
        if (IsRow(under.Cached)) return under.Cached.Name;
        var type = under.Cached.ControlType; string name = under.Cached.Name ?? "";
        if (type != ControlType.Image && type != ControlType.Group && type != ControlType.Custom && (type != ControlType.Text || name == "")) return null;
        AutomationElementCollection all;
        using (Asked().Activate()) all = AutomationElement.FromHandle(window).FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.IsOffscreenProperty, false));
        var row = all.Cast<AutomationElement>().FirstOrDefault(e => IsRow(e.Cached) && e.Cached.BoundingRectangle.Contains(at));
        return row != null && (type == ControlType.Text ? IsNamed(row.Cached.Name, name) : IsOnTop(row)) ? row.Cached.Name : null;
    }
    static bool IsNamed(string row, string channel) { return Regex.IsMatch(row, "(^|, )" + Regex.Escape(channel) + @" \\("); }

    static bool HasSelection(AutomationElement field) {
        object pattern;
        try { return !field.Current.IsPassword && field.TryGetCurrentPattern(TextPattern.Pattern, out pattern) && ((TextPattern)pattern).GetSelection().Any(range => range.GetText(1).Length > 0); }
        catch { return false; }
    }
    /** Takes Ctrl+V only while it would make a link of the selected text. */
    void TakePaste() {
        bool wanted = isSelected && IsFront && on.Contains("paste") && IsLinkCopied();
        if (wanted == isTaken || pasting.Enabled) return;
        isTaken = wanted;
        if (wanted) Take(PASTE, 2 | NO_REPEAT, V); else Release(PASTE);
    }
    /** Another program can make reading take long, and the thread of the mouse hook must not wait. */
    bool IsLinkCopied() {
        uint now = GetClipboardSequenceNumber();
        if (now == clipboard) return isLink;
        clipboard = now; isLink = false;
        var reader = new Thread(() => {
            bool found = false;
            try { found = Clipboard.ContainsText() && Regex.IsMatch(Clipboard.GetText().Trim(), @"^https?://\\S+$", RegexOptions.IgnoreCase); } catch { }
            if (GetClipboardSequenceNumber() == now) isLink = found;
        }) { IsBackground = true };
        reader.SetApartmentState(ApartmentState.STA);
        reader.Start();
        return false;
    }
    /** Pastes when the keys are up again. While they are down, sending others could leave Ctrl stuck, or type a V. */
    protected override void OnKey(int id) {
        if (id != PASTE || pasting.Enabled) return;
        pasteInto = GetForegroundWindow();
        pasting.Start();
    }
    void Paste() {
        if (GetAsyncKeyState(CTRL) < 0 || GetAsyncKeyState(V) < 0) return;
        pasting.Stop();
        Release(PASTE); isTaken = isSelected = false;
        if (GetForegroundWindow() != pasteInto) return;
        // It may have changed since it was last looked at, and then a letter would be deleted
        bool isStill = false;
        try { var field = AutomationElement.FocusedElement; isStill = IsPhoenix(pasteInto) && field.Current.ControlType == ControlType.Edit && HasSelection(field); } catch { }
        var keys = new List<Input>();
        if (isStill) { keys.Add(Key(BACKSPACE, true)); keys.Add(Key(BACKSPACE, false)); }
        keys.AddRange(new[] { Key(CTRL, true), Key(V, true), Key(V, false), Key(CTRL, false) });
        // At once, so that nothing that is typed comes between
        SendInput((uint)keys.Count, keys.ToArray(), Marshal.SizeOf(typeof(Input)));
    }
    static Input Key(byte key, bool isDown) { return new Input { Type = 1, Code = key, Flags = isDown ? 0u : 2u }; }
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

type Feature = "counter" | "gifs" | "upload" | "clicks" | "joins" | "paste" | "roles" | "keys" | "report";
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
    set(name: "gifs" | "upload" | "joined", value: string) {
        options.set(name, value);
        say(name, value);
    },
    /** One listener for each kind of line. */
    listen: (name: string, run: (rest: string[]) => void) => void listeners.set(name, run)
};
