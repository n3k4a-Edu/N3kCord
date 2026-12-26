/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Shows docs/plugins.json. The address keeps the tab, the group and the search: #phoenix, #phoenix/People, #discord?q=lock
const $ = selector => document.querySelector(selector);
const REPO = "https://github.com/n3k4a-Edu/N3kCord/blob/main/";
const GROUPS = {
    "Your status": "حالتك", "Messages you send": "رسايل بتبعتها", "Messages you see": "رسايل بتشوفها", "Pictures and files": "الصور والملفات", "People": "الناس", "Servers": "السيرفرات",
    "Voice and music": "الصوت والمزيكا", "Notifications and typing": "الإشعارات والكتابة", "Privacy and the app": "الخصوصية والبرنامج",
    "Vencord Arabic": "فينكورد العرب", "On Phoenix too": "على Phoenix كمان", "Appearance": "الشكل", "Chat": "الدردشة", "Utility": "أدوات", "Customisation": "تخصيص", "Media": "صور وفيديو", "Emotes": "إيموجي",
    "Notifications": "الإشعارات", "Friends": "الأصدقاء", "Activity": "النشاط", "Voice": "الصوت", "Privacy": "الخصوصية", "Shortcuts": "اختصارات", "Fun": "للضحك", "Roles": "الرتب",
    "Organisation": "تنظيم", "Accessibility": "سهولة الاستخدام", "Commands": "أوامر", "Reactions": "الريأكشنز", "Developers": "للمطورين", "Console": "للمطورين (Console)"
};

const isArabic = () => document.documentElement.lang === "ar";
const say = (en, ar) => isArabic() ? ar : en;
const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter(child => child !== undefined && child !== null && child !== false));
    return node;
};
/** A command such as .reply reads the wrong way round in Arabic when it is not kept apart. */
const withCommands = words => words.split(/((?<![\w.])\.[a-z]{3,})/).map((part, i) => i % 2 ? el("code", { textContent: part }) : part);
/** Text in the language of the page, or marked as English when there is no other. */
const text = (tag, en, ar, props = {}) => isArabic() && !ar ? el(tag, { ...props, lang: "en", dir: "ltr" }, ...withCommands(en)) : el(tag, props, ...withCommands(say(en, ar)));

let data, tab = "phoenix", group = "";

const groupsOf = plugin => tab === "phoenix" ? [plugin.group, ...plugin.arabic ? ["Vencord Arabic"] : []]
    : [...plugin.arabic ? ["Vencord Arabic"] : [], ...plugin.phoenix ? ["On Phoenix too"] : [], ...plugin.tags];

function readAddress() {
    const [place, query] = location.hash.slice(1).split("?"), [first, second] = place.split("/").map(decodeURIComponent);
    if (first === "discord" || first === "phoenix") tab = first;
    group = second && GROUPS[second] ? second : "";
    $("#search").value = new URLSearchParams(query).get("q") ?? $("#search").value;
}

function writeAddress() {
    const q = $("#search").value.trim();
    history.replaceState(null, "", `#${tab}${group ? `/${encodeURIComponent(group)}` : ""}${q ? `?q=${encodeURIComponent(q)}` : ""}`);
}

function commandList(commands) {
    if (!commands?.length) return null;
    return el("details", {}, el("summary", { textContent: say(commands.length === 1 ? "1 command" : `${commands.length} commands`, commands.length === 1 ? "أمر واحد" : commands.length === 2 ? "أمرين" : `${commands.length} أوامر`) }),
        el("dl", {}, ...commands.flatMap(({ name, options, description, ar }) => [el("dt", {}, el("code", { textContent: `.${name}${options ? ` ${options}` : ""}` })), text("dd", description, ar)])));
}

function card(plugin) {
    const isPhoenix = tab === "phoenix", from = [say(`By ${plugin.authors.join(", ")}`, `عمل ${plugin.authors.join("، ")}`)];
    if (isPhoenix && plugin.settings) from.push(say(plugin.settings === 1 ? "1 setting" : `${plugin.settings} settings`, plugin.settings === 1 ? "إعداد واحد" : plugin.settings === 2 ? "إعدادين" : `${plugin.settings} إعدادات`));
    const other = !isPhoenix && plugin.phoenix && el("a", { href: `#phoenix?q=${encodeURIComponent(plugin.name)}`, textContent: say("Also on Phoenix", "موجودة على Phoenix كمان") });
    const source = !isPhoenix && el("a", { href: REPO + plugin.source, textContent: say("Source", "الكود") });
    return el("li", { className: "plugin" }, el("h2", { textContent: plugin.name, dir: "ltr" }), text("p", plugin.description, plugin.ar),
        plugin.automatic && text("p", `Acts on its own: ${plugin.automatic.en}`, `بتشتغل لوحدها: ${plugin.automatic.ar}`, { className: "acts" }),
        commandList(plugin.commands),
        el("p", { className: "from" }, el("bdi", { textContent: from.join(isArabic() ? "، " : ", ") }), plugin.arabic ? say(", from Vencord Arabic", "، من فينكورد العرب") : "",
            ...[other, source].filter(Boolean).flatMap(link => [document.createTextNode("  "), link])));
}

function render() {
    if (!data) return;
    const all = data[tab], words = $("#search").value.toLowerCase().split(/\s+/).filter(Boolean), counts = new Map();
    for (const plugin of all) for (const name of groupsOf(plugin)) counts.set(name, (counts.get(name) ?? 0) + 1);
    if (group && !counts.has(group)) group = "";
    for (const link of document.querySelectorAll(".tabs a, .top nav a[href*=plugins]")) link.hash === `#${tab}` ? link.setAttribute("aria-current", "page") : link.removeAttribute("aria-current");

    const first = ["Vencord Arabic", "On Phoenix too"], order = tab === "phoenix" ? [...data.groups, "Vencord Arabic"]
        : [...first, ...[...counts.keys()].filter(name => !first.includes(name)).sort((a, b) => counts.get(b) - counts.get(a))];
    $("#groups").replaceChildren(...["", ...order].map(name => {
        const button = el("button", { type: "button", textContent: name ? `${say(name, GROUPS[name] ?? name)} ${counts.get(name)}` : say("All", "الكل") });
        button.setAttribute("aria-pressed", String(name === group));
        button.addEventListener("click", () => { group = name; writeAddress(); render(); document.querySelector("#groups [aria-pressed=true]")?.focus(); });
        return button;
    }));

    const shown = all.filter(plugin => {
        const searched = [plugin.name, plugin.description, plugin.ar, ...plugin.authors, ...(plugin.commands ?? []).flatMap(c => [`.${c.name}`, c.description, c.ar])].join(" ").toLowerCase();
        return (!group || groupsOf(plugin).includes(group)) && words.every(word => searched.includes(word));
    });
    $("#list").replaceChildren(...shown.map(card));
    $("#found").textContent = shown.length === all.length ? say(`${all.length} plugins`, `${all.length} إضافة`) : say(`${shown.length} of ${all.length} plugins`, `${shown.length} من ${all.length} إضافة`);
    $("#nothing").hidden = shown.length > 0;
    $("#about-phoenix").hidden = tab !== "phoenix";
    $("#about-discord").hidden = tab !== "discord";
    $("#missing").hidden = tab !== "phoenix";
    $("#reasons").replaceChildren(...data.reasons.flatMap(({ why, ar, names }) => [text("h3", why, ar), el("p", { textContent: names.join(", "), dir: "ltr" })]));
}

$("#search").addEventListener("input", () => { writeAddress(); render(); });
$("#clear").addEventListener("click", () => { $("#search").value = ""; group = ""; writeAddress(); render(); $("#search").focus(); });
addEventListener("hashchange", () => { $("#search").value = ""; readAddress(); render(); });
addEventListener("language", render);

readAddress();
fetch("plugins.json").then(response => response.ok ? response.json() : Promise.reject(response.status)).then(json => { data = json; render(); }).catch(() => {
    $("#list").replaceChildren();
    $("#failed").hidden = false;
});
