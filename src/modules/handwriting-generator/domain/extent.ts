/**
 * The smallest and largest of a list, by a loop.
 *
 * `Math.min(...values)` passes every value as an argument, and an engine runs
 * out of stack somewhere between tens and hundreds of thousands of them. A
 * shadow or a thumb in a photo is one piece of ink that size, so anything that
 * can hold a pixel per entry goes through here. JavaScriptCore (Bun, Safari)
 * gives up long before V8 does, which is why the crash was seen in one and not
 * the other.
 *
 * An empty list gives `Infinity` and `-Infinity`, as the spread would.
 */
export function lowest(values: ArrayLike<number>): number {
    let low = Infinity;

    for (let index = 0; index < values.length; index += 1) {
        if (values[index] < low) {
            low = values[index];
        }
    }

    return low;
}

export function highest(values: ArrayLike<number>): number {
    let high = -Infinity;

    for (let index = 0; index < values.length; index += 1) {
        if (values[index] > high) {
            high = values[index];
        }
    }

    return high;
}
