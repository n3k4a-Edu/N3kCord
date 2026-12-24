/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin, type Settings } from "../engine/types.ts";
import { escapeText, perAccount } from "./_shared.ts";
import { openedChannel } from "./shared/opened.ts";
import { avatarUrl, lineAtBottom, loadImage } from "./shared/overlay.ts";
import { colorRoleOf, hexOf } from "./shared/roles.ts";

/** Discord sends it again while someone goes on typing. */
const TYPING_MS = 10_000;
const BLOCKED = 2;

const settings = {
    showAvatars: {
        type: "boolean",
        description: "Show avatars in the typing indicator",
        default: true
    },
    showRoleColors: {
        type: "boolean",
        description: "Show role colors in the typing indicator",
        default: true
    },
    alternativeFormatting: {
        type: "boolean",
        description: "Show a more useful message when several users are typing",
        default: true
    }
} satisfies Settings;
type TypingContext = Context<typeof settings>;

interface Typing { name: string; avatar: string; color: string | null; cancel(): void; }
const accounts = perAccount(() => ({ typing: new Map<string, Typing>(), revision: 0 }));

const opened = openedChannel((_opened, context) => {
    const { typing } = accounts(context);
    typing.forEach(({ cancel }) => cancel());
    typing.clear();
    draw(context);
});

function add(d: any, context: TypingContext) {
    const { cache, selfId } = context, { guildId } = opened.current(context)!, id = String(d.user_id);
    const relationship = cache.relationships.get(id);
    if (id === selfId || relationship?.type === BLOCKED || relationship?.user_ignored) return;
    const member = d.member ?? (guildId ? cache.member(guildId, id) : null), user = member?.user ?? cache.users.get(id);
    if (!user) return;
    const guild = guildId ? cache.guilds.get(guildId) : null, role = guild && member?.roles ? colorRoleOf(guild.roles, member) : null;

    const { typing } = accounts(context);
    typing.get(id)?.cancel();
    typing.set(id, {
        name: (guildId ? member?.nick : relationship?.nickname) || user.global_name || user.username || "Someone",
        avatar: avatarUrl(user, 32, guildId, member),
        color: role && hexOf(role.color),
        cancel: context.after(TYPING_MS, () => remove(id, context))
    });
    draw(context);
}

function remove(id: string, context: TypingContext) {
    const { typing } = accounts(context);
    typing.get(id)?.cancel();
    if (typing.delete(id)) draw(context);
}

async function draw(context: TypingContext) {
    const account = accounts(context), revision = ++account.revision, all = [...account.typing.values()];
    const { showAvatars, showRoleColors, alternativeFormatting } = context.settings;
    if (!all.length) return context.overlay.hide("typing");

    const isShort = all.length <= 3, shown = isShort ? all : alternativeFormatting ? all.slice(0, 2) : [];
    // They are there from the second time on
    const avatars = showAvatars ? await Promise.all(shown.map(({ avatar }) => loadImage(avatar))) : [];
    if (revision !== account.revision) return;

    const names = shown.map(({ name, color }, i) =>
        `${avatars[i] ? `<img src="${avatars[i]}" />` : ""}<b${showRoleColors && color ? ` style="color: ${color}"` : ""}>${escapeText(name)}</b>`);
    if (!isShort && names.length) names.push(`${all.length - names.length} others`);
    const last = names.pop();
    const who = last === undefined ? "Several people" : names.length ? `${names.join(", ")} and ${last}` : last;
    context.overlay.show({ id: "typing", place: "window", image: lineAtBottom(`${who} ${all.length > 1 ? "are" : "is"} typing...`) });
}

// Vencord changes Discord's own typing indicator. Here a second one is drawn.
export default definePhoenixPlugin({
    name: "TypingTweaks",
    description: "Shows who is typing with avatars and role colours, in a line of its own above the message box. Discord's own indicator stays unless NoTypingAnimation is on, and names cannot be clicked. Starts with the next channel you open",
    authors: ["n3k4a-Edu", "zt", "sadan"],
    vencord: "TypingTweaks",
    settings,
    needsCache: true,
    ...opened.hooks,
    dispatches: ["TYPING_START", "MESSAGE_CREATE"],

    stop: context => accounts(context).revision++,

    onDispatch({ t, d }, context) {
        if (d?.channel_id == null || String(d.channel_id) !== opened.current(context)?.channelId) return;
        if (t === "TYPING_START") add(d, context);
        else if (d.author) remove(String(d.author.id), context);
    },

    onSettingsChange: draw
});
