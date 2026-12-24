// N3kCord, a fork of Vencord
// Copyright (c) 2026 n3k4a-Edu and contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Starts Discord Phoenix with the N3kCord hook loaded. Usage: n3kcord-phoenix <Discord.exe> [arguments]
//! N3KCORD_PROXY and N3KCORD_AUTHORITY must be set, see the hook.

use std::ffi::OsStr;
use std::os::windows::ffi::OsStrExt;
use std::os::windows::io::AsRawHandle;
use std::os::windows::process::{ChildExt, CommandExt};
use std::process::{Child, Command, Stdio, exit};

use windows_sys::Win32::System::Diagnostics::Debug::WriteProcessMemory;
use windows_sys::Win32::System::LibraryLoader::{GetModuleHandleW, GetProcAddress};
use windows_sys::Win32::System::Memory::{MEM_COMMIT, MEM_RESERVE, PAGE_READWRITE, VirtualAllocEx};
use windows_sys::Win32::System::Threading::{CREATE_SUSPENDED, CreateRemoteThread, GetExitCodeThread, INFINITE, ResumeThread, WaitForSingleObject};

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
    let mut args = std::env::args_os().skip(1);
    let Some(program) = args.next() else {
        eprintln!("Usage: n3kcord-phoenix <Discord.exe> [arguments]");
        exit(2);
    };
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
}
