/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/** Reads a setting that lists ids separated by commas or spaces. */
export const idList = (text: string) => new Set(text.split(/[\s,]+/).filter(Boolean));

/** Adds to a map and drops its oldest entries, so that it cannot grow for as long as the client is open. */
export function remember<K, V>(map: Map<K, V>, key: K, value: V, limit: number) {
    map.delete(key);
    map.set(key, value);
    if (map.size > limit) map.delete(map.keys().next().value!);
}
