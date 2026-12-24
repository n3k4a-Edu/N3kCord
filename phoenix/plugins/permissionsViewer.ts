/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { Item } from "../engine/cache.ts";
import { type Answer, definePhoenixPlugin } from "../engine/types.ts";
import { get, guildIdOf, idIn } from "./_shared.ts";
import { memberOf, PERMISSIONS, rolesOf } from "./shared/roles.ts";

/** Discord allows 4096 in the text of an embed. */
const MAX_TEXT = 4000;
const THREADS = [10, 11, 12];
const ROLE = 0;
const WORDS: Record<string, string> = { GUILD: "Server", TTS: "TTS", VAD: "Voice Activity" };

const titleOf = (name: string) => name.split("_").map(word => WORDS[word] ?? word[0] + word.slice(1).toLowerCase()).join(" ");
const TITLES = Object.entries(PERMISSIONS).map(([name, bit]) => [titleOf(name), bit] as const);

const titlesIn = (bits: unknown) => TITLES.filter(([, bit]) => BigInt(bits as string ?? 0) & bit).map(([title]) => title);
const byPosition = (a: Item, b: Item) => b.position - a.position;

/** One page of the lines, and how to get the next one. */
function pageOf(title: string, lines: string[], page: number, next: string): Answer {
    const pages = [""];
    for (const line of lines) {
        if (pages.at(-1)!.length + line.length > MAX_TEXT) pages.push("");
        pages[pages.length - 1] += `${line}\n`;
    }
    if (page > pages.length) return `There are only ${pages.length} pages.`;
    return {
        embeds: [{
            type: "rich", title, description: pages[page - 1].trim() || "No permissions to display!",
            ...pages.length > 1 && { footer: { text: `Page ${page} of ${pages.length}${page < pages.length ? `. Send ${next} ${page + 1} for more` : ""}` } }
        }]
    };
}

export default definePhoenixPlugin({
    name: "PermissionsViewer",
    description: "Send .permissions to see what the roles of a server may do, .permissions @user for what someone may do and which role allows it, or .permissions #channel for what is allowed and denied there. Commands instead of a button in profiles and entries in menus",
    authors: ["n3k4a-Edu", "Nuckyz", "Ven"],
    vencord: "PermissionsViewer",
    needsCache: true,
    settings: {
        permissionsSortOrder: {
            type: "select",
            description: "The sort method used for defining which role grants a user a certain permission",
            options: [{ label: "Highest Role", value: "highest" }, { label: "Lowest Role", value: "lowest" }],
            default: "highest"
        }
    },

    commands: [{
        name: "permissions",
        description: "Shows the permissions of this server's roles, or of a user, role or channel",
        options: "[@user | @role | #channel] [page]",
        async run(args, context, { channelId }) {
            const id = idIn(args[0]), [word = "1", ...rest] = id ? args.slice(1) : args, page = Number(word);
            if (rest.length || !Number.isInteger(page) || page < 1) return false;
            const { cache, settings } = context, next = id ? `.permissions ${args[0]}` : ".permissions";

            const isChannel = !!id && (args[0].startsWith("<#") || cache.channels.has(id));
            const guildId = await guildIdOf(context, isChannel ? id : channelId);
            if (!guildId) return "This works in the channels of a server.";
            const roles = await rolesOf(context, guildId), guild = cache.guilds.get(guildId);
            if (!roles) return "Discord did not give the roles of this server. Try again in a few seconds.";
            const nameOf = (roleId: string) => roleId === guildId ? "@everyone" : `<@&${roleId}>`;
            const lineOf = ({ id, permissions }: Item) => `**${nameOf(id)}**: ${titlesIn(permissions).join(", ") || "nothing"}`;

            if (isChannel) {
                const load = async (wanted: string) => {
                    const known = cache.channels.get(wanted);
                    return known?.permission_overwrites || THREADS.includes(known?.type) ? known : await get(context, `/channels/${wanted}`);
                };
                let channel = await load(id);
                // A thread has the permissions of its channel
                if (THREADS.includes(channel?.type)) channel = await load(channel.parent_id);
                if (!channel) return "Discord did not give this channel. Try again in a few seconds.";
                const positionOf = (overwrite: Item) => Number(overwrite.type) === ROLE ? roles.get(String(overwrite.id))?.position ?? 0 : -1;
                const overwrites: Item[] = [...channel.permission_overwrites ?? []].sort((a, b) => positionOf(b) - positionOf(a));
                const lines = overwrites.flatMap(overwrite => {
                    const allowed = titlesIn(overwrite.allow), denied = titlesIn(overwrite.deny);
                    if (!allowed.length && !denied.length) return [];
                    return [
                        `**${Number(overwrite.type) === ROLE ? nameOf(String(overwrite.id)) : `<@${overwrite.id}>`}**`,
                        ...allowed.length ? [`Allowed: ${allowed.join(", ")}`] : [],
                        ...denied.length ? [`Denied: ${denied.join(", ")}`] : []
                    ].join("\n");
                });
                return pageOf(`Permissions in #${channel.name}`, lines, page, next);
            }

            const role = id && roles.get(id);
            if (role) return pageOf(`Permissions of ${role.name}`, titlesIn(role.permissions), page, next);
            if (!id) return pageOf(`Permissions of ${guild?.name ?? "this server"}`, [...roles.values()].sort(byPosition).map(lineOf), page, next);

            const member = await memberOf(context, guildId, id);
            if (!member) return "This person is not in this server.";
            const own = [guildId, ...member.roles.map(String)].flatMap(roleId => roles.get(roleId) ?? []).sort(byPosition);
            if (settings.permissionsSortOrder === "lowest") own.reverse();
            // Each permission is shown once, with the first role that has it
            const seen = new Set<string>();
            const lines = own.flatMap(({ id: roleId, permissions }) => {
                const granted = titlesIn(permissions).filter(title => !seen.has(title));
                granted.forEach(title => seen.add(title));
                return granted.length ? [`**Granted by ${nameOf(roleId)}**: ${granted.join(", ")}`] : [];
            });
            if (guild?.owner_id === id) lines.unshift("**Server Owner**: everything");
            const user = cache.users.get(id) ?? member.user;
            return pageOf(`Permissions of ${member.nick ?? user?.global_name ?? user?.username ?? "this user"}`, lines, page, next);
        }
    }]
});
