// N3kCord, a fork of Vencord
// Copyright (c) 2026 n3k4a-Edu and contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Starts Discord Phoenix with the N3kCord hook loaded and prints its process id. N3KCORD_PROXY and N3KCORD_AUTHORITY
//! must be set, see the hook. With --follow it stays and reports where Phoenix's window is, see follow.rs. That also
//! works for a Phoenix that is already running, by its process id.

mod follow;

use std::ffi::OsStr;
use std::os::windows::ffi::OsStrExt;
use std::os::windows::io::AsRawHandle;
use std::os::windows::process::{ChildExt, CommandExt};
use std::process::{Child, Command, Stdio, exit};

use windows_sys::Win32::Foundation::{HANDLE_FLAG_INHERIT, SetHandleInformation};
use windows_sys::Win32::System::Diagnostics::Debug::WriteProcessMemory;
use windows_sys::Win32::System::LibraryLoader::{GetModuleHandleW, GetProcAddress};
use windows_sys::Win32::System::Memory::{MEM_COMMIT, MEM_RESERVE, PAGE_READWRITE, VirtualAllocEx};
use windows_sys::Win32::System::Threading::{CREATE_SUSPENDED, CreateRemoteThread, GetExitCodeThread, INFINITE, OpenProcess, PROCESS_SYNCHRONIZE, ResumeThread, WaitForSingleObject};

const USAGE: &str = "Usage: n3kcord-phoenix [--follow] <Discord.exe> [arguments]\n       n3kcord-phoenix --follow <process id>";

fn wide(text: impl AsRef<OsStr>) -> Vec<u16> {
    text.as_ref().encode_wide().chain([0]).collect()
}

fn load(child: &Child, library: &[u16]) -> Result<(), &'static str> {
    let process = child.as_raw_handle();
    let size = std::mem::size_of_val(library);
    unsafe {
        let remote = VirtualAllocEx(process, std::ptr::null(), size, MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE);
        if remote.is_null() || WriteProcessMemory(process, remote, library.as_ptr().cast(), size, std::ptr::null_mut()) == 0 {
            return Err("cannot write to the new process");
        }
        // kernel32 is at the same address in every process
        let load = GetProcAddress(GetModuleHandleW(wide("kernel32.dll").as_ptr()), c"LoadLibraryW".as_ptr().cast()).ok_or("LoadLibraryW is missing")?;
        let thread = CreateRemoteThread(process, std::ptr::null(), 0, Some(std::mem::transmute::<unsafe extern "system" fn() -> isize, unsafe extern "system" fn(*mut std::ffi::c_void) -> u32>(load)), remote, 0, std::ptr::null_mut());
        if thread.is_null() {
            return Err("cannot start the loader thread");
        }
        WaitForSingleObject(thread, INFINITE);
        let mut loaded = 0;
        GetExitCodeThread(thread, &mut loaded);
        if loaded == 0 { Err("the hook did not load, this Phoenix version may not be supported") } else { Ok(()) }
    }
}

fn main() {
    let mut args = std::env::args_os().skip(1).peekable();
    let follows = args.next_if(|arg| arg == "--follow").is_some();
    let Some(program) = args.next() else {
        eprintln!("{USAGE}");
        exit(2);
    };
    if let Some(id) = program.to_str().and_then(|text| text.parse().ok()).filter(|_| follows) {
        let process = unsafe { OpenProcess(PROCESS_SYNCHRONIZE, 0, id) };
        if process.is_null() {
            eprintln!("Phoenix is not running");
            exit(1);
        }
        println!("{id}");
        return follow::follow(process, id);
    }
    if follows {
        // Phoenix would hold them open until it ends
        for handle in [std::io::stdin().as_raw_handle(), std::io::stdout().as_raw_handle(), std::io::stderr().as_raw_handle()] {
            unsafe { SetHandleInformation(handle, HANDLE_FLAG_INHERIT, 0) };
        }
    }
    let hook = std::env::current_exe().unwrap().with_file_name("n3kcord_hook.dll");
    let mut child = match Command::new(program).args(args).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).creation_flags(CREATE_SUSPENDED).spawn() {
        Ok(child) => child,
        Err(e) => {
            eprintln!("Phoenix could not be started: {e}");
            exit(1);
        }
    };
    if let Err(reason) = load(&child, &wide(hook)) {
        let _ = child.kill();
        eprintln!("Phoenix was not started: {reason}");
        exit(1);
    }
    println!("{}", child.id());
    unsafe { ResumeThread(child.main_thread_handle().as_raw_handle()) };
    if follows {
        follow::follow(child.as_raw_handle(), child.id());
    }
}
