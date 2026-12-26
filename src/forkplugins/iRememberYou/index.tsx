/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// From Vencord Arabic, https://github.com/viciouscal/Vencord at 6ac77e829. Changed by n3k4a-Edu for N3kCord in 2026

import "./styles.css";

import { addMessagePreSendListener, type MessageSendListener, removeMessagePreSendListener } from "@api/MessageEvents";
import { EyeIcon } from "@components/Icons";
import SettingsPlugin from "@plugins/_core/settings";
import { removeFromArray } from "@utils/misc";
import definePlugin from "@utils/types";

import { Data } from "./components/data";
import DataUI from "./components/ui";

export default definePlugin({
    name: "IRememberYou",
    description: "Keeps a list on this computer of the people you write to in direct messages, mention or reply to, the owners of your servers and members of servers you own, in case you lose contact",
    tags: ["Chat", "Servers"],
    authors: [{ name: "zoodogood", id: 921403577539387454n }, { name: "Key", id: 1230319937155760131n }],
    dependencies: ["MessageEventsAPI"],

    dataManager: undefined as Data | undefined,
    onSend: undefined as MessageSendListener | undefined,

    async start() {
        const data = this.dataManager = new Data();
        await data.load();
        // Turned off again while the list was loading
        if (this.dataManager !== data) return;

        SettingsPlugin.customEntries.push({
            key: "n3kcord_i_remember_you",
            title: "I Remember You",
            Component: () => <DataUI data={data} />,
            Icon: EyeIcon
        });
        data.addServerOwners();
        data.addMembersOfOwnServers();
        this.onSend = addMessagePreSendListener((channelId, message, extra) => data.onMessageSend(channelId, message, extra));
    },

    stop() {
        removeFromArray(SettingsPlugin.customEntries, e => e.key === "n3kcord_i_remember_you");
        if (this.onSend) removeMessagePreSendListener(this.onSend);
        this.dataManager?.save();
        this.dataManager = this.onSend = undefined;
    }
});
