/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { OverlayItem } from "../engine/types.ts";

/** An item and a name for it that no other plugin's item has. */
export interface KeyedItem extends OverlayItem { key: string; }
export interface Point { x: number; y: number; }
