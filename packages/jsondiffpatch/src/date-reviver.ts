// use as 2nd parameter for JSON.parse to revive Date instances
export default function dateReviver(_key: string, value: unknown) {
	if (typeof value !== "string") {
		return value;
	}
	const parts =
		/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d*))?(Z|[+-]\d{2}:\d{2})$/.exec(
			value,
		);
	if (!parts) {
		return value;
	}
	// Normalize fractional seconds to the three digits in the ECMAScript date format.
	const milliseconds = `${parts[2] ?? ""}000`.slice(0, 3);
	const date = new Date(`${parts[1]}.${milliseconds}${parts[3]}`);
	return Number.isNaN(date.getTime()) ? value : date;
}
