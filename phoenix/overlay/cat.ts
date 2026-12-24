/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { Point } from "./items.ts";

// Drawn for N3kCord. The pictures of the original oneko have no licence that is clear enough to ship them.
const COLORS: Record<string, string> = { "#": "#1e1f22", o: "#f2f3f5", p: "#f0a6b4", z: "#b5bac1" };
const SIZE = 16;
const POSES = {
    sit: `
................
...##......##...
..#oo#....#oo#..
..#opo####opo#..
..#oooooooooo#..
..#oo#oooo#oo#..
..#oo#oooo#oo#..
..#ooooppoooo#..
...##oooooo##...
...#oooooooo#.#.
...#oooooooo##o#
..#oooooooooo#o#
..#oo#oooo#oo#o#
..#oo#oooo#oo##.
..############..
................`,
    stretch: `
................
................
.........##..##.
.##......#o##o#.
#o#......#oooo#.
#o#......#oo#o##
#oo#######ooooo#
.#ooooooooooopp#
.#ooooooooooo##.
.#oooooooooo#...
.#oooooooooo#...
.#oo#####oooo#..
#oo#.....##ooo#.
#o#........#oo#.
###.........###.
................`,
    gather: `
................
................
##.......##..##.
#o#......#o##o#.
#o#......#oooo#.
.#o#.....#oo#o##
.#oo######ooooo#
.#ooooooooooopp#
.#ooooooooooo##.
.#oooooooooo#...
.#oooooooooo#...
..#ooo####ooo#..
...#oo#..#oo#...
...#oo#..#oo#...
...####..####...
................`,
    up: `
................
....##....##....
...#oo#..#oo#...
...#oo####oo#...
...#oooooooo#...
...#oooooooo#...
...#oooooooo#...
....#oooooo#....
...#ooo##ooo#...
...#ooo#o#oo#...
...#ooo#o#oo#...
...#oo#o#ooo#...
...#oo#o#ooo#...
...#oo#####o#...
...#oo#...###...
....##..........`,
    down: `
................
....##....##....
...#po#..#op#...
...#oo####oo#...
...#oooooooo#...
...#o#oooo#o#...
...#o#oooo#o#...
...#oooppooo#...
....########....
...#oooooooo#...
...#oooooooo#...
...#oooooooo#...
...#oo#####o#...
...#oo#...###...
....##..........
................`,
    sleep: `
................
...........zzz..
.............z..
............z...
...........zzz..
................
..##...##.......
.#oo###oo#####..
.#ooooooo#oooo#.
.#o##o##o#ooooo#
.#oooppoo#ooooo#
..#ooooo#oooooo#
..#######ooooo#.
.#oooooooooooo#.
..############..
................`
};
type Pose = keyof typeof POSES;

const TICK_MS = 100;
const STEP = 10;
/** How far from the pointer it sits down. */
const NEAR = 48;
const SURPRISED_TICKS = 3;
const SLEEPY_TICKS = 80;

/** The cat runs after the point that `target` gives, inside its parent element. Returns a function that removes it. */
export function startCat(parent: HTMLElement, target: () => Point | null) {
    const canvas = document.createElement("canvas");
    canvas.className = "cat";
    canvas.width = canvas.height = SIZE;
    parent.append(canvas);
    const paint = canvas.getContext("2d")!;
    const at: Point = { x: SIZE * 2, y: SIZE * 2 };
    let tick = 0, resting = SLEEPY_TICKS, last: Point = at;

    function draw(pose: Pose, isMirrored: boolean) {
        paint.setTransform(isMirrored ? -1 : 1, 0, 0, 1, isMirrored ? SIZE : 0, 0);
        paint.clearRect(0, 0, SIZE, SIZE);
        POSES[pose].trim().split("\n").forEach((row, y) => [...row].forEach((pixel, x) => {
            if (pixel === ".") return;
            paint.fillStyle = COLORS[pixel];
            paint.fillRect(x, y, 1, 1);
        }));
        canvas.dataset.pose = pose;
        canvas.style.transform = `translate(${at.x - SIZE}px, ${at.y - SIZE}px)`;
    }

    function step() {
        tick++;
        last = target() ?? last;
        const dx = last.x - at.x, dy = last.y - at.y, distance = Math.hypot(dx, dy);
        const isFlipped = tick % 2 === 0;
        if (distance < NEAR) {
            resting++;
            return draw(resting > SLEEPY_TICKS ? "sleep" : "sit", false);
        }
        if (resting > SURPRISED_TICKS) resting = SURPRISED_TICKS;
        if (resting > 0) {
            resting--;
            return draw("sit", false);
        }
        at.x += dx / distance * STEP;
        at.y += dy / distance * STEP;
        // Its window can have become smaller
        at.x = Math.max(SIZE, Math.min(parent.clientWidth - SIZE, at.x));
        at.y = Math.max(SIZE, Math.min(parent.clientHeight - SIZE, at.y));
        if (Math.abs(dx) * 2 > Math.abs(dy)) draw(isFlipped ? "stretch" : "gather", dx < 0);
        else draw(dy < 0 ? "up" : "down", isFlipped);
    }

    step();
    const timer = setInterval(step, TICK_MS);
    return () => {
        clearInterval(timer);
        canvas.remove();
    };
}
