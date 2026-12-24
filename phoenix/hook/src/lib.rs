// N3kCord, a fork of Vencord
// Copyright (c) 2026 n3k4a-Edu and contributors
// SPDX-License-Identifier: GPL-3.0-or-later

//! Loaded into Discord Phoenix by the launcher. It sends this one process through the local N3kCord engine, by answering
//! two questions Phoenix asks Windows: which proxy to use, and whether a certificate is trusted. Windows itself, its
//! certificate store and other programs are not changed. It needs no addresses inside Discord, only two functions that
//! Phoenix imports by name. If an update stops importing them, loading fails and the launcher does not start Phoenix.

use std::ffi::{CStr, OsStr, c_void};
use std::os::windows::ffi::OsStrExt;
use std::sync::OnceLock;

use windows_sys::Win32::Foundation::{CERT_E_UNTRUSTEDROOT, HMODULE, TRUE};
use windows_sys::Win32::Networking::WinHttp::WINHTTP_CURRENT_USER_IE_PROXY_CONFIG;
use windows_sys::Win32::Security::Cryptography::{CERT_CHAIN_CONTEXT, CERT_CHAIN_POLICY_ALLOW_UNKNOWN_CA_FLAG, CERT_CHAIN_POLICY_PARA, CERT_CHAIN_POLICY_STATUS};
use windows_sys::Win32::System::Diagnostics::Debug::{IMAGE_DIRECTORY_ENTRY_IMPORT, IMAGE_NT_HEADERS64};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::System::Memory::{GMEM_FIXED, GlobalAlloc, PAGE_READWRITE, VirtualProtect};
use windows_sys::Win32::System::SystemServices::{DLL_PROCESS_ATTACH, IMAGE_DOS_HEADER, IMAGE_IMPORT_BY_NAME, IMAGE_IMPORT_DESCRIPTOR};
use windows_sys::core::{BOOL, PCSTR};

struct Settings {
    proxy: Vec<u16>,
    /// The certificate of the engine on this computer, in DER.
    authority: Vec<u8>,
}

static SETTINGS: OnceLock<Settings> = OnceLock::new();
static VERIFY: OnceLock<VerifyPolicy> = OnceLock::new();
type VerifyPolicy = unsafe extern "system" fn(PCSTR, *const CERT_CHAIN_CONTEXT, *const CERT_CHAIN_POLICY_PARA, *mut CERT_CHAIN_POLICY_STATUS) -> BOOL;

unsafe extern "system" fn proxy_config(out: *mut WINHTTP_CURRENT_USER_IE_PROXY_CONFIG) -> BOOL {
    let proxy = &SETTINGS.get().unwrap().proxy;
    // The caller frees this with GlobalFree
    let text = unsafe { GlobalAlloc(GMEM_FIXED, proxy.len() * 2) } as *mut u16;
    if text.is_null() {
        return 0;
    }
    unsafe {
        std::ptr::copy_nonoverlapping(proxy.as_ptr(), text, proxy.len());
        *out = WINHTTP_CURRENT_USER_IE_PROXY_CONFIG { fAutoDetect: 0, lpszAutoConfigUrl: std::ptr::null_mut(), lpszProxy: text, lpszProxyBypass: std::ptr::null_mut() };
    }
    TRUE
}

/// Whether the chain ends in exactly the engine's own certificate.
unsafe fn is_ours(chain: *const CERT_CHAIN_CONTEXT) -> bool {
    unsafe {
        if chain.is_null() || (*chain).cChain == 0 {
            return false;
        }
        let simple = **(*chain).rgpChain;
        if simple.cElement == 0 {
            return false;
        }
        let root = *(**simple.rgpElement.add(simple.cElement as usize - 1)).pCertContext;
        std::slice::from_raw_parts(root.pbCertEncoded, root.cbCertEncoded as usize) == SETTINGS.get().unwrap().authority
    }
}

unsafe extern "system" fn verify_policy(policy: PCSTR, chain: *const CERT_CHAIN_CONTEXT, para: *const CERT_CHAIN_POLICY_PARA, status: *mut CERT_CHAIN_POLICY_STATUS) -> BOOL {
    let verify = VERIFY.get().unwrap();
    let result = unsafe { verify(policy, chain, para, status) };
    unsafe {
        if result == 0 || para.is_null() || (*status).dwError != CERT_E_UNTRUSTEDROOT as u32 || !is_ours(chain) {
            return result;
        }
        // Windows reports the unknown root before a wrong name or an expired date, so it has to check again for those
        let mut allowed = *para;
        allowed.dwFlags |= CERT_CHAIN_POLICY_ALLOW_UNKNOWN_CA_FLAG;
        verify(policy, chain, &allowed, status)
    }
}

/// Points one function that the program imports at a replacement. Returns the original.
unsafe fn replace_import(module: HMODULE, name: &str, replacement: *const c_void) -> Option<*const c_void> {
    unsafe {
        let base = module as *const u8;
        let nt = &*(base.add((*(base as *const IMAGE_DOS_HEADER)).e_lfanew as usize) as *const IMAGE_NT_HEADERS64);
        let mut import = base.add(nt.OptionalHeader.DataDirectory[IMAGE_DIRECTORY_ENTRY_IMPORT as usize].VirtualAddress as usize) as *const IMAGE_IMPORT_DESCRIPTOR;
        while (*import).Name != 0 {
            let names = base.add((*import).Anonymous.OriginalFirstThunk as usize) as *const u64;
            let addresses = base.add((*import).FirstThunk as usize) as *mut *const c_void;
            for i in 0.. {
                let entry = *names.add(i);
                if entry == 0 {
                    break;
                }
                // The high bit means "by number", without a name
                if entry >> 63 != 0 {
                    continue;
                }
                let found = &(*(base.add(entry as usize) as *const IMAGE_IMPORT_BY_NAME)).Name as *const i8;
                if CStr::from_ptr(found).to_bytes() != name.as_bytes() {
                    continue;
                }
                let slot = addresses.add(i);
                let (original, mut protection) = (*slot, 0);
                if VirtualProtect(slot.cast(), 8, PAGE_READWRITE, &mut protection) == 0 {
                    return None;
                }
                *slot = replacement;
                VirtualProtect(slot.cast(), 8, protection, &mut protection);
                return Some(original);
            }
            import = import.add(1);
        }
        None
    }
}

fn install() -> Option<()> {
    let proxy = std::env::var_os("N3KCORD_PROXY")?;
    let authority = std::env::var_os("N3KCORD_AUTHORITY")?;
    // Programs that Phoenix starts, such as a browser, would inherit the password. No other thread runs yet
    unsafe {
        std::env::remove_var("N3KCORD_PROXY");
        std::env::remove_var("N3KCORD_AUTHORITY");
    }
    let authority = std::fs::read(authority).ok()?;
    let proxy = OsStr::new(&proxy).encode_wide().chain([0]).collect();
    SETTINGS.set(Settings { proxy, authority }).ok()?;
    unsafe {
        let program = GetModuleHandleW(std::ptr::null());
        let original = replace_import(program, "CertVerifyCertificateChainPolicy", verify_policy as *const c_void)?;
        VERIFY.set(std::mem::transmute::<*const c_void, VerifyPolicy>(original)).ok()?;
        replace_import(program, "WinHttpGetIEProxyConfigForCurrentUser", proxy_config as *const c_void)?;
    }
    Some(())
}

#[unsafe(no_mangle)]
extern "system" fn DllMain(_module: HMODULE, reason: u32, _reserved: *const c_void) -> BOOL {
    // Returning false makes the launcher stop, so Phoenix never runs half set up
    (reason != DLL_PROCESS_ATTACH || install().is_some()) as BOOL
}
