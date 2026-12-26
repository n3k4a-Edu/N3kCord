/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { escapeText } from "./_shared.ts";
import { highlight, type Highlighted, themeUrl } from "./shared/highlight.ts";
import { loadMessage, NOT_LOADED, withForwards } from "./shared/messages.ts";
import { closePages, showPage } from "./shared/pages.ts";

const THEMES = [
    "dark-plus", "andromeeda", "aurora-x", "ayu-dark", "catppuccin-latte", "catppuccin-frappe", "catppuccin-macchiato", "catppuccin-mocha", "dracula-soft", "dracula", "everforest-dark",
    "everforest-light", "github-dark-default", "github-dark-dimmed", "github-dark-high-contrast", "github-dark", "github-light-default", "github-light-high-contrast",
    "github-light", "gruvbox-dark-hard", "gruvbox-dark-medium", "gruvbox-dark-soft", "gruvbox-light-hard", "gruvbox-light-medium", "gruvbox-light-soft", "houston",
    "kanagawa-dragon", "kanagawa-lotus", "kanagawa-wave", "laserwave", "light-plus", "material-theme-darker", "material-theme", "material-theme-lighter", "material-theme-ocean",
    "material-theme-palenight", "min-dark", "min-light", "monokai", "night-owl", "nord", "one-dark-pro", "one-light", "plastic", "poimandres", "red", "rose-pine-dawn", "rose-pine-moon",
    "rose-pine", "slack-dark", "slack-ochin", "snazzy-light", "solarized-dark", "solarized-light", "tokyo-night", "vesper", "vitesse-black", "vitesse-dark", "vitesse-light",
];
const BLOCK = /```(?:([\w+#.-]+)\n)?\n*([^]*?)\n*```/g;
/** The language and text of each code block. In a quote, every line of one begins like the quote. */
const blocksIn = (text: string) => [...text.matchAll(BLOCK)].map(({ 1: language = "", 2: code, index }) =>
    ({ language: language.toLowerCase(), code: /(?:^|\n)> [^\n]*$/.test(text.slice(0, index)) ? code.replace(/^> ?/gm, "").replace(/^\n+|\n+$/g, "") : code }));
const ITALIC = 1, BOLD = 2, UNDERLINE = 4;

/** A theme can be anybody's, so only real colours get into the page. */
const colorOf = (color: string | undefined, fallback: string) => /^#[\da-f]{3,8}$/i.test(color ?? "") ? color! : fallback;

function draw({ language, lines, background, foreground }: Highlighted) {
    const color = colorOf(foreground, "#d4d4d4");
    const rows = lines.map(line => `<span class="line">${line.map(({ content, color: own, fontStyle = 0 }) => {
        const style = [`color:${colorOf(own, color)}`, fontStyle > 0 && fontStyle & ITALIC && "font-style:italic", fontStyle > 0 && fontStyle & BOLD && "font-weight:700", fontStyle > 0 && fontStyle & UNDERLINE && "text-decoration:underline"];
        return `<span style="${style.filter(Boolean).join(";")}">${content.split("\t").map(escapeText).join("\t")}</span>`;
    }).join("")}</span>`).join("\n");
    const name = escapeText(language || "Code");
    return `<section><header><h1>${name}</h1><button class="quiet">Copy</button></header><pre tabindex="0" role="region" aria-label="${name}" style="color:${color};background:${colorOf(background, "#1e1e1e")}"><code>${rows}</code></pre></section>`;
}

const STYLE = `<style>body { height: auto; min-height: 100vh; } section { min-width: 0; } header { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
pre { margin: 0; padding: 12px 0; border-radius: 8px; overflow-x: auto; tab-size: 4; font: 14px/21px Consolas, monospace; } pre:focus-visible { outline: 2px solid #00a8fc; outline-offset: 2px; } code { font: inherit; counter-reset: line; display: inline-block; min-width: 100%; }
.line { padding-right: 16px; } .line::before { counter-increment: line; content: counter(line); display: inline-block; width: 40px; margin-right: 16px; text-align: right; opacity: .6; }</style>`;
const SCRIPT = `
const said = document.querySelector("[role=status]");
for (const section of document.querySelectorAll("section")) {
    const button = section.querySelector("button"), code = section.querySelector("code").textContent;
    button.onclick = async () => {
        const isCopied = await navigator.clipboard.writeText(code).then(() => true, () => false);
        said.textContent = button.textContent = isCopied ? "Copied" : "Not copied";
        setTimeout(() => { button.textContent = "Copy"; said.textContent = ""; }, 2000);
    };
}`;

export default definePhoenixPlugin({
    name: "ShikiCodeblocks",
    description: "Reply to a message with .code to see its code blocks in a small window of Microsoft Edge, with the colors of VS Code, line numbers and a button to copy. Phoenix's own code blocks stay as they are. The themes and languages come from jsDelivr, which does not get the code",
    authors: ["n3k4a-Edu", "Vap"],
    vencord: "ShikiCodeblocks",
    settings: {
        theme: { type: "select", description: "Default themes", default: "dark-plus", options: THEMES.map(value => ({ label: value.replace(/(^|-)(\w)/g, (_, dash, letter) => (dash && " ") + letter.toUpperCase()), value })) },
        customTheme: { type: "string", description: "A link to a custom vscode theme, which begins with https:// and ends with .json", default: "" }
    },
    stop: closePages,

    commands: [{
        name: "code",
        description: "Opens the code blocks of a message in a window, colored like in VS Code",
        needsReply: true,
        async run(_args, context, { channelId, replyTo }) {
            const { theme, customTheme } = context.settings;
            if (customTheme && !(URL.canParse(customTheme) && /^https:\/\/[^?#]+\.json(?:[?#]|$)/.test(customTheme))) return "The link to your custom theme has to begin with https:// and end with .json.";
            const message = await loadMessage(context, channelId, replyTo!);
            if (!message) return NOT_LOADED;
            const blocks = withForwards(message).flatMap(({ content }) => blocksIn(String(content ?? ""))).filter(({ code }) => code);
            if (!blocks.length) return "This message has no code block.";
            let drawn: string[];
            try {
                drawn = (await Promise.all(blocks.map(({ language, code }) => highlight(code, language, customTheme || themeUrl(theme))))).map(draw);
            } catch {
                return "The colors could not be loaded. Check your connection, and your custom theme if you have one.";
            }
            await showPage(context, { title: "Code", media: "'none'", script: SCRIPT, body: `${STYLE}${drawn.join("")}<p role="status" style="position:absolute;clip-path:inset(50%)"></p>` });
            return "The code opens in a window of its own.";
        }
    }]
});
