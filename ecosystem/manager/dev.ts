/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Runs the manager from a checkout, without the desktop window. Usage: node ecosystem/manager/dev.ts
import { startManager } from "./server.ts";

console.log(`Manager: ${(await startManager(Number(process.env.VENCORD_FORK_PORT ?? 0))).url}`);
