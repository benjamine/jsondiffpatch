import clone from "../clone.js";
import type { Op } from "./jsonpatch.js";

// complete implementation of JSON-Patch (RFC 6902) apply
export type JsonPatchOp =
	| Op
	| {
			op: "copy";
			from: string;
			path: string;
	  }
	| {
			op: "test";
			path: string;
			value: unknown;
	  };

/**
 * an implementation of JSON-Patch (RFC 6902) apply.
 *
 * this is atomic (if any errors occur, a rollback is performed before return)
 *
 * Note: this is used for testing to ensure the JSON-Patch formatter output is correct
 *
 * @param target an object to patch (this object will be modified, clone first if you want to avoid mutation)
 * @param patch a JSON-Patch procuded by jsondiffpatch jsonpatch formatter
 * (this is a subset of the whole spec, supporting only add, remove, replace and move operations)
 * @returns
 */
export const applyJsonPatchRFC6902 = (
	target: unknown,
	patch: JsonPatchOp[],
) => {
	const log: {
		op: JsonPatchOp;
		result?: unknown;
	}[] = [];

	for (const op of patch) {
		try {
			switch (op.op) {
				case "add":
					log.push({ result: add(target, op.path, op.value), op });
					break;
				case "remove":
					log.push({ result: remove(target, op.path), op });
					break;
				case "replace":
					log.push({ result: replace(target, op.path, op.value), op });
					break;
				case "move":
					log.push({ result: move(target, op.path, op.from), op });
					break;
				case "copy":
					log.push({ result: copy(target, op.path, op.from), op });
					break;
				case "test":
					log.push({ result: test(target, op.path, op.value), op });
					break;
				default:
					op satisfies never;
					throw new Error(
						`operation not recognized: ${JSON.stringify(op as unknown)}`,
					);
			}
		} catch (error) {
			rollback(
				target,
				log,
				error instanceof Error ? error : new Error(String(error)),
			);
			throw error;
		}
	}
};

const rollback = (
	target: unknown,
	log: {
		op: JsonPatchOp;
		result?: unknown;
	}[],
	patchError: Error,
) => {
	try {
		for (const { op, result } of log.reverse()) {
			switch (op.op) {
				case "add":
				case "copy":
					unadd(target, op.path, result);
					break;
				case "remove":
					add(target, op.path, result);
					break;
				case "replace":
					replace(target, op.path, result);
					break;
				case "move": {
					const value = get(target, op.path);
					unadd(target, op.path, result);
					try {
						add(target, op.from, value);
					} catch (error) {
						// 2nd step failed, rollback 1st step
						add(target, op.path, value);
						throw error;
					}
					break;
				}
				case "test":
					// test op does not change the target
					break;
				default:
					op satisfies never;
					throw new Error(
						`operation not recognized: ${JSON.stringify(op as unknown)}`,
					);
			}
		}
	} catch (error) {
		// this is unexpected, the rollback should not fail, target might be in an inconsistent state
		const message = (error instanceof Error ? error : new Error(String(error)))
			.message;
		throw new Error(
			`patch failed (${patchError.message}), and rollback failed too (${message}), target might be in an inconsistent state`,
		);
	}
};

const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

// see https://datatracker.ietf.org/doc/html/rfc6902#appendix-A.14
function parsePathFromRFC6902(
	path: string,
	opts: { safe: false },
): string[] | null;
function parsePathFromRFC6902(path: string, opts?: { safe?: true }): string[];
function parsePathFromRFC6902(
	path: string,
	{ safe = true }: { safe?: boolean } = {},
): string[] | null {
	if (typeof path !== "string") return path;
	if (path.substring(0, 1) !== "/") {
		throw new Error("JSONPatch paths must start with '/'");
	}
	const parts = path
		.slice(1)
		.split("/")
		.map((part) =>
			part.indexOf("~") === -1
				? part
				: part.replace(/~1/g, "/").replace(/~0/g, "~"),
		);
	for (const part of parts) {
		if (UNSAFE_KEYS.has(part)) {
			if (!safe) return null;
			throw new Error(
				`JSONPatch path segment "${part}" is not allowed (prototype pollution)`,
			);
		}
	}
	return parts;
}

const get = (obj: unknown, path: string | string[]): unknown => {
	const parts = Array.isArray(path) ? path : parsePathFromRFC6902(path);
	return parts.reduce((acc, key) => {
		if (Array.isArray(acc)) {
			const index = Number.parseInt(key, 10);
			if (index < 0 || index > acc.length - 1) {
				throw new Error(
					`cannot find /${parts.join("/")} in ${JSON.stringify(
						obj,
					)} (index out of bounds)`,
				);
			}
			return acc[index];
		}
		if (typeof acc !== "object" || acc === null || !(key in acc)) {
			throw new Error(
				`cannot find /${parts.join("/")} in ${JSON.stringify(obj)}`,
			);
		}
		if (key in acc) {
			return (acc as Record<string, unknown>)[key];
		}
	}, obj);
};

const add = (obj: unknown, path: string, value: unknown) => {
	// see https://datatracker.ietf.org/doc/html/rfc6902#section-4.1
	// Silently skip operations on unsafe paths (prototype pollution prevention).
	const parts = parsePathFromRFC6902(path, { safe: false });
	if (parts === null) return;
	const last = parts.pop() as string;
	const parent = get(obj, parts);
	if (Array.isArray(parent)) {
		const index = last === "-" ? parent.length : Number.parseInt(last, 10);
		if (Number.isNaN(index) || index < 0 || index > parent.length) {
			throw new Error(
				`cannot set /${parts.concat([last]).join("/")} in ${JSON.stringify(
					obj,
				)} (index out of bounds)`,
			);
		}
		// insert at index
		parent.splice(index, 0, clone(value));
		return;
	}
	if (last === "-") {
		throw new Error("JSONPatch 'add' with '-' requires array target");
	}
	if (typeof parent !== "object" || parent === null) {
		throw new Error(
			`cannot set /${parts.concat([last]).join("/")} in ${JSON.stringify(obj)}`,
		);
	}

	/// set (or update) property
	const existing = (parent as Record<string, unknown>)[last];
	(parent as Record<string, unknown>)[last] = clone(value);
	return existing;
};

const remove = (obj: unknown, path: string) => {
	// see https://datatracker.ietf.org/doc/html/rfc6902#section-4.2
	const parts = parsePathFromRFC6902(path);
	const last = parts.pop() as string;
	if (last === "-") {
		throw new Error("JSONPatch 'remove' path cannot end with '-'");
	}
	const parent = get(obj, parts);
	if (Array.isArray(parent)) {
		const index = Number.parseInt(last, 10);
		if (index < 0 || index > parent.length - 1) {
			throw new Error(
				`cannot delete /${parts.concat([last]).join("/")} from ${JSON.stringify(
					obj,
				)} (index out of bounds)`,
			);
		}
		// remove from index
		return parent.splice(index, 1)[0] as unknown;
	}
	if (typeof parent !== "object" || parent === null) {
		throw new Error(
			`cannot delete /${parts.concat([last]).join("/")} from ${JSON.stringify(
				obj,
			)}`,
		);
	}
	// remove property
	const existing = (parent as Record<string, unknown>)[last];
	delete (parent as Record<string, unknown>)[last];
	return existing;
};

const unadd = (obj: unknown, path: string, previousValue: unknown) => {
	// used for rollbacks,
	// this is the reverse of add
	// (similar to remove, but it can also restore previous property value)
	const parts = parsePathFromRFC6902(path);
	const last = parts.pop() as string;
	const parent = get(obj, parts);
	if (Array.isArray(parent)) {
		const index = last === "-" ? parent.length - 1 : Number.parseInt(last, 10);
		if (Number.isNaN(index) || index < 0 || index > parent.length - 1) {
			throw new Error(
				`cannot un-add (rollback) /${parts
					.concat([last])
					.join("/")} from ${JSON.stringify(obj)} (index out of bounds)`,
			);
		}
		// remove from index
		parent.splice(index, 1);
		return;
	}
	if (typeof parent !== "object" || parent === null) {
		throw new Error(
			`cannot un-add (rollback) /${parts
				.concat([last])
				.join("/")} from ${JSON.stringify(obj)}`,
		);
	}
	// remove property
	delete (parent as Record<string, unknown>)[last];
	if (previousValue !== undefined) {
		(parent as Record<string, unknown>)[last] = previousValue;
	}
};

const replace = (obj: unknown, path: string, value: unknown) => {
	// see https://datatracker.ietf.org/doc/html/rfc6902#section-4.3
	const parts = parsePathFromRFC6902(path);
	const last = parts.pop() as string;
	if (last === "-") {
		throw new Error("JSONPatch 'replace' path cannot end with '-'");
	}
	const parent = get(obj, parts);
	if (Array.isArray(parent)) {
		const index = Number.parseInt(last, 10);
		if (index < 0 || index > parent.length - 1) {
			throw new Error(
				`cannot replace /${parts.concat([last]).join("/")} in ${JSON.stringify(
					obj,
				)} (index out of bounds)`,
			);
		}
		// replace at index
		const existing = parent[index] as unknown;
		parent[index] = clone(value);
		return existing;
	}
	if (typeof parent !== "object" || parent === null) {
		throw new Error(
			`cannot replace /${parts.concat([last]).join("/")} in ${JSON.stringify(
				obj,
			)}`,
		);
	}

	/// replace property value
	const existing = (parent as Record<string, unknown>)[last];
	(parent as Record<string, unknown>)[last] = clone(value);
	return existing;
};

const move = (obj: unknown, path: string, from: string) => {
	// see https://datatracker.ietf.org/doc/html/rfc6902#section-4.4
	// '-' is only valid for add
	const pathLast = parsePathFromRFC6902(path).slice(-1)[0];
	if (pathLast === "-") {
		throw new Error("JSONPatch 'move' path cannot end with '-'");
	}
	const value = remove(obj, from);
	try {
		return add(obj, path, value);
	} catch (error) {
		// 2nd step failed, rollback 1st step. keep this 2-step operation atomic
		add(obj, from, value);
		throw error;
	}
};

const copy = (obj: unknown, path: string, from: string) => {
	// see https://datatracker.ietf.org/doc/html/rfc6902#section-4.5
	// '-' is only valid for add
	const pathLast = parsePathFromRFC6902(path).slice(-1)[0];
	if (pathLast === "-") {
		throw new Error("JSONPatch 'copy' path cannot end with '-'");
	}
	const value = get(obj, from);
	return add(obj, path, clone(value));
};

const test = (obj: unknown, path: string, value: unknown): void => {
	// see https://datatracker.ietf.org/doc/html/rfc6902#section-4.5
	const last = parsePathFromRFC6902(path).slice(-1)[0];
	if (last === "-") {
		throw new Error("JSONPatch 'test' path cannot end with '-'");
	}
	const actualValue = get(obj, path);
	if (JSON.stringify(value) !== JSON.stringify(actualValue)) {
		throw new Error(
			`test failed for /${path} in ${JSON.stringify(
				obj,
			)} (expected: ${JSON.stringify(value)}, found: ${JSON.stringify(
				actualValue,
			)})`,
		);
	}
};
