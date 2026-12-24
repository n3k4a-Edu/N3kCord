/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Context, definePhoenixPlugin } from "../engine/types.ts";
import { perAccount } from "./_shared.ts";

/** The newest message of each private channel since the start. */
const latest = perAccount(() => new Map<string, string>());

const keyOf = ({ selfId }: Context<any>) => `pins of ${selfId}`;
const load = (context: Context<any>): string[] => context.store.get(keyOf(context)) ?? [];

function lastMessage(context: Context<any>, id: string) {
    const known = [context.cache.channels.get(id)?.last_message_id, latest(context).get(id)].map(message => BigInt(message ?? 0));
    return known[0] > known[1] ? known[0] : known[1];
}

/** The pins in the order in which they are shown. */
function sorted(context: Context<any>) {
    const pins = load(context);
    if (context.settings.pinOrder === "custom") return pins;
    const times = new Map(pins.map(id => [id, lastMessage(context, id)]));
    return pins.sort((a, b) => times.get(a)! < times.get(b)! ? 1 : -1);
}

const isPrivate = ({ cache }: Context<any>, id: string) => cache.channels.get(id)?.guild_id === null;

function showPin({ cache }: Context<any>, id: string) {
    const { name, recipient_ids: people = [] } = cache.channels.get(id) ?? {};
    const who = name ? `**${name}**` : people.map((person: string) => `<@${person}>`).join(", ") || "closed";
    return `https://discord.com/channels/@me/${id} ${who}`;
}

export default definePhoenixPlugin({
    name: "PinDMs",
    description: "Pin direct messages and groups: send .pin or .unpin in one, and .pins anywhere to get your pinned ones as links. This is a list by command. It does not change the list of direct messages itself, and there are no categories",
    authors: ["n3k4a-Edu", "Ven", "Syncxv"],
    vencord: "PinDMs",
    needsCache: true,
    settings: {
        pinOrder: {
            type: "select",
            description: "Which order should pinned DMs be displayed in?",
            options: [{ label: "Most recent message", value: "recent" }, { label: "Custom (.pin <position> moves one)", value: "custom" }],
            default: "recent"
        }
    },
    dispatches: ["MESSAGE_CREATE"],

    onDispatch({ d }, context) {
        if (d.guild_id == null) latest(context).set(String(d.channel_id), String(d.id));
    },

    commands: [
        {
            name: "pin",
            description: "Pins this direct message or group. With a number it goes to that position of the custom order",
            options: "[position]",
            run([word, ...rest], context, { channelId }) {
                if (word !== undefined && !/^[1-9]\d{0,3}$/.test(word) || rest.length) return false;
                if (!isPrivate(context, channelId)) return "Send this in a direct message or a group.";
                const pins = load(context);
                if (!word && pins.includes(channelId)) return "This is pinned already.";
                const others = pins.filter(id => id !== channelId);
                others.splice(word ? Number(word) - 1 : others.length, 0, channelId);
                context.store.set(keyOf(context), others);
                return "Pinned. `.pins` lists your pins in any channel.";
            }
        },
        {
            name: "unpin",
            description: "Unpins this direct message or group, or the one with this number in .pins",
            options: "[number]",
            run([word], context, { channelId }) {
                if (word !== undefined && !/^[1-9]\d{0,3}$/.test(word)) return false;
                if (!word && !isPrivate(context, channelId)) return "Send this in a direct message or a group, or with a number from `.pins`.";
                const pins = load(context), id = word ? sorted(context)[Number(word) - 1] : channelId;
                if (!pins.includes(id)) return word ? "There is no pin with this number." : "This is not pinned.";
                context.store.set(keyOf(context), pins.filter(other => other !== id));
                return "Unpinned.";
            }
        },
        {
            name: "pins",
            description: "Lists your pinned direct messages and groups",
            run(_args, context) {
                return sorted(context).map((id, i) => `${i + 1}. ${showPin(context, id)}`).join("\n") || "Nothing is pinned. Send `.pin` in a direct message or a group.";
            }
        }
    ]
});
