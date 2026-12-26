/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/** What the plugins are about, for the app and docs/PHOENIX.md. Each plugin is in one of them. */
export const groups: Record<string, string[]> = {
    "Your status": ["AutoDNDWhilePlaying", "CustomIdle", "CustomRPC", "GameActivityToggle", "IgnoreActivities", "MusicRichPresence"],
    "Messages you send": [
        "AddAttachments", "AnonymiseFileNames", "BetterGifPicker", "BetterUploadButton", "CharacterCounter", "ClearURLs", "CustomCommands", "GifPaste", "GifProviderSwitcher", "GreetStickerPicker", "MessageClickActions", "MoreQuickReactions", "NoMaskedUrlPaste", "NoReplyMention", "petpet", "PreviewMessage",
        "QuickMention", "QuickReply", "SendTimestamps", "SilentMessageToggle", "SilentTyping", "SpotifyShareCommands", "StickerPaste", "SuperReactionTweaks", "TextReplace", "Translate", "VoiceMessages"
    ],
    "Messages you see": [
        "AlwaysTrust", "BetterSearch", "CopyEmojiMarkdown", "Dearrow", "DontRoundMyTimestamps", "FixCodeblockGap", "JumpToTop", "MessageLatency", "MessageLinkEmbeds", "MessageLogger", "NoBlockedMessages",
        "OpenInApp", "ReplaceGoogleSearch", "ReplyTimestamp", "RevealAllSpoilers", "ShikiCodeblocks", "Unindent", "UnsuppressEmbeds", "ValidReply", "ValidUser", "ViewRaw", "WhoReacted"
    ],
    "Pictures and files": [
        "BetterGifAltText", "BlurNSFW", "CopyFileContents", "DirectFileDownload", "FixImagesQuality", "HideMedia", "ImageFilename", "ImageLink", "ImageZoom", "NoMosaic",
        "PictureInPicture", "ReverseImageSearch", "ViewIcons", "VoiceDownload"
    ],
    "People": [
        "CopyUserURLs", "EditUsers", "ForceOwnerCrown", "FriendInvites", "ImplicitRelationships", "IRememberYou", "IrcColors", "MutualGroupDMs", "NoProfileThemes", "PlatformIndicators", "RelationshipNotifier",
        "ReviewDB", "ShowConnections", "ShowMeYourName", "ShowTimeoutDuration", "SortFriendRequests", "UserMessagesPronouns", "UserVoiceShow"
    ],
    "Servers": [
        "AccountPanelServerProfile", "AlwaysExpandRoles", "BetterRoleContext", "BetterRoleDot", "ExpressionManager", "MemberCount", "MutedServersActivityBadge", "NewGuildSettings", "NoServerEmojis", "OverrideForumDefaults",
        "PauseInvitesForever", "PermissionsViewer", "ServerInfo", "ServerListIndicators"
    ],
    "Voice and music": ["BiggerStreamPreview", "CallTimer", "DisableCallIdle", "SpotifyControls", "VcNarrator", "VoiceChatDoubleClick", "VolumeBooster"],
    "Notifications and typing": ["HomeTyping", "NoPendingCount", "NoTypingAnimation", "OnePingPerDM", "PinDMs", "ReadAllNotificationsButton", "TypingIndicator", "TypingTweaks", "XSOverlay"],
    "Privacy and the app": ["BetterSessions", "LoadingQuotes", "NoF1", "NoTrack", "oneko", "StartupTimings", "StreamerModeOnStream", "SupportHelper", "VencordToolbox"]
};
