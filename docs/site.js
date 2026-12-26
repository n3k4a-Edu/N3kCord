/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// The language: from the address (#ar, ?lang=ar), else the one chosen before, else the browser's
const saved = () => { try { return localStorage.getItem("lang"); } catch { return null; } };
const asked = new URLSearchParams(location.search).get("lang") ?? /^#(ar|en)$/.exec(location.hash)?.[1];

function setLanguage(lang) {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    document.title = document.querySelector("title").dataset[lang];
    const button = document.querySelector("#language");
    button.textContent = lang === "ar" ? "English" : "العربية";
    button.lang = lang === "ar" ? "en" : "ar";
    for (const input of document.querySelectorAll("[data-placeholder-ar]")) input.placeholder = input.dataset[lang === "ar" ? "placeholderAr" : "placeholderEn"];
    // A film in the other language stops
    for (const video of document.querySelectorAll("video")) if (video.lang !== lang) video.pause();
    dispatchEvent(new Event("language"));
}

setLanguage([asked, saved()].find(lang => lang === "ar" || lang === "en") ?? (navigator.language.startsWith("ar") ? "ar" : "en"));
document.querySelector("#language").addEventListener("click", () => {
    const lang = document.documentElement.lang === "ar" ? "en" : "ar";
    try { localStorage.setItem("lang", lang); } catch { }
    setLanguage(lang);
});
addEventListener("hashchange", () => { if (/^#(ar|en)$/.test(location.hash)) setLanguage(location.hash.slice(1)); });
