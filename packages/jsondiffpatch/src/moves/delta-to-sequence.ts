type Move = {
	from: number;
	to: number;
};

type IndexDelta = {
	from: number;
	to: number;
};

/**
 * Translate simultaneous position deltas into sequential JSONPatch moves.
 * Items not listed in indexDelta retain their relative order.
 */
export const moveOpsFromPositionDeltas = (indexDelta: IndexDelta[]) => {
	const ops: Move[] = [];
	const pending = indexDelta.map((delta) => ({ ...delta }));
	pending.sort((a, b) => a.from - b.from);

	while (pending.length > 0) {
		// Place items in destination order. Previously placed items and items
		// without a delta then have the same relative order as in the result.
		let nextIndex = 0;
		for (let i = 1; i < pending.length; i++) {
			if (
				(pending[i] as IndexDelta).to < (pending[nextIndex] as IndexDelta).to
			) {
				nextIndex = i;
			}
		}
		const next = pending.splice(nextIndex, 1)[0] as IndexDelta;
		let to = next.to;

		// Account for removing this item, then skip pending items while
		// locating its destination. Those items will be removed and placed
		// later, so they must not count towards its final index.
		for (const delta of pending) {
			if (next.from < delta.from) delta.from--;
			if (delta.from <= to) to++;
		}

		if (next.from !== to) ops.push({ from: next.from, to });

		// Account for insertion. Remaining source positions stay sorted.
		for (const delta of pending) {
			if (to <= delta.from) delta.from++;
		}
	}

	return ops;
};
