import { describe, expect, it } from "vitest";
import * as jsondiffpatch from "../src/index.js";

const own = (object: object, name: string) =>
	Object.prototype.hasOwnProperty.call(object, name);

describe.each(["constructor", "toString", "valueOf", "hasOwnProperty"])(
	"own data property %s",
	(name) => {
		it("reports additions and round-trips them", () => {
			const left = { stable: true };
			const right = { stable: true, [name]: { value: "new" } };
			const delta = jsondiffpatch.diff(left, right);

			expect(delta).toEqual({ [name]: [{ value: "new" }] });
			const patched = jsondiffpatch.patch(jsondiffpatch.clone(left), delta);
			expect(patched).toEqual(right);
			expect(own(patched as object, name)).toBe(true);
			const unpatched = jsondiffpatch.unpatch(
				jsondiffpatch.clone(right),
				delta,
			);
			expect(unpatched).toEqual(left);
			expect(own(unpatched as object, name)).toBe(false);
		});

		it("reports removals and round-trips them", () => {
			const left = { stable: true, [name]: "old" };
			const right = { stable: true };
			const delta = jsondiffpatch.diff(left, right);

			expect(delta).toEqual({ [name]: ["old", 0, 0] });
			const patched = jsondiffpatch.patch(jsondiffpatch.clone(left), delta);
			expect(patched).toEqual(right);
			expect(own(patched as object, name)).toBe(false);
			const unpatched = jsondiffpatch.unpatch(
				jsondiffpatch.clone(right),
				delta,
			);
			expect(unpatched).toEqual(left);
			expect(own(unpatched as object, name)).toBe(true);
		});

		it("still compares own values on both sides", () => {
			expect(jsondiffpatch.diff({ [name]: "old" }, { [name]: "new" })).toEqual({
				[name]: ["old", "new"],
			});
		});
	},
);

it("ignores inherited values on either side of an own data property", () => {
	const inherited = Object.create({ status: "inherited" });
	const explicit = { status: "own" };

	expect(jsondiffpatch.diff(inherited, explicit)).toEqual({ status: ["own"] });
	expect(jsondiffpatch.diff(explicit, inherited)).toEqual({
		status: ["own", 0, 0],
	});
});

it("does not read inherited getters when comparing own data properties", () => {
	const inherited = Object.create(null, {
		name: {
			get() {
				throw new Error("inherited getter must not be read");
			},
		},
	});
	const left = Object.create(inherited);
	const right = { name: "own" };

	expect(jsondiffpatch.diff(left, right)).toEqual({ name: ["own"] });
	expect(jsondiffpatch.diff(right, left)).toEqual({ name: ["own", 0, 0] });
});

it("keeps property filters and undefined own values working", () => {
	const filtered = jsondiffpatch.create({
		propertyFilter: (name) => name !== "toString",
	});
	expect(filtered.diff({}, { toString: "ignored" })).toBeUndefined();
	expect(filtered.diff({ toString: "ignored" }, {})).toBeUndefined();
	expect(
		jsondiffpatch.diff({ constructor: undefined }, { constructor: "new" }),
	).toEqual({
		constructor: ["new"],
	});
});
