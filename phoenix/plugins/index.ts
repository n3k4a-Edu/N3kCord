/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { PhoenixPlugin } from "../engine/types.ts";
import anonymiseFileNames from "./anonymiseFileNames.ts";
import autoDndWhilePlaying from "./autoDndWhilePlaying.ts";
import betterGifAltText from "./betterGifAltText.ts";
import blurNsfw from "./blurNsfw.ts";
import clearURLs from "./clearURLs.ts";
import customIdle from "./customIdle.ts";
import customRpc from "./customRpc.ts";
import dearrow from "./dearrow.ts";
import fixCodeblockGap from "./fixCodeblockGap.ts";
import ignoreActivities from "./ignoreActivities.ts";
import messageLinkEmbeds from "./messageLinkEmbeds.ts";
import messageLogger from "./messageLogger.ts";
import newGuildSettings from "./newGuildSettings.ts";
import noBlockedMessages from "./noBlockedMessages.ts";
import noProfileThemes from "./noProfileThemes.ts";
import noReplyMention from "./noReplyMention.ts";
import noTrack from "./noTrack.ts";
import onePingPerDM from "./onePingPerDM.ts";
import overrideForumDefaults from "./overrideForumDefaults.ts";
import relationshipNotifier from "./relationshipNotifier.ts";
import sendTimestamps from "./sendTimestamps.ts";
import serverInfo from "./serverInfo.ts";
import silentMessageToggle from "./silentMessageToggle.ts";
import silentTyping from "./silentTyping.ts";
import textReplace from "./textReplace.ts";
import unindent from "./unindent.ts";
import vcNarrator from "./vcNarrator.ts";

/** Every plugin for Phoenix. A message passes them in this order. */
export const plugins: PhoenixPlugin<any>[] = [
    // These change the presence. CustomIdle has to see the client's own status, and CustomRPC's activity is no game
    // that the others should react to
    customIdle,
    autoDndWhilePlaying,
    ignoreActivities,
    customRpc,

    // Its commands must not be changed first, like any other sent message
    serverInfo,

    // Sent messages
    textReplace,
    sendTimestamps,
    clearURLs,
    silentMessageToggle,
    noReplyMention,
    anonymiseFileNames,
    silentTyping,

    // A message that is dropped does not count as the one ping
    noBlockedMessages,
    onePingPerDM,

    // Shown messages. MessageLogger is the last one, as it keeps them the way the others made them
    unindent,
    fixCodeblockGap,
    betterGifAltText,
    messageLinkEmbeds,
    dearrow,
    blurNsfw,
    messageLogger,

    newGuildSettings,
    noProfileThemes,
    noTrack,
    overrideForumDefaults,
    relationshipNotifier,
    vcNarrator
];
