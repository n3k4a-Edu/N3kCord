/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePhoenixPlugin } from "../engine/types.ts";
import { KEYS_CODE, sharedHelper } from "./shared/keys.ts";

const NO_F1 = `${KEYS_CODE}
public class Program : PhoenixKeys {
    protected override void OnFront() { if (IsFront) Take(1, 0, 0x70); else Release(1); }
    public static void Main() { new Program().Run(); }
}`;

const helper = sharedHelper(NO_F1);

// Discord's list of shortcuts is inside Phoenix, so Windows is asked for the key before Phoenix gets it.
export default definePhoenixPlugin({
    name: "NoF1",
    description: "Stops F1 from opening Discord's help. The key does nothing while Discord Phoenix is in front and works as usual in other programs",
    authors: ["n3k4a-Edu", "Cynosphere"],
    vencord: "NoF1",
    start: helper.start,
    stop: helper.stop
});
