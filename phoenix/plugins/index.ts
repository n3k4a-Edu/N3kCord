/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { PhoenixPlugin } from "../engine/types.ts";
import accountPanelServerProfile from "./accountPanelServerProfile.ts";
import addAttachments from "./addAttachments.ts";
import alwaysExpandRoles from "./alwaysExpandRoles.ts";
import alwaysTrust from "./alwaysTrust.ts";
import anonymiseFileNames from "./anonymiseFileNames.ts";
import autoDndWhilePlaying from "./autoDndWhilePlaying.ts";
import betterGifAltText from "./betterGifAltText.ts";
import betterGifPicker from "./betterGifPicker.ts";
import betterRoleContext from "./betterRoleContext.ts";
import betterRoleDot from "./betterRoleDot.ts";
import betterSearch from "./betterSearch.ts";
import betterSessions from "./betterSessions.ts";
import betterUploadButton from "./betterUploadButton.ts";
import biggerStreamPreview from "./biggerStreamPreview.ts";
import blurNsfw from "./blurNsfw.ts";
import callTimer from "./callTimer.ts";
import characterCounter from "./characterCounter.ts";
import clearURLs from "./clearURLs.ts";
import copyEmojiMarkdown from "./copyEmojiMarkdown.ts";
import copyFileContents from "./copyFileContents.ts";
import copyUserURLs from "./copyUserURLs.ts";
import customCommands from "./customCommands.ts";
import customIdle from "./customIdle.ts";
import customRpc from "./customRpc.ts";
import dearrow from "./dearrow.ts";
import directFileDownload from "./directFileDownload.ts";
import disableCallIdle from "./disableCallIdle.ts";
import dontRoundMyTimestamps from "./dontRoundMyTimestamps.ts";
import editUsers from "./editUsers.ts";
import expressionManager from "./expressionManager.ts";
import fixCodeblockGap from "./fixCodeblockGap.ts";
import fixImagesQuality from "./fixImagesQuality.ts";
import forceOwnerCrown from "./forceOwnerCrown.ts";
import friendInvites from "./friendInvites.ts";
import gameActivityToggle from "./gameActivityToggle.ts";
import gifPaste from "./gifPaste.ts";
import gifProviderSwitcher from "./gifProviderSwitcher.ts";
import greetStickerPicker from "./greetStickerPicker.ts";
import hideMedia from "./hideMedia.ts";
import homeTyping from "./homeTyping.ts";
import ignoreActivities from "./ignoreActivities.ts";
import imageFilename from "./imageFilename.ts";
import imageLink from "./imageLink.ts";
import imageZoom from "./imageZoom.ts";
import implicitRelationships from "./implicitRelationships.ts";
import ircColors from "./ircColors.ts";
import iRememberYou from "./iRememberYou.ts";
import jumpToTop from "./jumpToTop.ts";
import loadingQuotes from "./loadingQuotes.ts";
import memberCount from "./memberCount.ts";
import messageClickActions from "./messageClickActions.ts";
import messageLatency from "./messageLatency.ts";
import messageLinkEmbeds from "./messageLinkEmbeds.ts";
import messageLogger from "./messageLogger.ts";
import moreQuickReactions from "./moreQuickReactions.ts";
import musicRichPresence from "./musicRichPresence.ts";
import mutedServersActivityBadge from "./mutedServersActivityBadge.ts";
import mutualGroupDMs from "./mutualGroupDMs.ts";
import newGuildSettings from "./newGuildSettings.ts";
import noBlockedMessages from "./noBlockedMessages.ts";
import noF1 from "./noF1.ts";
import noMaskedUrlPaste from "./noMaskedUrlPaste.ts";
import noMosaic from "./noMosaic.ts";
import noPendingCount from "./noPendingCount.ts";
import noProfileThemes from "./noProfileThemes.ts";
import noReplyMention from "./noReplyMention.ts";
import noServerEmojis from "./noServerEmojis.ts";
import noTrack from "./noTrack.ts";
import noTypingAnimation from "./noTypingAnimation.ts";
import oneko from "./oneko.ts";
import onePingPerDM from "./onePingPerDM.ts";
import openInApp from "./openInApp.ts";
import overrideForumDefaults from "./overrideForumDefaults.ts";
import pauseInvitesForever from "./pauseInvitesForever.ts";
import permissionsViewer from "./permissionsViewer.ts";
import petpet from "./petpet.ts";
import pictureInPicture from "./pictureInPicture.ts";
import pinDms from "./pinDms.ts";
import platformIndicators from "./platformIndicators.ts";
import previewMessage from "./previewMessage.ts";
import quickMention from "./quickMention.ts";
import quickReply from "./quickReply.ts";
import readAllNotificationsButton from "./readAllNotificationsButton.ts";
import relationshipNotifier from "./relationshipNotifier.ts";
import replaceGoogleSearch from "./replaceGoogleSearch.ts";
import replyTimestamp from "./replyTimestamp.ts";
import revealAllSpoilers from "./revealAllSpoilers.ts";
import reverseImageSearch from "./reverseImageSearch.ts";
import reviewDB from "./reviewDB.ts";
import sendTimestamps from "./sendTimestamps.ts";
import serverInfo from "./serverInfo.ts";
import serverListIndicators from "./serverListIndicators.ts";
import shikiCodeblocks from "./shikiCodeblocks.ts";
import showConnections from "./showConnections.ts";
import showMeYourName from "./showMeYourName.ts";
import showTimeoutDuration from "./showTimeoutDuration.ts";
import silentMessageToggle from "./silentMessageToggle.ts";
import silentTyping from "./silentTyping.ts";
import sortFriendRequests from "./sortFriendRequests.ts";
import spotifyControls from "./spotifyControls.ts";
import spotifyShareCommands from "./spotifyShareCommands.ts";
import startupTimings from "./startupTimings.ts";
import stickerPaste from "./stickerPaste.ts";
import streamerModeOnStream from "./streamerModeOnStream.ts";
import superReactionTweaks from "./superReactionTweaks.ts";
import supportHelper from "./supportHelper.ts";
import textReplace from "./textReplace.ts";
import translate from "./translate.ts";
import typingIndicator from "./typingIndicator.ts";
import typingTweaks from "./typingTweaks.ts";
import unindent from "./unindent.ts";
import unsuppressEmbeds from "./unsuppressEmbeds.ts";
import userMessagesPronouns from "./userMessagesPronouns.ts";
import userVoiceShow from "./userVoiceShow.ts";
import validReply from "./validReply.ts";
import validUser from "./validUser.ts";
import vcNarrator from "./vcNarrator.ts";
import vencordToolbox from "./vencordToolbox.ts";
import viewIcons from "./viewIcons.ts";
import viewRaw from "./viewRaw.ts";
import voiceChatDoubleClick from "./voiceChatDoubleClick.ts";
import voiceDownload from "./voiceDownload.ts";
import voiceMessages from "./voiceMessages.ts";
import volumeBooster from "./volumeBooster.ts";
import whoReacted from "./whoReacted.ts";
import xsOverlay from "./xsOverlay.ts";

/** Every plugin for Phoenix. A message passes them in this order. */
export const plugins: PhoenixPlugin<any>[] = [
    // Has to see what the GIF picker sends, before another plugin makes a message of its own from it
    gifPaste,

    // Commands of the user's own become the text that the others work on
    customCommands,

    // Takes the time, so the work of the others must not count
    startupTimings,
    loadingQuotes,

    // These read what the user listens to, which IgnoreActivities can hide. SpotifyShareCommands also changes a sent
    // message, before Translate or TextReplace could change the command
    spotifyControls,
    spotifyShareCommands,

    // These change the presence. CustomIdle has to see the client's own status, and the activities of CustomRPC and
    // MusicRichPresence are none that the others should react to. MusicRichPresence can hide behind the one of CustomRPC
    customIdle,
    autoDndWhilePlaying,
    ignoreActivities,
    customRpc,
    musicRichPresence,

    // Sent messages. Those that begin with a command come first, so that nothing changes its name. Translate comes
    // before what would not survive a translation, such as timestamps
    petpet,
    quickReply,
    quickMention,
    translate,
    // After all that can stop a message, so that the sticker goes on waiting then
    stickerPaste,
    textReplace,
    sendTimestamps,
    clearURLs,
    silentMessageToggle,
    noReplyMention,
    anonymiseFileNames,

    // Other calls of the client
    betterSearch,
    gifProviderSwitcher,
    noTrack,
    silentTyping,

    // These only look at events, with the names and messages that Discord sent
    betterSessions,
    callTimer,
    memberCount,
    pinDms,
    readAllNotificationsButton,
    relationshipNotifier,
    serverListIndicators,
    vcNarrator,
    typingIndicator,
    typingTweaks,
    homeTyping,
    // It drops the event that the two above need
    noTypingAnimation,

    // Servers, account settings and reactions
    disableCallIdle,
    newGuildSettings,
    noServerEmojis,
    overrideForumDefaults,
    superReactionTweaks,
    volumeBooster,

    // A message that is dropped does not count as the one ping, and XSOverlay follows both
    noBlockedMessages,
    onePingPerDM,
    xsOverlay,

    // Shown messages. What Discord left out comes first, so that the others change it too
    validReply,
    validUser,
    // The text
    unindent,
    fixCodeblockGap,
    dontRoundMyTimestamps,
    replyTimestamp,
    // Embeds and files. NoMosaic turns files into embeds, so it has to come after everything that changes or covers files,
    // and what HideMedia takes away needs nothing more
    betterGifAltText,
    messageLinkEmbeds,
    dearrow,
    blurNsfw,
    hideMedia,
    imageLink,
    alwaysTrust,
    fixImagesQuality,
    imageFilename,
    noMosaic,
    messageLatency,

    // Names. The first two build a whole name, and the others add to it. A colour from EditUsers wins over IrcColors
    editUsers,
    showMeYourName,
    ircColors,
    platformIndicators,
    userVoiceShow,
    forceOwnerCrown,
    userMessagesPronouns,
    sortFriendRequests,
    noPendingCount,

    // Profiles. They add lines to the About Me that EditUsers may have replaced
    mutualGroupDMs,
    noProfileThemes,
    showConnections,
    iRememberYou,

    // These show older messages again the way the others made them. MessageLogger is the last one, because it does so
    // with deleted ones, and turns their event into another
    showTimeoutDuration,
    revealAllSpoilers,
    messageLogger,

    // Only commands. DirectFileDownload saves every file, so its .download comes before that of VoiceDownload
    accountPanelServerProfile,
    addAttachments,
    betterRoleContext,
    betterRoleDot,
    biggerStreamPreview,
    copyEmojiMarkdown,
    copyFileContents,
    copyUserURLs,
    directFileDownload,
    voiceDownload,
    expressionManager,
    friendInvites,
    gameActivityToggle,
    greetStickerPicker,
    implicitRelationships,
    jumpToTop,
    openInApp,
    pauseInvitesForever,
    permissionsViewer,
    pictureInPicture,
    previewMessage,
    replaceGoogleSearch,
    reverseImageSearch,
    reviewDB,
    serverInfo,
    supportHelper,
    unsuppressEmbeds,
    vencordToolbox,
    viewIcons,
    viewRaw,
    voiceMessages,
    whoReacted,

    // Things of their own
    characterCounter,
    alwaysExpandRoles,
    betterGifPicker,
    betterUploadButton,
    messageClickActions,
    noMaskedUrlPaste,
    voiceChatDoubleClick,
    moreQuickReactions,
    shikiCodeblocks,
    streamerModeOnStream,
    mutedServersActivityBadge,
    imageZoom,
    noF1,
    oneko
];
