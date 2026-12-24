/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

const $ = selector => document.querySelector(selector);
const STATUSES = ["PASS", "PARTIAL", "FAIL", "BLOCKED", "NOT APPLICABLE", "NOT TESTED"];
const MEANING = {
    PASS: "The plugin's feature was seen working in Discord.",
    PARTIAL: "Part of the feature was seen working.",
    FAIL: "The test found a problem, twice.",
    BLOCKED: "It loads without problems, but checking the feature needs a signed-in account. This does not mean it is broken.",
    "NOT APPLICABLE": "The plugin is made for another version of Vencord, such as the browser one.",
    "NOT TESTED": "Nobody has tested it yet."
};
const PAGES = ["home", "plugins", "tests", "phoenix", "updates", "backups", "logs", "about"];

// The launch link carries the token in its fragment, which browsers never send to a server.
const fragment = location.hash.slice(1);
if (/^[0-9a-f]{48}$/.test(fragment)) {
    sessionStorage.setItem("token", fragment);
    history.replaceState(null, "", "#home");
}

let state;
let current;
let polling;
const selected = new Set();

function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
}

function say(text, error = false) {
    $("#message").textContent = text;
    $("#message").className = error ? "error" : "";
}

async function api(method, path, body) {
    const res = await fetch(`/api/${path}`, { method, headers: { "x-manager-token": sessionStorage.getItem("token") ?? "" }, body: body && JSON.stringify(body) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    return data;
}

/** Runs a button's work with the button disabled, then reloads the state and reports the outcome. */
async function perform(button, work) {
    button.disabled = true;
    say("");
    try {
        const message = await work();
        await refresh();
        if (message) say(message);
    } catch (e) {
        await refresh().catch(() => { });
        say(e.message, true);
    }
    button.disabled = false;
    renderControls();
}

const action = (selector, work) => $(selector).addEventListener("click", e => perform(e.currentTarget, work));
const result = p => p[`${$("#client").value}Result`];
const statusText = status => el("span", { className: status.split(" ")[0], textContent: status, title: MEANING[status] });

function facts(list, entries) {
    list.replaceChildren(...Object.entries(entries).filter(([, v]) => v).flatMap(([k, v]) => [el("dt", { textContent: k }), el("dd", {}, v)]));
}

function shown() {
    const text = $("#search").value.trim().toLowerCase(), status = $("#status").value, enabled = $("#enabled").value;
    return state.plugins.filter(p => (p.id.toLowerCase().includes(text) || p.description.toLowerCase().includes(text))
        && (!status || result(p).status === status) && (!enabled || p.enabled === (enabled === "on")));
}

function counts(of) {
    return STATUSES.map(s => el("div", {}, el("b", { textContent: state.plugins.filter(p => of(p).status === s).length }), statusText(s)));
}

function renderControls() {
    if (!state) return;
    const { classic, phoenix } = state, running = state.run?.exitCode === null, ours = classic.injection.kind === "ours";
    $("#test-selected").disabled = running || !selected.size;
    $("#test-selected").textContent = selected.size ? `Test selected (${selected.size})` : "Test selected";
    $("#test-all").disabled = running;
    $("#test-failed").disabled = running || !state.plugins.some(p => p.classicResult.status === "FAIL");
    $("#install").hidden = ours;
    $("#install").disabled = !classic.discordVersion || !classic.active;
    $("#uninstall").hidden = !ours;
    $("#open-classic").disabled = !classic.discordVersion;
    $("#open-phoenix").hidden = !phoenix.phoecord;
    $("#open-phoenix").disabled = !phoenix.version;
    $("#get-phoecord").hidden = !!phoenix.phoecord;
    $("#import").disabled = !phoenix.phoecord;
}

function renderHome() {
    const { classic, phoenix } = state;
    const mod = { none: "Not installed", ours: `Vencord ${classic.active}`, other: `Vencord or another mod (${classic.injection.path})` }[classic.injection.kind];
    facts($("#classic"), {
        Version: classic.discordVersion ?? "Not installed", "Based on": `Official Vencord ${state.product.vencordVersion}`, "Client mod": mod, Discord: classic.running ? "Running" : "Closed",
        "On uninstall": classic.injection.kind === "ours" && (classic.restoresOther ? "Your previous mod comes back" : "Discord goes back to normal")
    });
    facts($("#phoenix-status"), {
        Version: phoenix.version ?? "Not installed", "Based on": "PhoeCord, because Vencord cannot run on Phoenix", PhoeCord: phoenix.phoecord ? `Installed ${phoenix.phoecord.version ?? ""}` : "Not installed"
    });
    const on = state.plugins.filter(p => p.enabled && !p.required).length;
    $("#home-plugins").replaceChildren(`${on} of ${state.plugins.length} plugins are on. `, el("a", { href: "#plugins", textContent: "Choose plugins" }));
}

function renderPlugins() {
    const plugins = shown();
    $("[data-page=plugins] tbody").replaceChildren(...plugins.map(p => {
        const box = el("input", { type: "checkbox", checked: selected.has(p.id), ariaLabel: `Select ${p.id} for testing` });
        box.addEventListener("change", () => { box.checked ? selected.add(p.id) : selected.delete(p.id); renderControls(); });
        const name = el("button", { textContent: p.id });
        name.addEventListener("click", () => { current = p.id; renderPlugins(); renderDetail(); });
        const toggle = el("input", { type: "checkbox", role: "switch", checked: p.enabled, disabled: p.required, ariaLabel: `Turn on ${p.id}`, title: p.required ? "Required by Vencord" : "" });
        toggle.addEventListener("change", () => perform(toggle, async () => {
            await api("POST", "plugins", { id: p.id, enabled: toggle.checked });
            return `${p.id} is ${toggle.checked ? "on" : "off"} the next time Discord starts.`;
        }));
        return el("tr", { className: p.id === current ? "current" : "" },
            el("td", { className: "for-tests" }, box), el("td", {}, name),
            el("td", { className: "for-plugins" }, toggle), el("td", { className: "for-plugins description", textContent: p.description }),
            el("td", { className: "for-tests" }, statusText(result(p).status)), el("td", { className: "for-tests", textContent: p.phoenix.classification }));
    }));
    $("#select-all").checked = plugins.length > 0 && plugins.every(p => selected.has(p.id));
    $("#counts").replaceChildren(el("div", {}, el("b", { textContent: state.plugins.length }), "plugins"), ...counts(result));
}

function renderDetail() {
    const p = state.plugins.find(x => x.id === current);
    if (!p) return;
    const r = result(p), list = el("dl"), testing = document.body.classList.contains("tests");
    facts(list, testing ? {
        Status: statusText(r.status), Reason: r.reason, Tested: r.testedAt && new Date(r.testedAt).toLocaleString(), "Discord version": r.clientVersion,
        Patches: r.load && `${r.load.patches}, ${r.load.unmatchedPatches.length} unmatched`, Errors: r.load?.unexpectedErrors.join("\n"),
        "Comes from": p.origin === "vencord" ? "Official Vencord" : "This fork", Source: `${p.source} @ ${p.revision}`, "Phoenix port": `${p.phoenix.classification} (${p.phoenix.evidence})`
    } : {
        "Made by": p.authors.join(", "), "Comes from": p.origin === "vencord" ? "Official Vencord" : "This fork", Needs: p.dependencies.join(", "),
        "On Phoenix": { Ported: "Available in PhoeCord", Native: "Built in", Partial: "Partly available in PhoeCord" }[p.phoenix.classification] ?? "Not available",
        Tested: `${r.status}. ${MEANING[r.status]}`
    });
    $("#detail").replaceChildren(el("h2", { textContent: p.id }), el("p", { textContent: p.description }), list);
    if (testing && r.screenshot) $("#detail").append(el("img", { src: `/${r.screenshot}`, alt: `Discord Classic while testing ${p.id}`, onerror() { this.remove(); } }));
}

function row(text, label, disabled, work) {
    const button = el("button", { textContent: label, disabled });
    button.addEventListener("click", () => perform(button, work));
    return el("li", {}, text, button);
}

function renderLists() {
    const { active } = state.classic;
    $("#versions").replaceChildren(...state.versions.map(v => row(
        `${v.version} · Vencord ${v.vencordRevision.slice(0, 9)}`, v.version === active ? "Active" : "Use this version", v.version === active,
        async () => { await api("POST", "activate", { version: v.version }); return `Version ${v.version} loads the next time Discord starts.`; })));
    if (!state.versions.length) $("#versions").append(el("li", { textContent: "No build is available yet." }));
    $("#backups").replaceChildren(...state.backups.map(name => row(name, "Restore", false, async () => {
        if (!confirm("Replace your current Vencord settings with this backup? Your current settings are backed up first.")) return;
        return `Restored. Your previous settings are in ${(await api("POST", "restore", { name })).safety}.`;
    })));
    $("#version").textContent = state.product.version;
    $("#revision").textContent = `${state.product.vencordVersion} @ ${state.product.vencordRevision.slice(0, 9)}`;
}

async function refresh() {
    state = await api("GET", "state");
    renderHome();
    renderPlugins();
    renderDetail();
    renderLists();
    renderControls();
    $("#run").hidden = !state.run;
    if (state.run) {
        const { label, output, exitCode } = state.run;
        $("#run summary").textContent = exitCode === null ? `Testing: ${label.slice(0, 80)}` : `Last test run ${exitCode === 0 ? "finished" : `ended with code ${exitCode}`}`;
        $("#run pre").textContent = output || "No output yet";
    }
    clearTimeout(polling);
    if (state.run?.exitCode === null) polling = setTimeout(() => refresh().catch(e => say(e.message, true)), 2000);
}

async function showPage() {
    const page = PAGES.includes(location.hash.slice(1)) ? location.hash.slice(1) : "home";
    for (const section of document.querySelectorAll("[data-page]")) section.hidden = section.dataset.page !== (page === "tests" ? "plugins" : page);
    document.body.classList.toggle("tests", page === "tests");
    for (const link of document.querySelectorAll("nav a")) link.hash === `#${page}` ? link.setAttribute("aria-current", "page") : link.removeAttribute("aria-current");
    if (page === "plugins" || page === "tests") {
        $("#status").value = "";
        renderPlugins();
        renderDetail();
    }
    if (page === "logs") $("#log").textContent = (await api("GET", "logs")).text || "Nothing has happened yet.";
    if (page !== "phoenix") return;
    const rows = await api("GET", "migration");
    $("#migration").replaceChildren(rows?.length
        ? el("table", {}, el("tbody", {}, ...rows.map(r => el("tr", {}, el("td", { textContent: r.id }), el("td", { textContent: r.phoenix })))))
        : el("p", { textContent: rows ? "No plugins are turned on." : "No Vencord settings were found on this computer." }));
}

action("#install", async () => {
    if (state.classic.injection.kind === "other" && !confirm("Discord already uses a client mod. Replace it with this Vencord build? Uninstalling brings it back.")) return;
    await api("POST", "classic/install");
    return "Installed. Open Discord to use it.";
});
action("#uninstall", async () => { await api("POST", "classic/uninstall"); return "Uninstalled. Your settings were kept."; });
action("#open-classic", async () => { await api("POST", "classic/open"); return "Discord is starting."; });
action("#open-phoenix", async () => { await api("POST", "phoenix/open"); return "Phoenix is starting with PhoeCord."; });
action("#get-phoecord", async () => {
    const { tag, name, size } = await api("GET", "phoecord");
    if (!confirm(`Download PhoeCord ${tag} from its GitHub releases (${name}, ${Math.round(size / 1e6)} MB) and open its installer? It is a separate project, and its setup may ask you to trust a certificate on this computer.`)) return;
    say("Downloading PhoeCord…");
    await api("POST", "phoenix/install");
    return "The download matched its checksum. Finish the setup in the PhoeCord window.";
});
action("#import", async () => {
    const { output } = await api("POST", "phoenix/import");
    $("#import-output").textContent = output;
    $("#import-output").hidden = false;
});
action("#check", async () => {
    const { upstream, phoecord, release } = await api("GET", "updates"), parts = [];
    if (!release) parts.push(el("p", { textContent: "This fork has not published any releases yet, so there is nothing to download." }));
    else if (!release.isNew) parts.push(el("p", { textContent: `${release.tag} is the latest version, and you have it.` }));
    else {
        const button = el("button", { className: "primary", textContent: `Update to ${release.tag}` });
        button.addEventListener("click", () => perform(button, async () => { $("#updates").replaceChildren(); return `Updated to ${(await api("POST", "update")).version}. Restart Discord to use it.`; }));
        parts.push(el("pre", { textContent: release.notes || "No release notes." }), button);
    }
    parts.push(el("p", { textContent: upstream.count ? `Official Vencord has ${upstream.count} newer changes. They arrive here with the next release.` : "This build has every official Vencord change." }));
    if (upstream.count) parts.push(el("pre", { textContent: upstream.commits.join("\n") }));
    $("#updates").replaceChildren(...parts);
    const text = !phoecord.installed ? `PhoeCord ${phoecord.latest} is available. Get it from Home.`
        : phoecord.installed === phoecord.latest ? `PhoeCord ${phoecord.installed} is up to date.` : `PhoeCord ${phoecord.latest} is available. You have ${phoecord.installed}. PhoeCord updates itself when you open it.`;
    $("#phoenix-updates").replaceChildren(el("p", { textContent: text }));
});
action("#backup", async () => `Backed up to ${(await api("POST", "backup")).name}.`);
action("#test-selected", async () => { await api("POST", "test", { plugins: [...selected] }); });
action("#test-failed", async () => { await api("POST", "test", { plugins: "failed" }); });
action("#test-all", async () => { await api("POST", "test", { plugins: "all" }); });
$("#export").addEventListener("click", () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(state.plugins, null, 2)], { type: "application/json" }));
    el("a", { href: url, download: "vencord-test-results.json" }).click();
    URL.revokeObjectURL(url);
});
$("#select-all").addEventListener("change", e => { for (const p of shown()) e.target.checked ? selected.add(p.id) : selected.delete(p.id); renderPlugins(); renderControls(); });
for (const id of ["#search", "#client", "#status", "#enabled"]) $(id).addEventListener("input", () => { renderPlugins(); renderDetail(); });
facts($("#legend"), Object.fromEntries(STATUSES.map(s => [s, MEANING[s]])));
$("#status").append(...STATUSES.map(s => el("option", { value: s, textContent: s })));
addEventListener("hashchange", () => { say(""); showPage().catch(e => say(e.message, true)); });
// Shows changes made elsewhere, such as Discord being closed.
addEventListener("focus", () => refresh().catch(() => { }));

refresh().then(showPage).catch(e => say(e.message, true));
