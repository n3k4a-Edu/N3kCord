// N3kCord, a fork of Vencord
// Copyright (c) 2026 n3k4a-Edu and contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Reports where Phoenix's window is, as one line of JSON for each change, and holds another window exactly in front of
//! it. Windows says when something changes, so nothing is polled. Every line that comes in names the window to hold by
//! its handle, or 0 for none.
//!
//! The held window goes directly in front of Phoenix's in the order of windows, not on top of everything. So a window
//! that covers Phoenix covers it too.

use std::ffi::c_void;
use std::io::{Write, stdin, stdout};
use std::ptr::null_mut;
use std::sync::atomic::{AtomicBool, Ordering};

use windows_sys::Win32::Foundation::{HANDLE, HWND, LPARAM, RECT, TRUE, WAIT_OBJECT_0};
use windows_sys::Win32::Graphics::Dwm::{DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS, DWMWINDOWATTRIBUTE, DwmGetWindowAttribute};
use windows_sys::Win32::System::Threading::{GetCurrentThreadId, INFINITE};
use windows_sys::Win32::UI::Accessibility::{HWINEVENTHOOK, SetWinEventHook, UnhookWinEvent};
use windows_sys::Win32::UI::HiDpi::{DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, SetProcessDpiAwarenessContext};
use windows_sys::Win32::UI::WindowsAndMessaging::*;
use windows_sys::core::BOOL;

const HOLD: u32 = WM_APP;
/// How often the held window is put back when it does not stay, for example because it changed its size for another
/// display scaling. Phoenix's next change starts the count again.
const MAX_TRIES: u32 = 8;

static CHANGED: AtomicBool = AtomicBool::new(true);

#[derive(Clone, Copy, PartialEq)]
struct Place {
    x: i32,
    y: i32,
    width: i32,
    height: i32,
    visible: bool,
    foreground: bool,
}

struct Search {
    process: u32,
    found: HWND,
}

unsafe extern "system" fn on_event(_: HWINEVENTHOOK, event: u32, window: HWND, object: i32, _: i32, _: u32, _: u32) {
    // Windows also names the mouse pointer, carets and scroll bars here. A new order is an event of the desktop
    let matters = if event == EVENT_OBJECT_REORDER { window == unsafe { GetDesktopWindow() } } else { object == OBJID_WINDOW };
    if matters {
        CHANGED.store(true, Ordering::Relaxed);
    }
}

unsafe extern "system" fn on_window(window: HWND, search: LPARAM) -> BOOL {
    let search = unsafe { &mut *(search as *mut Search) };
    let mut process = 0;
    unsafe { GetWindowThreadProcessId(window, &mut process) };
    if process != search.process || unsafe { !is_shown(window) || !GetWindow(window, GW_OWNER).is_null() } {
        return TRUE;
    }
    search.found = window;
    0
}

fn attribute<T: Default>(window: HWND, name: DWMWINDOWATTRIBUTE) -> Option<T> {
    let mut value = T::default();
    let result = unsafe { DwmGetWindowAttribute(window, name as u32, (&raw mut value).cast::<c_void>(), size_of::<T>() as u32) };
    (result == 0).then_some(value)
}

/// Whether it is on the screen or behind other windows there. Windows cloaks what is on another virtual desktop.
fn is_shown(window: HWND) -> bool {
    unsafe { IsWindowVisible(window) != 0 && IsIconic(window) == 0 && attribute::<u32>(window, DWMWA_CLOAKED).unwrap_or(0) == 0 }
}

fn is_topmost(window: HWND) -> bool {
    unsafe { GetWindowLongPtrW(window, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST != 0 }
}

/// Without the invisible borders by which a window is resized.
fn bounds(window: HWND) -> RECT {
    attribute(window, DWMWA_EXTENDED_FRAME_BOUNDS).unwrap_or_default()
}

fn hook(first: u32, last: u32, process: u32) -> HWINEVENTHOOK {
    unsafe { SetWinEventHook(first, last, null_mut(), Some(on_event), process, 0, WINEVENT_OUTOFCONTEXT) }
}

struct Follower {
    process: u32,
    window: HWND,
    printed: Option<Place>,
    held: HWND,
    held_hook: HWINEVENTHOOK,
    tries: u32,
}

impl Follower {
    fn hold(&mut self, window: HWND) {
        unsafe {
            if !self.held_hook.is_null() {
                UnhookWinEvent(self.held_hook);
                self.held_hook = null_mut();
            }
            if self.held != window {
                self.hide();
            }
            self.held = if IsWindow(window) != 0 { window } else { null_mut() };
            if !self.held.is_null() {
                let mut process = 0;
                GetWindowThreadProcessId(self.held, &mut process);
                self.held_hook = hook(EVENT_OBJECT_LOCATIONCHANGE, EVENT_OBJECT_LOCATIONCHANGE, process);
            }
        }
        self.tries = 0;
    }

    fn hide(&self) {
        // Asynchronous as the other calls for this window, so that a busy program does not hold this one up
        if !self.held.is_null() && unsafe { IsWindowVisible(self.held) } != 0 {
            unsafe { SetWindowPos(self.held, null_mut(), 0, 0, 0, 0, SWP_HIDEWINDOW | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS) };
        }
    }

    /// Returns false when nobody reads the lines any more.
    fn update(&mut self) -> bool {
        if !is_shown(self.window) {
            let mut search = Search { process: self.process, found: null_mut() };
            unsafe { EnumWindows(Some(on_window), &raw mut search as LPARAM) };
            if !search.found.is_null() {
                self.window = search.found;
            }
        }
        if self.window.is_null() {
            return true;
        }
        let (visible, foreground) = (is_shown(self.window), unsafe { GetForegroundWindow() } == self.window);
        let place = match self.printed {
            // Windows moves a minimised one far away, and this is where it comes back
            Some(before) if !visible => Place { visible, foreground, ..before },
            _ => {
                let RECT { left, top, right, bottom } = bounds(self.window);
                Place { x: left, y: top, width: right - left, height: bottom - top, visible, foreground }
            }
        };
        if self.printed != Some(place) {
            self.tries = 0;
        }
        // Before printing, as this is what one sees
        if visible { self.cover(&place) } else { self.hide() }
        if self.printed == Some(place) {
            return true;
        }
        self.printed = Some(place);
        let Place { x, y, width, height, .. } = place;
        writeln!(stdout(), r#"{{"x":{x},"y":{y},"width":{width},"height":{height},"visible":{visible},"foreground":{foreground}}}"#).is_ok()
    }

    fn cover(&mut self, place: &Place) {
        if self.held.is_null() {
            return;
        }
        let (mut above, mut is_next) = (unsafe { GetWindow(self.window, GW_HWNDPREV) }, false);
        while !above.is_null() && (above == self.held || unsafe { IsWindowVisible(above) } == 0) {
            is_next |= above == self.held;
            above = unsafe { GetWindow(above, GW_HWNDPREV) };
        }
        let is_ordered = is_next && is_topmost(self.held) == is_topmost(self.window);
        let mut now = RECT::default();
        unsafe { GetWindowRect(self.held, &mut now) };
        let fits = (now.left, now.top, now.right - now.left, now.bottom - now.top) == (place.x, place.y, place.width, place.height);
        if fits && is_ordered && is_shown(self.held) {
            self.tries = 0;
            return;
        }
        if self.tries == MAX_TRIES {
            return;
        }
        self.tries += 1;
        let flags = SWP_NOACTIVATE | SWP_NOOWNERZORDER | SWP_ASYNCWINDOWPOS;
        let order = if is_ordered { SWP_NOZORDER } else { 0 };
        let after = if above.is_null() { HWND_TOPMOST } else { above };
        unsafe { SetWindowPos(self.held, after, place.x, place.y, place.width, place.height, flags | order | SWP_SHOWWINDOW) };
        // Behind a window that is always on top, the held one becomes one of those itself. This puts it in front of the
        // others again. HWND_TOP would not, because Windows keeps that from programs without the focus
        if !is_ordered && !is_topmost(self.window) && (above.is_null() || is_topmost(above)) {
            unsafe { SetWindowPos(self.held, HWND_NOTOPMOST, 0, 0, 0, 0, flags | SWP_NOMOVE | SWP_NOSIZE) };
        }
    }
}

/// Ends with Phoenix, or with the program that started this.
pub fn follow(process: HANDLE, id: u32) {
    unsafe {
        // Real pixels on every display
        SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        let thread = GetCurrentThreadId();
        let mut message = MSG::default();
        // Gives this thread its message queue before the other one sends to it
        PeekMessageW(&mut message, null_mut(), 0, 0, PM_NOREMOVE);
        std::thread::spawn(move || {
            for window in stdin().lines().map_while(Result::ok).filter_map(|line| line.trim().parse::<usize>().ok()) {
                PostThreadMessageW(thread, HOLD, window, 0);
            }
            PostThreadMessageW(thread, WM_QUIT, 0, 0);
        });

        for (first, last) in [(EVENT_SYSTEM_MINIMIZESTART, EVENT_SYSTEM_MINIMIZEEND), (EVENT_OBJECT_DESTROY, EVENT_OBJECT_HIDE), (EVENT_OBJECT_LOCATIONCHANGE, EVENT_OBJECT_LOCATIONCHANGE), (EVENT_OBJECT_CLOAKED, EVENT_OBJECT_UNCLOAKED)] {
            hook(first, last, id);
        }
        // Of every program, as they change what is in front
        hook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, 0);
        hook(EVENT_OBJECT_REORDER, EVENT_OBJECT_REORDER, 0);

        let mut follower = Follower { process: id, window: null_mut(), printed: None, held: null_mut(), held_hook: null_mut(), tries: 0 };
        loop {
            while PeekMessageW(&mut message, null_mut(), 0, 0, PM_REMOVE) != 0 {
                match message.message {
                    WM_QUIT => return,
                    HOLD => {
                        follower.hold(message.wParam as HWND);
                        CHANGED.store(true, Ordering::Relaxed);
                    }
                    _ => {}
                }
            }
            if CHANGED.swap(false, Ordering::Relaxed) && !follower.update() {
                return;
            }
            if MsgWaitForMultipleObjects(1, &process, 0, INFINITE, QS_ALLINPUT) == WAIT_OBJECT_0 {
                return;
            }
        }
    }
}
