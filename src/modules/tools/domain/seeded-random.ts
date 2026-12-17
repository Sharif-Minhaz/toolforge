/**
 * A pseudo-random source that answers the same way twice, for anything that has
 * to be drawn at random and come back the same from the same seed.
 *
 * `sfc32` (Small Fast Counter, 32-bit) rather than an LCG or `Math.random`:
 * it is fifteen lines, passes PractRand, and has a full 128-bit state that a
 * string seed can be expanded into. `Math.random` is explicitly unseedable in
 * every JavaScript engine, which is the whole reason this file exists.
 *
 * **Not for anything that has to be unguessable.** Secrets come from
 * `random.ts`, which draws from Web Crypto.
 */

export type SeededRandom = () => number;

/**
 * `xmur3` — expands a string into four well-mixed 32-bit words.
 *
 * Seeding `sfc32` directly from a string's characters gives neighbouring seeds
 * neighbouring output, so `seed=1` and `seed=2` would produce visibly similar
 * first draws. Running the string through an avalanche hash first is what makes
 * one character's difference change everything.
 */
function expandSeed(seed: string): [number, number, number, number] {
    let h = 1_779_033_703 ^ seed.length;

    for (let index = 0; index < seed.length; index += 1) {
        h = Math.imul(h ^ seed.charCodeAt(index), 3_432_918_353);
        h = (h << 13) | (h >>> 19);
    }

    const next = (): number => {
        h = Math.imul(h ^ (h >>> 16), 2_246_822_507);
        h = Math.imul(h ^ (h >>> 13), 3_266_489_909);
        h ^= h >>> 16;

        return h >>> 0;
    };

    return [next(), next(), next(), next()];
}

/** A generator in `[0, 1)`, exactly like `Math.random` but repeatable. */
export function createSeededRandom(seed: string): SeededRandom {
    let [a, b, c, d] = expandSeed(seed);

    return () => {
        a >>>= 0;
        b >>>= 0;
        c >>>= 0;
        d >>>= 0;

        let t = (a + b) | 0;
        a = b ^ (b >>> 9);
        b = (c + (c << 3)) | 0;
        c = (c << 21) | (c >>> 11);
        d = (d + 1) | 0;
        t = (t + d) | 0;
        c = (c + t) | 0;

        return (t >>> 0) / 4_294_967_296;
    };
}

/** An integer in `[min, max]`, both ends included. */
export function randomInt(random: SeededRandom, min: number, max: number): number {
    if (max <= min) {
        return min;
    }

    return min + Math.floor(random() * (max - min + 1));
}

export function randomPick<T>(random: SeededRandom, items: readonly T[]): T | undefined {
    return items.length === 0 ? undefined : items[randomInt(random, 0, items.length - 1)];
}
