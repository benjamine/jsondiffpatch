import { describe, expect, it } from "vitest";
import type { TextDiffDelta } from "../src/types.js";
import { create } from "../src/with-text-diffs.js";

describe("text patch reversal", () => {
	const instance = create();
	const unchanged = "unchanged ".repeat(100);

	it.each([
		[
			`${"deleted ".repeat(150)}${unchanged}old ending`,
			`${unchanged}new ending`,
		],
		[
			`old start ${unchanged}old ending`,
			`${"added ".repeat(250)}${unchanged}new ending`,
		],
		[
			`${"deleted ".repeat(150)}${unchanged}middle ${unchanged}old ending`,
			`${unchanged}${"added ".repeat(100)}${unchanged}new ending`,
		],
	])(
		"preserves later hunk positions when reversing length changes",
		(left, right) => {
			const delta = instance.diff(left, right) as TextDiffDelta;
			expect(delta[2]).toBe(2);
			expect(delta[0].match(/^@@/gm)?.length).toBeGreaterThan(1);
			expect(instance.patch(left, delta)).toBe(right);
			const reversed = instance.reverse(delta);
			expect(instance.patch(right, reversed)).toBe(left);
			expect(instance.unpatch(right, delta)).toBe(left);
			expect(instance.reverse(reversed)).toEqual(delta);
		},
	);
});
