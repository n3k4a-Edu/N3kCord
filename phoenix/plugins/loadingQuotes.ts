/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { escapeText, perAccount } from "./_shared.ts";
import { lineAtBottom } from "./shared/overlay.ts";

/** Without an account Phoenix shows its sign-in screen instead, and READY does not come. */
const MAX_MS = 20_000;
const FADE_MS = 600;

const PRESET_QUOTES = [
    "Explode",
    "Read if cute",
    "Have a nice day!",
    "Starting Lightcord...",
    "Loading 0BDFDB.plugin.js...",
    "Installing BetterDiscord...",
    "h",
    "shhhhh did you know that you're my favourite user? But don't tell the others!!",
    "Today's video is sponsored by Raid Shadow Legends, one of the biggest mobile role-playing games of 2019 and it's totally free!",
    "Never gonna give you up, Never gonna let you down",
    "( ͡° ͜ʖ ͡°)",
    "(ﾉ◕ヮ◕)ﾉ*:･ﾟ✧",
    "You look so pretty today!",
    "Thinking of a funny quote...",
    "3.141592653589793",
    "meow",
    "Welcome, friend",
    "If you, or someone you love, has Ligma, please see the Ligma health line at https://bit.ly/ligma_hotline",
    "Trans Rights",
    "I’d just like to interject for a moment. What you’re refering to as Linux, is in fact, GNU/Linux, or as I’ve recently taken to calling it, GNU plus Linux.",
    "You're doing good today!",
    "Don't worry, it's nothing 9 cups of coffee couldn't solve!",
    "�(repeat like 30 times)",
    "a light amount of tomfoolery is okay",
    "do you love?",
    "horror",
    "so eepy",
    "So without further ado, let's just jump right into it!",
    "Dying is absolutely safe",
    "hey you! you're cute :))",
    "heya ~",
    "<:trolley:997086295010594867>",
    "Time is gone, space is insane. Here it comes, here again.",
    "sometimes it's okay to just guhhhhhhhhhhhhhh",
    "Welcome to nginx!"
];
const NO_QUOTES = "Did you really disable all loading quotes? What a buffoon you are...";

/** The engine starts anew each time Phoenix is opened. Later connections of the same Phoenix have no loading screen. */
const started = new WeakSet<object>();
const accounts = perAccount(() => ({ quote: "" }));

const picture = (quote: string, css = "") => lineAtBottom(escapeText(quote), `.line { font-size: 15px; line-height: 24px; white-space: normal; text-align: center; } ${css}`);

export default definePhoenixPlugin({
    name: "LoadingQuotes",
    description: "Shows a random quote at the bottom of the window while Discord loads. Discord's own loading text cannot be replaced, so you can see both, and Discord's preset and event quotes are not among these",
    authors: ["n3k4a-Edu", "Ven", "KraXen72", "UlyssesZhan"],
    vencord: "LoadingQuotes",
    settings: {
        enablePluginPresetQuotes: {
            type: "boolean",
            description: "Enable the quotes preset by this plugin",
            default: true
        },
        additionalQuotes: {
            type: "string",
            description: "Additional custom quotes to possibly appear, separated by the below delimiter",
            default: ""
        },
        additionalQuotesDelimiter: {
            type: "string",
            description: "Delimiter for additional quotes",
            default: "|"
        }
    },
    dispatches: ["READY"],

    start(context) {
        const { selfId, engine, overlay, settings: { enablePluginPresetQuotes, additionalQuotes, additionalQuotesDelimiter } } = context;
        if (started.has(engine.about)) return;
        started.add(engine.about);
        // Switched on later
        if (selfId !== null) return;
        const quotes = [...enablePluginPresetQuotes ? PRESET_QUOTES : [], ...additionalQuotes.split(additionalQuotesDelimiter).filter(quote => quote.trim())];
        const quote = quotes[Math.floor(Math.random() * quotes.length)] ?? NO_QUOTES;
        accounts(context).quote = quote;
        overlay.show({ id: "quote", place: "window", image: picture(quote) });
        context.after(MAX_MS, () => {
            accounts(context).quote = "";
            overlay.hide("quote");
        });
    },

    stop: context => context.overlay.hide("quote"),

    onDispatch(_frame, context) {
        const account = accounts(context);
        if (!account.quote) return;
        context.overlay.show({ id: "quote", place: "window", image: picture(account.quote, `.line { animation: fade ${FADE_MS}ms forwards; } @keyframes fade { to { opacity: 0; } }`) });
        account.quote = "";
        context.after(FADE_MS, () => context.overlay.hide("quote"));
    }
});
