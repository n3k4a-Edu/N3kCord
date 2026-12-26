/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// From Vencord Arabic, https://github.com/viciouscal/Vencord at 6ac77e829. Changed by n3k4a-Edu for N3kCord in 2026

import { Logger } from "@utils/Logger";

import { getArabicByEnglish, getDiscordCoverage } from "./lookup";

const logger = new Logger("ArabicUI.DOM");

const ATTRS = ["aria-label", "aria-placeholder", "aria-description", "placeholder", "title", "alt"] as const;

const NAMES = [
    '[data-list-item-id^="channels___"]', '[data-list-item-id^="private-channels-"]', '[data-list-item-id^="guildsnav_"]', "[data-user-id]",
    ...["username", "nickname", "displayName", "globalName", "guildName", "channelName", "threadName", "postTitle", "titleWrapper", "customStatus", "userBio", "activityText"]
        .map(name => `[class*="${name}" i]`)
].join();

function shouldSkip(el: Element | null): boolean {
    if (!el) return true;

    if (el.closest("code, pre, script, style, svg, noscript, textarea, [contenteditable='true']"))
        return true;

    if (el.closest('ol[data-list-id="chat-messages"]'))
        return true;
    if (el.closest('[id^="message-content-"]'))
        return true;

    // Names of servers, channels and people, and what people wrote about themselves
    if (el.closest(NAMES)) return true;

    // Role / member-list names: leave as-is
    if (el.closest(
        '[class*="roleName"], [class*="roleRemoveButton"], [class*="roleNameOverflow"], [class*="rolePill"], [class*="memberRoles"], [class*="rolesList"], [data-role-id], [class*="membersGroup"], [class*="membersWrap"], [class*="memberList"], [data-list-id^="members"]'
    ))
        return true;

    return false;
}

function shouldLeaveText(s: string) {
    const hasAr = /[\u0600-\u06FF]/.test(s);
    const hasEn = /[A-Za-z]{3,}/.test(s);
    // Pure Arabic (e.g. already-translated link label) — leave alone
    if (hasAr && !hasEn) return true;
    // Mixed EN+AR: still try translate (Learn-more link tails are stripped in lookup)
    return false;
}

function translateText(raw: string): string | null {
    if (!raw || !raw.trim()) return null;
    if (shouldLeaveText(raw)) return null;

    const ar = getArabicByEnglish(raw);
    if (ar && ar !== raw) {
        const lead = raw.match(/^\s*/)?.[0] ?? "";
        const trail = raw.match(/\s*$/)?.[0] ?? "";
        return lead + ar + trail;
    }

    return null;
}

function translateElementAttrs(el: Element) {
    for (const attr of ATTRS) {
        if (!el.hasAttribute(attr)) continue;
        const val = el.getAttribute(attr);
        if (!val) continue;
        const ar = translateText(val);
        if (ar != null) el.setAttribute(attr, ar);
    }
}

function walk(node: Node) {
    if (node.nodeType === Node.TEXT_NODE) {
        const parent = (node as Text).parentElement;
        if (shouldSkip(parent)) return;
        const ar = translateText(node.nodeValue ?? "");
        if (ar != null) node.nodeValue = ar;
        return;
    }

    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    if (shouldSkip(el)) return;

    translateElementAttrs(el);
    for (const child of Array.from(node.childNodes))
        walk(child);
}

let observer: MutationObserver | null = null;
let scheduled = false;
const pendingRoots = new Set<Node>();
let active = false;

function flush() {
    scheduled = false;
    const roots = [...pendingRoots];
    pendingRoots.clear();
    for (const root of roots) {
        try {
            walk(root);
        } catch (e) {
            logger.error("walk failed", e);
        }
    }
}

function schedule(root: Node) {
    pendingRoots.add(root);
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(flush);
}

export function installDomTranslator() {
    if (active || typeof document === "undefined") return;
    active = true;

    const cov = getDiscordCoverage();
    logger.info(`DOM translator on (englishPhrases=${cov.englishPhrases}, exact-match-only)`);

    if (document.body) walk(document.body);

    observer = new MutationObserver(mutations => {
        for (const m of mutations) {
            if (m.type === "characterData") {
                schedule(m.target);
                continue;
            }
            if (m.type === "attributes" && m.target.nodeType === Node.ELEMENT_NODE) {
                schedule(m.target);
                continue;
            }
            for (const node of m.addedNodes)
                schedule(node);
        }
    });

    observer.observe(document.documentElement, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: [...ATTRS],
    });
}

export function uninstallDomTranslator() {
    observer?.disconnect();
    observer = null;
    pendingRoots.clear();
    scheduled = false;
    active = false;
    logger.info("DOM translator off");
}
