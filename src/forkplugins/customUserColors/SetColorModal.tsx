/*
 * Vencord, a Discord client mod
 * Copyright (c) 2025 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// From Vencord Arabic, https://github.com/viciouscal/Vencord at 6ac77e829. Changed by n3k4a-Edu for N3kCord in 2026

import { set } from "@api/DataStore";
import { Heading } from "@components/Heading";
import { classNameFactory } from "@utils/css";
import type { RenderModalProps } from "@vencord/discord-types";
import { ColorPicker, Modal, useState } from "@webpack/common";

import { colors, DATASTORE_KEY } from "./index";

const cl = classNameFactory("vc-customColors-");

export function SetColorModal({ id, modalProps }: { id: string, modalProps: RenderModalProps; }) {
    const initialColor = colors[id] ? parseInt(colors[id], 16) : 0x05afff;

    const [colorPickerColor, setColorPickerColor] = useState(initialColor);

    function setUserColor(color: number) {
        setColorPickerColor(color);
    }

    function handleKey(e: React.KeyboardEvent) {
        if (e.key === "Enter")
            saveUserColor();
    }

    async function saveUserColor() {
        colors[id] = colorPickerColor.toString(16).padStart(6, "0");
        await set(DATASTORE_KEY, colors);
        modalProps.onClose();
    }

    async function deleteUserColor() {
        delete colors[id];
        await set(DATASTORE_KEY, colors);
        modalProps.onClose();
    }

    return (
        <Modal
            {...modalProps}
            title="Name color"
            actions={[
                { text: "Remove", variant: "critical-primary", onClick: deleteUserColor },
                { text: "Save", variant: "primary", onClick: saveUserColor }
            ]}
        >
            <section className={cl("modal-content")} onKeyDown={handleKey}>
                <Heading>Pick a color</Heading>
                <ColorPicker
                    color={colorPickerColor}
                    onChange={setUserColor}
                    showEyeDropper={false}
                />
            </section>
        </Modal>
    );
}
