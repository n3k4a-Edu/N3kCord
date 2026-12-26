/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// From Vencord Arabic, https://github.com/viciouscal/Vencord at 6ac77e829. Changed by n3k4a-Edu for N3kCord in 2026

import * as DataStore from "@api/DataStore";
import type { MessageObject, SendMessageOptions } from "@api/MessageEvents";
import { Guild, User } from "@vencord/discord-types";
import { ChannelStore, GuildMemberStore, GuildStore, MessageStore, UserStore } from "@webpack/common";

export interface IUserExtra {
    isOwner?: boolean;
    updatedAt?: number;
}

export interface IStorageUser {
    id: string;
    username: string,
    tag: string,
    iconURL?: string;
    extra?: IUserExtra;
}

export interface GroupData {
    id: string;
    users: { [key: string]: IStorageUser; };
    name: string;
}

interface Found { user?: User; source?: Guild; extra: IUserExtra; }

const KEY = "irememberyou.data";
const MAX_MEMBERS = 1000;
const SAVE_DELAY_MS = 5000;

export class Data {
    usersCollection: Record<string, GroupData> = {};
    private saveTimer?: ReturnType<typeof setTimeout>;

    async load() {
        this.usersCollection = await DataStore.get(KEY) ?? {};
    }

    save() {
        clearTimeout(this.saveTimer);
        this.saveTimer = undefined;
        return DataStore.set(KEY, this.usersCollection);
    }

    clear() {
        this.usersCollection = {};
        return this.save();
    }

    onMessageSend(channelId: string, message: MessageObject, { messageReference }: SendMessageOptions) {
        const channel = ChannelStore.getChannel(channelId), source = GuildStore.getGuild(channel?.guild_id) ?? undefined;
        const extra = { updatedAt: Date.now() };
        const repliedTo = messageReference && MessageStore.getMessage(messageReference.channel_id, messageReference.message_id)?.author;
        const mentioned = [...(message.content ?? "").matchAll(/<@!?(\d{17,23})>/g)].map(m => UserStore.getUser(m[1]));
        const partner = channel?.isDM() ? UserStore.getUser(channel.recipients[0]) : undefined;
        this.add([partner, repliedTo, ...mentioned].map(user => ({ user, source, extra })));
    }

    addServerOwners() {
        const extra = { isOwner: true, updatedAt: Date.now() };
        this.add(Object.values(GuildStore.getGuilds()).map(source => ({ user: UserStore.getUser(source.ownerId), source, extra })));
    }

    addMembersOfOwnServers() {
        const me = UserStore.getCurrentUser()?.id, extra = { updatedAt: Date.now() };
        for (const source of Object.values(GuildStore.getGuilds()).filter(g => g.ownerId === me)) {
            this.add(GuildMemberStore.getMembers(source.id).slice(0, MAX_MEMBERS).map(m => ({ user: UserStore.getUser(m.userId), source, extra })));
        }
    }

    private add(found: Found[]) {
        for (const { user, source, extra } of found) {
            if (!user || user.bot) continue;

            const id = source?.id ?? "dm";
            const { users } = this.usersCollection[id] ??= { id, name: source?.name ?? "Direct messages", users: {} };
            users[user.id] = {
                id: user.id,
                username: user.username,
                tag: user.discriminator === "0" ? user.username : user.tag,
                iconURL: user.getAvatarURL(),
                extra: { ...users[user.id]?.extra, ...extra }
            };
        }
        // Several can follow each other, and Discord may be closed soon
        this.saveTimer ??= setTimeout(() => this.save(), SAVE_DELAY_MS);
    }
}
