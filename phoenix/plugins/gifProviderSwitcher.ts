/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin, type RestRequest } from "../engine/types.ts";

/** Long before the engine stops waiting, so that Discord can still answer instead. */
const TIMEOUT_MS = 4000;
const MAX_PAGE_SIZE = 50;

interface Gif { id: string; title: string; url: string; src: string; gif_src: string; width: number; height: number; preview: string; }
interface Category { name: string; src: string; }
interface Provider {
    search(query: string, limit: number, options: Options): Promise<Gif[]>;
    suggest(query: string, options: Options): Promise<string[]>;
    trending(limit: number, options: Options): Promise<Gif[]>;
    categories(options: Options): Promise<Category[]>;
    share(id: string, query: string): Promise<unknown>;
}
/** What the client wants: its language, such as en-US, and the format of the previews. */
interface Options { locale: string; format: string; }

async function load(url: string, params: Record<string, string>): Promise<any> {
    const response = await fetch(`${url}?${new URLSearchParams(params)}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error(`The provider answered ${response.status}`);
    return response.json();
}

// API key is taken from the GBoard app on iOS
const TENOR_KEY = "3Z0688EVWYKH";
const loadTenor = (path: string, params: Record<string, string>, locale = "en-US") =>
    load(`https://api.tenor.com/v1${path}`, { key: TENOR_KEY, locale: locale.replace("-", "_").toLowerCase(), ...params });

async function tenorGifs(path: string, limit: number, { locale, format }: Options, extra: Record<string, string> = {}) {
    const items = new Map<string, any>();
    for (let pos = ""; items.size < limit;) {
        const before = items.size;
        const { next, results } = await loadTenor(path, { ...extra, limit: String(Math.min(limit - items.size, MAX_PAGE_SIZE)), ...pos && { pos } }, locale);
        for (const item of results) items.set(item.id, item);
        if (items.size === before || !next || next === pos) break;
        pos = next;
    }
    return [...items.values()].flatMap(({ id, title, h1_title, itemurl, media: [media] }): Gif[] => {
        // Tenor only has "webp", not "tinywebp"
        const small = media[format] ?? (format.includes("webp") ? media.webp : undefined) ?? media.tinywebm;
        if (!media.gif || !small) return [];
        return [{ id, title: title || h1_title, url: itemurl, gif_src: media.gif.url, src: small.url, width: small.dims[0], height: small.dims[1], preview: small.preview }];
    });
}

const tenor: Provider = {
    search: (q, limit, options) => tenorGifs("/search", limit, options, { q }),
    suggest: async (q, { locale }) => (await loadTenor("/search_suggestions", { q, limit: "5" }, locale)).results ?? [],
    trending: (limit, options) => tenorGifs("/trending", limit, options),
    categories: async ({ locale }) => ((await loadTenor("/categories", { type: "featured" }, locale)).tags ?? []).map((tag: any) => ({ name: tag.searchterm, src: tag.image })),
    share: (id, q) => loadTenor("/registershare", { id, q })
};

// API key is taken from the giphy.com website
const GIPHY_KEY = "Gc7131jiJuvI7IdN0HZ1D7nh0ow5BU6g";
function giphyLanguage(locale: string) {
    const lower = locale.toLowerCase();
    // Giphy accepts two-letter codes, plus zh-CN and zh-TW
    if (lower.startsWith("zh")) return lower.includes("tw") || lower.includes("hant") ? "zh-TW" : "zh-CN";
    return lower.split("-")[0];
}
const loadGiphy = (path: string, params: Record<string, string>, locale: string) =>
    load(`https://api.giphy.com/v1${path}`, { api_key: GIPHY_KEY, lang: giphyLanguage(locale), ...params });

async function giphyGifs(path: string, limit: number, { locale, format }: Options, extra: Record<string, string> = {}) {
    const offsets = Array.from({ length: Math.ceil(limit / MAX_PAGE_SIZE) }, (_, i) => i * MAX_PAGE_SIZE);
    const pages = await Promise.all(offsets.map(offset => loadGiphy(path, { ...extra, limit: String(Math.min(MAX_PAGE_SIZE, limit - offset)), offset: String(offset) }, locale)));
    // The pages overlap when the results shift between the requests
    const items = new Map<string, any>(pages.flatMap(page => page.data ?? []).map(item => [item.id, item]));
    // Giphy has no webm
    const kind = format.includes("webp") ? "webp" : format.includes("gif") ? "url" : "mp4";
    return [...items.values()].flatMap(({ id, title, url, images: { original, fixed_height, fixed_height_still } }): Gif[] => {
        const src = fixed_height?.[kind];
        if (!original?.url || !src) return [];
        return [{ id, title, url, gif_src: original.url, src, width: Number(fixed_height.width), height: Number(fixed_height.height), preview: fixed_height_still?.url ?? original.url }];
    });
}

const giphy: Provider = {
    search: (q, limit, options) => giphyGifs("/gifs/search", limit, options, { q }),
    suggest: async (q, { locale }) => ((await loadGiphy("/gifs/search/tags", { q, limit: "5" }, locale)).data ?? []).map((tag: any) => tag.name),
    trending: (limit, options) => giphyGifs("/gifs/trending", limit, options),
    categories: async ({ locale }) => ((await loadGiphy("/gifs/categories", {}, locale)).data ?? [])
        .map((category: any) => ({ name: category.name, src: category.gif?.images?.fixed_height?.url })).filter((category: Partial<Category>) => category.src),
    // Giphy does not ask for it
    share: async () => { }
};

/** The answer in the shape of Discord's own, or nothing for a request that is not known. */
async function answer(provider: Provider, { route, query }: RestRequest) {
    const options: Options = { locale: query.get("locale") ?? "en-US", format: query.get("media_format") ?? "" };
    const limit = (most: number) => Math.min(Number(query.get("limit")) || most, most), text = query.get("q") ?? "";
    switch (route) {
        case "/gifs/search": return provider.search(text, limit(100), options);
        case "/gifs/suggest": return provider.suggest(text, options);
        case "/gifs/trending-gifs": return provider.trending(limit(50), options);
        case "/gifs/trending": {
            const [categories, gifs] = await Promise.all([provider.categories(options), provider.trending(1, options)]);
            return categories.length && gifs.length ? { categories, gifs } : undefined;
        }
    }
}

export default definePhoenixPlugin({
    name: "GifProviderSwitcher",
    description: "Allows you to use Tenor or Giphy GIF search instead of Klipy. Your searches then go from your computer to them. You choose the provider here instead of in the GIF picker, which can still say Klipy",
    authors: ["n3k4a-Edu", "Lunascape", "V"],
    vencord: "GifProviderSwitcher",
    settings: {
        provider: {
            type: "select", description: "The provider to use", default: "tenor",
            options: [{ label: "Tenor", value: "tenor" }, { label: "Giphy", value: "giphy" }, { label: "Klipy", value: "klipy" }]
        }
    },
    requests: /^(?:GET \/gifs\/(?:search|suggest|trending|trending-gifs)|POST \/gifs\/select)$/,

    async onRequest(request, { settings, log }) {
        if (settings.provider === "klipy") return;
        const provider = settings.provider === "giphy" ? giphy : tenor;
        if (request.method === "POST") {
            provider.share(String(request.body?.id), String(request.body?.q ?? "")).catch(() => { });
            return { status: 204, body: null };
        }
        try {
            const body = await answer(provider, request);
            if (body) return { status: 200, body };
        } catch {
            log("The provider did not answer, so Discord was asked instead");
        }
    }
});
