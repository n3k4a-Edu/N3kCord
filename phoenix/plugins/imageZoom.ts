/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin, type Settings, type Values } from "../engine/types.ts";
import { KEYS_CODE, sharedHelper } from "./shared/keys.ts";

const KEYS = ["F2", "F3", "F4", "F6", "F7", "F8", "F9"];

/** Every line that it reads has the settings. The lens is a window that Windows leaves out of what it copies from the screen. */
const LENS = `${KEYS_CODE}
public class Lens : Form {
    [DllImport("user32.dll")] static extern bool SetWindowDisplayAffinity(IntPtr window, uint affinity);
    protected override bool ShowWithoutActivation { get { return true; } }
    // Layered, clicks go through, no button in the taskbar, never focused, on top
    protected override CreateParams CreateParams { get { var p = base.CreateParams; p.ExStyle |= 0x80000 | 0x20 | 0x80 | 0x8000000 | 8; return p; } }
    protected override void OnPaintBackground(PaintEventArgs e) {}
    public readonly bool IsLeftOut;
    public Lens() {
        FormBorderStyle = FormBorderStyle.None; StartPosition = FormStartPosition.Manual; AutoScaleMode = AutoScaleMode.None; ShowInTaskbar = false; Text = "N3kCord lens";
        Opacity = 0.999;
        IsLeftOut = SetWindowDisplayAffinity(Handle, 0x11);
    }
}
public class Program : PhoenixKeys {
    [StructLayout(LayoutKind.Sequential)] struct Rect { public int L, T, R, B; }
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out Rect r);
    [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr window);
    [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr window, IntPtr dc);
    [DllImport("gdi32.dll")] static extern int SetStretchBltMode(IntPtr dc, int mode);
    [DllImport("gdi32.dll")] static extern bool StretchBlt(IntPtr to, int x, int y, int w, int h, IntPtr from, int fx, int fy, int fw, int fh, uint how);
    const int TOGGLE = 1, ZOOM_IN = 2, ZOOM_OUT = 3, BIGGER = 4, SMALLER = 5;
    static readonly uint[] KEYS = { 0x21, 0x22, 0x24, 0x23 };
    readonly Lens lens;
    readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer { Interval = 16 };
    Bitmap picture;
    uint key;
    double zoom;
    int radius;
    bool isOn, isSquare, isSharp;

    // Not where it is declared, as that is before this thread asked for real pixels
    Program() { lens = new Lens(); timer.Tick += delegate { Draw(); }; }
    protected override void OnLine(string line) {
        var parts = line.Split(' ');
        uint wanted = uint.Parse(parts[0]);
        zoom = double.Parse(parts[1], System.Globalization.CultureInfo.InvariantCulture);
        radius = int.Parse(parts[2]);
        isSquare = parts[3] == "true"; isSharp = parts[4] == "true";
        if (wanted != key) { Release(TOGGLE); key = wanted; if (IsFront) Take(TOGGLE, 0, key); }
        Shape();
    }
    protected override void OnFront() {
        if (!IsFront) { Switch(false); Release(TOGGLE); }
        else if (key != 0) Take(TOGGLE, 0, key);
    }
    protected override void OnKey(int id) {
        if (id == TOGGLE) { if (lens.IsLeftOut) Switch(!isOn); else Say("old"); return; }
        if (id == ZOOM_IN || id == ZOOM_OUT) zoom = Math.Min(50, Math.Max(1, id == ZOOM_IN ? zoom * 1.25 : zoom / 1.25));
        else { radius = Math.Min(1000, Math.Max(50, (int)(id == BIGGER ? radius * 1.25 : radius / 1.25))); Shape(); }
    }
    void Switch(bool on) {
        if (isOn == on) return;
        isOn = on;
        for (int i = 0; i < KEYS.Length; i++) if (on) Take(i + 2, 0, KEYS[i]); else Release(i + 2);
        timer.Enabled = on;
        if (on) Draw(); else { lens.Hide(); picture.Dispose(); picture = null; Shape(); }
    }
    void Shape() {
        lens.Size = new Size(radius * 2, radius * 2);
        if (picture != null) picture.Dispose();
        picture = new Bitmap(radius * 2, radius * 2);
        var old = lens.Region;
        if (isSquare) lens.Region = null;
        else using (var path = new System.Drawing.Drawing2D.GraphicsPath()) { path.AddEllipse(0, 0, radius * 2, radius * 2); lens.Region = new Region(path); }
        if (old != null) old.Dispose();
    }
    void Draw() {
        Rect r; var at = Cursor.Position; int size = radius * 2;
        if (!GetWindowRect(GetForegroundWindow(), out r) || at.X < r.L || at.X >= r.R || at.Y < r.T || at.Y >= r.B) { lens.Hide(); return; }
        int part = Math.Max(1, (int)Math.Round(size / zoom));
        using (var g = Graphics.FromImage(picture)) {
            var screen = GetDC(IntPtr.Zero); var dc = g.GetHdc();
            SetStretchBltMode(dc, isSharp ? 3 : 4);
            StretchBlt(dc, 0, 0, size, size, screen, at.X - part / 2, at.Y - part / 2, part, part, 0xCC0020);
            g.ReleaseHdc(dc); ReleaseDC(IntPtr.Zero, screen);
            g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
            using (var pen = new Pen(Color.FromArgb(63, 65, 71), 4)) if (isSquare) g.DrawRectangle(pen, 1, 1, size - 2, size - 2); else g.DrawEllipse(pen, 1, 1, size - 3, size - 3);
        }
        lens.Location = new Point(at.X - radius, at.Y - radius);
        if (!lens.Visible) lens.Show();
        using (var g = lens.CreateGraphics()) g.DrawImageUnscaled(picture, 0, 0);
    }
    public static void Main() { new Program().Run(); }
}`;

const settings = {
    hotkey: {
        type: "select",
        description: "Key that switches the lens on and off while Discord is in front. Discord does not get this key",
        default: "F8",
        options: KEYS.map(key => ({ label: key, value: key }))
    },
    zoom: {
        type: "number",
        description: "Zoom of the lens. Page Up and Page Down change it while the lens is on",
        default: 2,
        min: 1,
        max: 50
    },
    size: {
        type: "number",
        description: "Radius of the lens in pixels. Home and End change it while the lens is on",
        default: 100,
        min: 50,
        max: 1000
    },
    square: {
        type: "boolean",
        description: "Make the lens square",
        default: false
    },
    nearestNeighbour: {
        type: "boolean",
        description: "Show sharp pixels instead of smoothing them",
        default: false
    }
} satisfies Settings;

const helper = sharedHelper(LENS, (line, context) => {
    if (line === "taken 1") context.notify("ImageZoom", "Another program uses this key already. Choose another one in the settings.");
    if (line === "old") context.notify("ImageZoom", "The lens needs Windows 10 version 2004 or newer.");
});
/** The code of a function key in Windows. */
const codeOf = (key: string) => 0x6f + Number(key.slice(1));
const describe = ({ hotkey, zoom, size, square, nearestNeighbour }: Values<typeof settings>) =>
    [codeOf(hotkey), zoom, Math.round(size), square, nearestNeighbour].join(" ");

// Vencord enlarges the picture in Discord's viewer. Here a lens enlarges what is on the screen.
export default definePhoenixPlugin({
    name: "ImageZoom",
    description: "A lens at the mouse to zoom in to images and gifs. F8 switches it on and off, Page Up and Page Down change the zoom, Home and End the size. It enlarges anything in Discord as it is on the screen, not the original image, and the scroll wheel does not change it",
    authors: ["n3k4a-Edu", "Syncxv"],
    vencord: "ImageZoom",
    settings,

    start(context) {
        helper.start(context);
        helper.say(describe(context.settings));
    },
    stop: helper.stop,
    onSettingsChange: context => helper.say(describe(context.settings))
});
