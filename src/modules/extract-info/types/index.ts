/** What the tool looks for. A literal union so `kinds.<id>` message keys stay checkable. */
export const INFO_KINDS = ["email", "phone", "number"] as const;

export type InfoKind = (typeof INFO_KINDS)[number];

/** Where a mobile number is from: Bangladesh's own plan, or any other country's `+` number. */
export type PhoneRegion = "bd" | "international";

export type ExtractOptions = {
    /** Also find `+`-prefixed numbers from other countries. Bangladeshi mobiles are always found. */
    readonly internationalPhones: boolean;
};

/** One thing found, with how many times it appeared. */
export type Found = {
    /** The canonical form: lower-case email, `+8801…` phone, grouping stripped from a number. */
    readonly normalized: string;
    /** The first spelling met in the text, with Bangla digits and separators as written. */
    readonly written: string;
    readonly count: number;
    /** Phone numbers only. */
    readonly region?: PhoneRegion;
};

export type KindResult = {
    /** Distinct values, in order of first appearance, capped at `MAX_LISTED`. */
    readonly items: readonly Found[];
    /** Distinct values in all, including any past the cap. */
    readonly distinct: number;
    /** Occurrences in all, repeats included. */
    readonly occurrences: number;
};

export type ExtractionSuccess = {
    readonly ok: true;
    readonly email: KindResult;
    readonly phone: KindResult;
    readonly number: KindResult;
};

export type ExtractionFailure = {
    readonly ok: false;
    readonly reason: "too_long";
};

export type ExtractInfoResult = ExtractionSuccess | ExtractionFailure;

export type ExportFormat = "csv" | "txt";

export type ExportRequest = {
    readonly result: ExtractionSuccess;
    readonly format: ExportFormat;
    /** Injected so exported filenames are deterministic in tests. */
    readonly generatedAt: Date;
};
