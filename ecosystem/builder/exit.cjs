/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Loaded into Vencord's build. Prints its result, so that the app does not have to wait for the process to end.
process.on("exit", code => require("node:fs").writeSync(1, `\nBUILD RESULT ${code}\n`));
