/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

const $ = selector => document.querySelector(selector);
const STATUSES = ["PASS", "PARTIAL", "FAIL", "BLOCKED", "NOT APPLICABLE", "NOT TESTED"];
const MEANING = {
    PASS: "The plugin's feature was seen working in Discord.",
    PARTIAL: "Part of the feature was seen working.",
    FAIL: "The test found a problem, twice.",
    BLOCKED: "It loads and its patches fit. Its feature has not been checked yet, because that needs a signed-in account.",
    "NOT APPLICABLE": "The plugin is made for another version of Vencord, such as the browser one.",
    "NOT TESTED": "Nobody has tested it yet."
};
/** Official Vencord plugins that a person should know this about before turning them on. */
const NOTES = {
    ...Object.fromEntries(["WhoReacted", "MessageLinkEmbeds", "ImplicitRelationships"].map(id => [id, "Asks Discord by itself"])),
    ...Object.fromEntries(["FakeNitro", "PermissionFreeWill", "ShowHiddenChannels", "SpotifyCrack"].map(id => [id, "Gets around a limit of Discord"]))
};
const COMES_FROM = { vencord: "Official Vencord", arabic: "Vencord Arabic, github.com/viciouscal/Vencord", fork: "N3kCord" };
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
        if (message) say(typeof message === "function" ? message() : message);
    } catch (e) {
        await refresh().catch(() => { });
        say(e.message, true);
    }
    button.disabled = false;
    renderControls();
}

/** Adds what became of the extension, which the same work also updates. */
const andExtension = message => () => !state.browser.version ? message
    : state.browser.problem ? `${message} The browser extension could not be updated and stays as it was. Choose Prepare it again on the Home page to see why.`
        : `${message} The browser extension is updated too: press its reload arrow, or restart the browser.`;

const action = (selector, work) => $(selector).addEventListener("click", e => perform(e.currentTarget, work));
const result = p => p.classicResult;
// The others are for browsers, Vesktop or development builds
const isInBuild = p => ["all", "desktop", "discordDesktop"].includes(p.target) && (p.origin !== "arabic" || state.edition === "arabic");
const statusText = status => el("span", { className: status.split(" ")[0], textContent: status, title: MEANING[status] });

function facts(list, entries) {
    list.replaceChildren(...Object.entries(entries).filter(([, v]) => v).flatMap(([k, v]) => [el("dt", { textContent: k }), el("dd", {}, v)]));
}

function shown() {
    const text = $("#search").value.trim().toLowerCase(), status = $("#status").value, enabled = $("#enabled").value;
    const testing = document.body.classList.contains("tests");
    return state.plugins.filter(p => (testing || isInBuild(p)) && (p.id.toLowerCase().includes(text) || p.description.toLowerCase().includes(text))
        && (!status || result(p).status === status) && (!enabled || p.enabled === (enabled === "on")));
}

function counts(of) {
    return STATUSES.map(s => el("div", {}, el("b", { textContent: state.plugins.filter(p => of(p).status === s).length }), statusText(s)));
}

function renderControls() {
    if (!state) return;
    const { phoenix } = state, classic = chosenClassic();
    for (const bar of document.querySelectorAll("[data-client]")) bar.hidden = !bar.dataset.client.split(" ").includes(["phoenix", "browser"].includes(chosen()) ? chosen() : "classic");
    $("#client-note").textContent = chosen() === "phoenix" ? "Preview. N3kCord's own engine runs plugins there while this app is open."
        : chosen() === "browser" ? "For Chrome, Edge, Brave and Opera. Firefox only keeps extensions that Mozilla signed, so it is not supported yet. The choice above is also the one for the Discord app."
        : classic.injection.kind === "ours" && classic.restoresOther ? "Uninstalling brings your previous mod back." : "";
    const running = state.run?.exitCode === null, ours = classic.injection.kind === "ours";
    $("#test-selected").disabled = running || !selected.size;
    $("#test-selected").textContent = selected.size ? `Test selected (${selected.size})` : "Test selected";
    $("#test-all").disabled = running;
    $("#test-failed").disabled = running || !state.plugins.some(p => p.classicResult.status === "FAIL");
    const edition = state.edition === "arabic" ? "Vencord Arabic" : "Vencord", where = chosen();
    $("#finish").textContent = where === "phoenix" ? "2. Open it" : where === "browser" ? "3. Add it to your browser" : ours ? "3. Open Discord" : "3. Install it";
    $("#choice").textContent = where === "phoenix" ? "" : where === "browser" ? `${edition}, in the browser` : `${edition}, in ${classic.name}`;
    $("#install").hidden = ours;
    $("#install").disabled = !classic.discordVersion || !classic.active;
    $("#uninstall").hidden = !ours;
    $("#open-classic").disabled = !classic.discordVersion;
    $("#open-phoenix").disabled = !phoenix.version || phoenix.running;
    $("#add-custom").disabled = state.building;
    const { version, path } = state.browser;
    $("#prepare-browser span").textContent = version ? "Prepare it again" : "Prepare the extension";
    $("#prepare-browser").disabled = state.building;
    $("#open-browser").hidden = $("#remove-browser").hidden = !version;
    $("#remove-browser").disabled = state.building;
    $("#browser-steps").hidden ||= !version;
    $("#browser-path").textContent = path;
    $("#install span").textContent = state.edition === "arabic" ? "Install Vencord Arabic" : "Install Vencord";
    for (const input of document.querySelectorAll("#editions input")) Object.assign(input, { checked: input.value === state.edition, disabled: state.building });
}

const icon = name => el("i", { className: `icon ${name}` });
const chosen = () => $("#installs input:checked")?.value ?? "classic";
/** The Discord that the buttons are for. */
const chosenClassic = () => state.classics.find(({ id }) => id === chosen()) ?? state.classics[0];

function installRow(value, name, detail, running, status, tone) {
    const input = el("input", { type: "radio", name: "client", value, checked: chosen() === value });
    input.addEventListener("change", renderControls);
    return el("label", { className: "install-row" }, input, el("img", { src: "/assets/discord.png", alt: "", width: 38, height: 38 }),
        el("span", { className: "spacer" }, el("strong", { textContent: name }), running ? el("span", { className: "running", textContent: "Running" }) : "", el("small", { textContent: detail })),
        el("span", { className: `status ${tone}` }, tone === "PASS" ? icon("check_circle") : "", status));
}

function renderHome() {
    const { classics, phoenix, vencord, product } = state;
    $("#meta").replaceChildren(`N3kCord ${product.version} · Built on `, el("a", { href: "https://github.com/Vencord/Vencord", target: "_blank", textContent: "Vencord" }), ` ${vencord.version} at ${vencord.revision?.slice(0, 9)}`);
    const mods = { none: ["Not installed", "NOT"], ours: [`${state.edition === "arabic" ? "Vencord Arabic" : "Vencord"} installed`, "PASS"], other: ["Another mod installed", "BLOCKED"] };
    const native = !phoenix.version ? ["Not on this computer", "NOT"] : ["Preview", "BLOCKED"];
    $("#installs").replaceChildren(
        ...classics.map(({ id, name, discordVersion, running, injection }) => installRow(id, name, discordVersion ? `${id === "classic" ? "The normal Discord app" : "Discord's app for testers"} · ${discordVersion}` : "Not found on this computer", running, ...mods[injection.kind])),
        installRow("browser", "Discord in the browser", `discord.com in Chrome, Edge, Brave or Opera${state.browser.version ? ` · ${state.browser.version}` : ""}`, false, ...state.browser.version ? state.browser.problem ? ["Not updated", "BLOCKED"] : state.browser.edition !== state.edition ? ["Prepare it again", "BLOCKED"] : ["Extension ready", "PASS"] : ["Not prepared", "NOT"]),
        installRow("phoenix", "Discord Phoenix", `Discord's new app, experimental${phoenix.version ? ` · ${phoenix.version}` : ""}`, phoenix.running, ...native));
    const optional = state.plugins.filter(p => !p.required && isInBuild(p));
    $("#home-plugins").replaceChildren(`${optional.filter(p => p.enabled).length} of the ${optional.length} plugins that come with ${state.edition === "arabic" ? "Vencord Arabic" : "Vencord"} are on. `, el("a", { href: "#plugins", textContent: "Choose plugins" }));
}

function onOff(id, enabled) {
    const toggle = el("input", { type: "checkbox", role: "switch", checked: enabled, ariaLabel: `Turn on ${id}` });
    toggle.addEventListener("change", () => perform(toggle, async () => {
        await api("POST", "plugins", { id, enabled: toggle.checked });
        return `${id} is ${toggle.checked ? "on" : "off"} the next time Discord starts.`;
    }));
    return toggle;
}

function renderCustom() {
    $("#custom").replaceChildren(...state.custom.map(p => {
        const remove = el("button", { textContent: "Remove", ariaLabel: `Remove ${p.name}` });
        remove.addEventListener("click", () => perform(remove, async () => {
            if (!confirm(`Remove ${p.name} from this app? The folder you added it from is not touched.`)) return;
            say("Building without it…");
            await api("POST", "custom/remove", { folder: p.folder });
            return andExtension(`Removed ${p.name}. Restart Discord to finish.`);
        }));
        return el("li", {}, el("span", { textContent: p.name }), el("span", { className: "toolbar" }, onOff(p.name, p.enabled), remove));
    }));
}

function settingInput(plugin, setting) {
    const kind = { boolean: "checkbox", number: "number", string: "text" }[setting.type];
    const input = kind ? el("input", { type: setting.secret ? "password" : kind, autocomplete: "off" }) : el("select", {}, ...setting.options.map(o => el("option", { value: o.value, textContent: o.label })));
    if (kind === "checkbox") input.checked = setting.value;
    else input.value = setting.value;
    if (kind === "number") Object.assign(input, { min: setting.min ?? "", max: setting.max ?? "", step: "any" });
    input.addEventListener("change", () => perform(input, async () => {
        await api("POST", "phoenix/set", { name: plugin.name, key: setting.key, value: kind === "checkbox" ? input.checked : kind === "number" ? input.valueAsNumber : input.value });
    }));
    return el("label", { className: "setting" }, input, ` ${setting.description}`);
}

/** Groups of Phoenix plugins that are open while nothing is searched for. */
const openGroups = new Set();

function phoenixRow(p, open) {
    const toggle = el("input", { type: "checkbox", role: "switch", checked: p.enabled, ariaLabel: `Turn on ${p.name} for Phoenix` });
    toggle.addEventListener("change", () => perform(toggle, async () => {
        await api("POST", "phoenix/set", { name: p.name, key: "enabled", value: toggle.checked });
        return `${p.name} is ${toggle.checked ? "on" : "off"} for Phoenix.`;
    }).then(() => {
        // It is another element now
        if (document.activeElement === document.body) [...document.querySelectorAll("#phoenix-plugins [role=switch]")].find(other => other.ariaLabel === toggle.ariaLabel)?.focus();
    }));
    const about = el("span", { className: "spacer" }, el("strong", { textContent: p.name }), el("small", { textContent: p.description }));
    if (p.automatic) about.append(el("small", { textContent: `Acts on its own: ${p.automatic}` }));
    if (p.commands.length) about.append(el("small", { className: "commands" }, ...p.commands.map(command => el("code", { textContent: command }))));
    if (p.settings.length) {
        const details = el("details", { open: open.has(p.name) }, el("summary", { textContent: "Settings" }), ...p.settings.map(s => settingInput(p, s)));
        details.dataset.name = p.name;
        about.append(details);
    }
    const tools = el("span", { className: "toolbar" }, toggle);
    if (p.file) {
        const remove = el("button", { textContent: "Remove", ariaLabel: `Remove ${p.name}` });
        remove.addEventListener("click", () => perform(remove, async () => {
            await api("POST", "phoenix/remove", { file: p.file });
            return `Removed ${p.name}.`;
        }));
        tools.append(remove);
    }
    return el("li", {}, about, tools);
}

function renderPhoenix() {
    // Another element in its place would lose what the person is typing
    if (document.activeElement?.closest("#phoenix-plugins .setting")) return;
    const { groups, plugins } = state.phoenix, enabled = $("#phoenix-enabled").value, words = $("#phoenix-search").value.toLowerCase().split(/\s+/).filter(Boolean);
    const isFiltered = enabled || words.length;
    const shown = plugins.filter(p => {
        const text = [p.name, p.description, p.group, ...p.commands, ...p.settings.map(s => s.description)].join(" ").toLowerCase();
        return words.every(word => text.includes(word)) && (!enabled || p.enabled === (enabled === "on"));
    });
    const open = new Set([...document.querySelectorAll("#phoenix-plugins li details[open]")].map(d => d.dataset.name));
    $("#phoenix-plugins").replaceChildren(...[null, ...groups].flatMap(group => {
        const list = shown.filter(p => p.group === group), all = plugins.filter(p => p.group === group);
        if (!list.length) return [];
        const title = el("summary", {}, el("strong", { className: "spacer", textContent: group ?? "Your own" }), el("small", { textContent: `${all.filter(p => p.enabled).length} of ${all.length} on` }));
        const details = el("details", { className: "group", open: isFiltered || openGroups.has(group) }, title, el("ul", { className: "rows" }, ...list.map(p => phoenixRow(p, open))));
        // Not "toggle", which also comes for groups that a search opened
        title.addEventListener("click", () => { if (!isFiltered) details.open ? openGroups.delete(group) : openGroups.add(group); });
        return [details];
    }));
    $("#phoenix-count").textContent = !shown.length ? "No plugin matches. Try another word, or show all."
        : isFiltered ? `${shown.length} of ${plugins.length} plugins` : `${plugins.length} plugins, ${plugins.filter(p => p.enabled).length} on`;
}

function renderPlugins() {
    const plugins = shown();
    $("[data-page=plugins] tbody").replaceChildren(...plugins.map(p => {
        const box = el("input", { type: "checkbox", checked: selected.has(p.id), ariaLabel: `Select ${p.id} for testing` });
        box.addEventListener("change", () => { box.checked ? selected.add(p.id) : selected.delete(p.id); renderControls(); });
        const name = el("button", { textContent: p.id });
        name.addEventListener("click", () => { current = p.id; renderPlugins(); renderDetail(); });
        const toggle = Object.assign(onOff(p.id, p.enabled), { disabled: p.required, title: p.required ? "Required by Vencord" : "" });
        return el("tr", { className: p.id === current ? "current" : "" },
            el("td", { className: "for-tests" }, box), el("td", {}, name),
            el("td", { className: "for-plugins" }, toggle), el("td", { className: "for-plugins description" }, p.description, NOTES[p.id] ? el("small", { textContent: NOTES[p.id] }) : ""),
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
        "Comes from": COMES_FROM[p.origin], Source: `${p.source} @ ${p.revision}`, "On Phoenix": p.phoenix.classification
    } : {
        "Made by": p.authors.join(", "), "Comes from": COMES_FROM[p.origin], Needs: p.dependencies.join(", "),
        "On Phoenix": p.phoenix.classification,
        Tested: MEANING[r.status]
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
    const { active } = state.classics[0];
    $("#versions").replaceChildren(...state.versions.map(v => row(
        `${v.version} · Vencord ${v.vencordRevision.slice(0, 9)}`, v.version === active ? "Active" : "Use this version", v.version === active,
        async () => { await api("POST", "activate", { version: v.version }); return `Version ${v.version} loads the next time Discord starts.${state.browser.version ? " The browser extension is not changed." : ""}`; })));
    if (!state.versions.length) $("#versions").append(el("li", { textContent: "No build is available yet." }));
    $("#backups").replaceChildren(...state.backups.map(name => row(name, "Restore", false, async () => {
        if (!confirm("Replace your current Vencord settings with this backup? Your current settings are backed up first.")) return;
        const { safety } = await api("POST", "restore", { name });
        return safety ? `Restored. Your previous settings are in ${safety}.` : "Restored.";
    })));
    $("#arabic-track").hidden = state.edition !== "arabic";
    $("#version").textContent = state.product.version;
    $("#revision").textContent = `${state.vencord.version} @ ${state.vencord.revision?.slice(0, 9)}`;
}

async function refresh() {
    state = await api("GET", "state");
    renderHome();
    renderCustom();
    renderPhoenix();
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
    if (state.run?.exitCode === null || state.building) polling = setTimeout(() => refresh().catch(e => say(e.message, true)), 2000);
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
}

action("#install", async () => {
    const { id, injection } = chosenClassic();
    if (injection.kind === "other" && !confirm("Discord already uses a client mod. Replace it with N3kCord? Uninstalling brings it back.")) return;
    await api("POST", "classic/install", { id });
    return "Installed. Open Discord to use it.";
});
for (const input of document.querySelectorAll("#editions input")) input.addEventListener("change", () => perform(input, async () => {
    say("Preparing it. With your own plugins this can take up to a minute…");
    await api("POST", "edition", { edition: input.value });
    const name = input.value === "arabic" ? "Vencord Arabic" : "Vencord";
    const installed = state.classics.some(({ injection }) => injection.kind === "ours");
    return andExtension(installed || state.browser.version ? `Changed to ${name}.${installed ? " Open Discord to use it." : ""}` : `${name} is selected. Now ${chosen() === "browser" ? "prepare the extension" : "choose Install"}.`);
}));
action("#uninstall", async () => { await api("POST", "classic/uninstall", { id: chosenClassic().id }); return "Uninstalled. Your settings were kept."; });
action("#open-classic", async () => { await api("POST", "classic/open", { id: chosenClassic().id }); return "Discord is starting."; });
action("#prepare-browser", async () => {
    say("Building the extension. This can take up to a minute…");
    const { version } = state.browser;
    await api("POST", "browser/prepare");
    $("#browser-steps").hidden = false;
    if (!version) $("#browser-steps").scrollIntoView({ block: "end" });
    return version ? "It is ready. Press the reload arrow on the extension, or restart the browser." : "It is ready. Follow the steps below to add it to your browser.";
});
action("#open-browser", async () => { await api("POST", "browser/open"); });
action("#copy-browser", async () => {
    getSelection().selectAllChildren($("#browser-path"));
    if (!document.execCommand("copy")) throw new Error("It could not be copied. Select it and press Ctrl+C.");
    return "Copied. Paste it into the Folder field of the window that Load unpacked opens.";
});
action("#remove-browser", async () => {
    if (!confirm("Remove the extension from your browser first. Then continue here to delete its folder.")) return;
    await api("POST", "browser/remove");
    return "Its folder was deleted.";
});
action("#open-phoenix", async () => {
    if (!confirm("Open Discord Phoenix with N3kCord? This is a preview. Phoenix's traffic passes through this app on your computer, which Discord could notice, and client mods are against its Terms of Service. Do not use an account you cannot afford to lose.")) return;
    await api("POST", "phoenix/open");
    return "Phoenix is starting. Keep N3kCord running while you use it.";
});
action("#copy-phoenix", async () => {
    const { names, left } = await api("POST", "phoenix/copy");
    if (!names.length && !left.length) return "There is nothing more to turn on.";
    return [names.length && `Turned on ${names.join(", ")}.`, left.length && `Not turned on, because they act on their own: ${left.join(", ")}. Look at their settings first.`].filter(Boolean).join(" ");
});
action("#add-custom", async () => {
    if (!confirm("Only add plugins from people you trust. A plugin can do anything on this computer and act as your Discord account.")) return;
    say("Building Vencord with your plugins. The first time can take up to a minute…");
    const { added, phoenix } = await api("POST", "custom/add");
    if (phoenix.length) say(`Added ${phoenix.join(", ")} for Phoenix. Turn them on in the Phoenix page.`);
    if (!added.length) return phoenix.length ? $("#message").textContent : "";
    return andExtension(`Added ${added.length === 1 ? added[0] : `${added.length} plugins`}. Quit Discord, turn on the ones you want, then ${state.classics.some(({ injection }) => injection.kind === "ours") ? "open it again" : "choose Install"}.`);
});
action("#refresh", async () => { });
action("#check", async () => {
    const { vencord, arabic, app } = await api("GET", "updates");
    const updateButton = (label, work) => {
        const button = el("button", { className: "primary", textContent: label });
        button.addEventListener("click", () => perform(button, work));
        return button;
    };
    $("#vencord-updates").replaceChildren(...vencord.count ? [
        el("p", { textContent: `${vencord.count} new ${vencord.count === 1 ? "change" : "changes"} from the Vencord team:` }), el("pre", { textContent: vencord.commits.join("\n") }),
        updateButton("Update Vencord", async () => {
            say("Downloading the official source and building it with your plugins…");
            const { version } = await api("POST", "update/vencord");
            $("#vencord-updates").replaceChildren();
            return andExtension(`Vencord is up to date (${version}). Restart Discord to use it.`);
        })
    ] : [el("p", { textContent: "You have the latest official Vencord." })]);
    if (arabic?.error) $("#arabic-updates").replaceChildren(el("p", { textContent: `Its repository could not be checked: ${arabic.error}` }));
    else if (arabic) {
        const news = [arabic.changed.length && `Changed there: ${arabic.changed.join(", ")}.`, arabic.added.length && `New there: ${arabic.added.join(", ")}.`].filter(Boolean).join(" ");
        $("#arabic-updates").replaceChildren(
            ...arabic.hasText ? [el("p", { textContent: "There is new Arabic text." }), updateButton("Update the Arabic text", async () => {
                say("Downloading the Arabic text and building Vencord with it…");
                const { version } = await api("POST", "update/arabic");
                $("#arabic-updates").replaceChildren();
                return andExtension(`The Arabic text is up to date (${version}). Restart Discord to use it.`);
            })] : [el("p", { textContent: "You have the latest Arabic text." })],
            ...news ? [el("p", { textContent: `${news} Code like this comes with a new N3kCord, after it was read.` })] : []);
    }
    $("#app-updates").replaceChildren(...!app.release ? [el("p", { textContent: "No release has been published yet." })]
        : !app.release.isNew ? [el("p", { textContent: `You have the latest version, ${app.current}.` })]
            : [el("pre", { textContent: app.release.notes || "No release notes." }), updateButton(`Update N3kCord to ${app.release.tag}`, async () => {
                say("Downloading…");
                const { tag } = await api("POST", "update/app");
                return `The download matched its checksum. Finish the setup of ${tag} in its window.`;
            })]);
});
action("#report", async () => {
    $("#report-text").value = (await api("GET", "report")).text;
    $("#report-result").hidden = false;
    $("#report-text").focus();
});
action("#copy-report", async () => {
    // The newer way asks for a permission, and this window gives none
    $("#report-text").select();
    if (!document.execCommand("copy")) throw new Error("It could not be copied. Select the text and press Ctrl+C.");
    return "Copied. Paste it into the Report field on GitHub.";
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
for (const id of ["#phoenix-search", "#phoenix-enabled"]) $(id).addEventListener("input", renderPhoenix);
for (const id of ["#search", "#status", "#enabled"]) $(id).addEventListener("input", () => { renderPlugins(); renderDetail(); });
facts($("#legend"), Object.fromEntries(STATUSES.map(s => [s, MEANING[s]])));
$("#status").append(...STATUSES.map(s => el("option", { value: s, textContent: s })));
addEventListener("hashchange", () => { say(""); showPage().catch(e => say(e.message, true)); });
// Shows changes made elsewhere, such as Discord being closed.
addEventListener("focus", () => refresh().catch(() => { }));

refresh().then(showPage).catch(e => say(e.message, true));
