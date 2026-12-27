/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Heading } from "@components/Heading";
import { MainSettingsIcon } from "@components/Icons";
import { Link } from "@components/Link";
import { Margins } from "@components/margins";
import { Paragraph } from "@components/Paragraph";
import { SettingsTab, wrapTab } from "@components/settings/tabs/BaseTab";
import SettingsPlugin from "@plugins/_core/settings";
import { removeFromArray } from "@utils/misc";
import definePlugin, { StartAt } from "@utils/types";

import gitHash from "~git-hash";

import product from "../../../ecosystem/product.json";

const KEY = "vencord_fork_about";
const FORK_VERSION = `N3kCord ${VERSION}-n3k.${product.revision}`;
const FORK_URL = `https://github.com/${product.releaseRepo}`;

function AboutTab() {
    return (
        <SettingsTab>
            <Heading>{FORK_VERSION}</Heading>
            <Paragraph className={Margins.bottom16}>
                <Link href={FORK_URL}>N3kCord</Link> is a fork of Vencord, not the official build. It contains <Link href="https://github.com/Vencord/Vencord">Vencord</Link> {VERSION} at commit {gitHash}, with its original plugins and features, plus this fork's additions.
            </Paragraph>
            <Paragraph className={Margins.bottom16}>
                Vencord is made by Vendicated and contributors. Please do not ask them for support with this fork.
            </Paragraph>
            <Paragraph>
                {IS_WEB
                    ? <>If the N3kCord app made this extension, the app also updates it. If you downloaded it, look for a new version on <Link href={`${FORK_URL}/releases/latest`}>its GitHub page</Link>.</>
                    : "Open N3kCord Manager to update. It gets Vencord straight from the official repository."}
            </Paragraph>
        </SettingsTab>
    );
}

export default definePlugin({
    name: "ForkInfo",
    description: "Shows which Vencord version this fork is based on",
    authors: [{ name: "n3k4a-Edu", id: 0n }],
    required: true,
    startAt: StartAt.Init,

    originalGetInfoRows: null as (typeof SettingsPlugin.getInfoRows) | null,

    start() {
        SettingsPlugin.customEntries.push({
            key: KEY,
            title: "N3kCord",
            panelTitle: "About N3kCord",
            Component: wrapTab(AboutTab, "N3kCord"),
            Icon: MainSettingsIcon
        });

        const original = this.originalGetInfoRows = SettingsPlugin.getInfoRows;
        SettingsPlugin.getInfoRows = () => [`${FORK_VERSION} (fork of Vencord: ${product.releaseRepo})`, ...original.call(SettingsPlugin)];
    },

    stop() {
        removeFromArray(SettingsPlugin.customEntries, e => e.key === KEY);
        if (this.originalGetInfoRows) SettingsPlugin.getInfoRows = this.originalGetInfoRows;
    }
});
