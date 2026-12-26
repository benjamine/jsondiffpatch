import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const cli = fileURLToPath(new URL("../bin/jsondiffpatch.js", import.meta.url));

it("applies a JSON delta to a separate output file", ({ onTestFinished }) => {
	const cwd = mkdtempSync(join(tmpdir(), "jsondiffpatch-"));
	onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));
	const original = '{"name":"before"}';
	writeFileSync(join(cwd, "original.json"), original);
	writeFileSync(join(cwd, "delta.json"), '[{"name":"before"},["after"]]');

	const result = spawnSync(
		process.execPath,
		[cli, "patch", "original.json", "delta.json", "output.json"],
		{ cwd, encoding: "utf8" },
	);

	expect(result.status, result.stderr).toBe(0);
	expect(result.stdout).toBe("");
	expect(JSON.parse(readFileSync(join(cwd, "output.json"), "utf8"))).toEqual([
		"after",
	]);
	expect(readFileSync(join(cwd, "original.json"), "utf8")).toBe(original);
});
