"use client";

import { useEffect, useState } from "react";

import { describeError, logEvent } from "@/modules/observability/domain/logger";
import { SAMPLE_X_HEIGHT } from "../domain/constants";
import { loadFontHand, type FontHand } from "../domain/font-hand";
import { layoutDocument, pageGeometry } from "../domain/layout";
import { lettersNeeded, lettersToBorrow, spellerFor } from "../domain/letters";
import { strokeWidthOf } from "../domain/samples";
import { unitsOf } from "../domain/text-units";
import type { DocumentBlock, GlyphSample, PageGeometry, PageInk, WritingOptions } from "../types";
import { HAND_FAMILIES } from "./hand-fonts";

/** A biro's line, for a page with neither a photo nor a font to measure. */
const PLAIN_STROKE = SAMPLE_X_HEIGHT * 0.15;

export type WrittenPages = {
    readonly pages: readonly PageInk[];
    readonly geometry: PageGeometry;
    /** Letters taken from the font because no photo has them. */
    readonly borrowed: readonly string[];
    /** How many different letters the text is written with, borrowed or not. */
    readonly needed: number;
    readonly missing: readonly string[];
    readonly cut: boolean;
    /** Whether a typeface could not be fetched, so some letters are left out. */
    readonly fontFailed: boolean;
    /** What was asked for, so a page is never drawn with newer settings than it was laid out for. */
    readonly options: WritingOptions;
    readonly seed: string;
};

type WriteInput = {
    readonly blocks: readonly DocumentBlock[];
    readonly options: WritingOptions;
    readonly samples: ReadonlyMap<string, readonly GlyphSample[]>;
    readonly seed: string;
};

async function write({ blocks, options, samples, seed }: WriteInput): Promise<WrittenPages> {
    const pen = strokeWidthOf([...samples.values()].flat());
    const owned = new Set(samples.keys());
    const needed = lettersNeeded(unitsOf(blocks), owned).length;
    const borrowed = lettersToBorrow(unitsOf(blocks), owned);
    let fonts: FontHand = { glyphs: new Map(), stroke: null };
    let fontFailed = false;

    try {
        fonts = await loadFontHand(
            borrowed,
            {
                latin: HAND_FAMILIES[options.latinHand],
                bangla: HAND_FAMILIES[options.banglaHand],
            },
            pen,
        );
    } catch (caught) {
        logEvent("warn", "handwriting.font_failed", { error: describeError(caught) });
        fontFailed = true;
    }

    const { pages, missing, cut } = layoutDocument({
        blocks,
        options,
        seed,
        spell: spellerFor(samples),
        stroke: pen ?? fonts.stroke ?? PLAIN_STROKE,
        glyphs: (unit) => {
            const own = samples.get(unit);

            if (own !== undefined) {
                return own;
            }

            const lent = fonts.glyphs.get(unit);

            return lent === undefined ? [] : [lent];
        },
    });

    return {
        pages,
        geometry: pageGeometry(options),
        borrowed: borrowed.filter((unit) => fonts.glyphs.has(unit)),
        needed,
        missing,
        cut,
        fontFailed,
        options,
        seed,
    };
}

/** Lays the document out again whenever anything it depends on settles. `null` until the first time. */
export function useWrittenPages({ blocks, options, samples, seed }: WriteInput) {
    const [written, setWritten] = useState<WrittenPages | null>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        let current = true;

        write({ blocks, options, samples, seed })
            .then((next) => {
                // A slower font can land after a later change; only the last one counts.
                if (current) {
                    setWritten(next);
                    setFailed(false);
                }
            })
            .catch((caught: unknown) => {
                logEvent("error", "handwriting.layout_failed", { error: describeError(caught) });

                if (current) {
                    setFailed(true);
                }
            });

        return () => {
            current = false;
        };
    }, [blocks, options, samples, seed]);

    return { written, failed } as const;
}
