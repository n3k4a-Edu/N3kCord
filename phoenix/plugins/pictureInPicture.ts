/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { escapeText } from "./_shared.ts";
import { loadMessage, NOT_LOADED, withForwards } from "./shared/messages.ts";
import { closePages, showPage } from "./shared/pages.ts";
import { isDiscordFile } from "./shared/system.ts";

/** The first video in a message or one that it forwards, from Discord's own servers only. */
function findVideo(message: any): string | null {
    const addresses = withForwards(message).flatMap(({ attachments = [], embeds = [] }) => [
        ...attachments.filter(({ content_type, filename }: any) => /^video\//.test(content_type ?? "") || /\.(?:mp4|webm|mov)$/i.test(filename ?? "")).map(({ url }: any) => url),
        ...embeds.flatMap(({ video }: any) => [video?.url, video?.proxy_url])
    ]);
    return addresses.find(isDiscordFile) ?? null;
}

const SCRIPT = `
const video = document.querySelector("video"), button = document.querySelector("button"), problem = document.querySelector("p");
button.onclick = () => (document.pictureInPictureElement ? document.exitPictureInPicture() : video.requestPictureInPicture()).then(() => video.play()).catch(() => { problem.hidden = false; });
video.onerror = () => { problem.textContent = "The video could not be played."; problem.hidden = false; };
if (!document.pictureInPictureEnabled) button.hidden = true;`;

// Vencord adds a button to Discord's videos, which the browser inside Discord then shows in a floating window. Phoenix
// has no browser inside, so the one of Windows does this.
export default definePhoenixPlugin({
    name: "PictureInPicture",
    description: "Reply to a message that has a video with .pip to open the video in a small window of Microsoft Edge, where one button makes it float above everything. It starts from the beginning, and the video in Discord is not paused. Works for videos that were uploaded to Discord",
    authors: ["n3k4a-Edu", "Lumap"],
    vencord: "PictureInPicture",
    settings: {
        loop: {
            type: "boolean",
            description: "Whether to make the PiP video loop or not",
            default: true
        }
    },
    stop: closePages,

    commands: [{
        name: "pip",
        description: "Opens the video of a message in a window that can float above everything",
        needsReply: true,
        async run(_args, context, { channelId, replyTo }) {
            const message = await loadMessage(context, channelId, replyTo!);
            if (!message) return NOT_LOADED;
            const video = findVideo(message);
            if (!video) return "This message has no video that was uploaded to Discord.";
            await showPage(context, {
                title: "Picture in Picture", media: "https://cdn.discordapp.com https://media.discordapp.net", script: SCRIPT,
                body: `<video src="${escapeText(video)}" controls autoplay${context.settings.loop ? " loop" : ""} style="flex: 1; min-height: 0; background: #000"></video><div class="row"><button autofocus>Picture in Picture</button></div><p role="alert" hidden>This browser does not let the video float.</p>`
            });
            return "The video opens in a window of its own.";
        }
    }]
});
