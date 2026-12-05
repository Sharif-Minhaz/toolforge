import { z } from "zod";

import { DEFAULT_OPTIONS } from "@/modules/extract-info/domain/constants";
import { extractInfo } from "@/modules/extract-info/domain/extract";
import { extractInputSchema } from "@/modules/extract-info/validation/extract-options";
import { INFO_KINDS, type KindResult } from "@/modules/extract-info/types";

import { defineMcpTool } from "../domain/define-tool";
import { refuseWithReason, succeed } from "../domain/result";

/** The JSON shape a caller reads: values in canonical form, with how often each appeared. */
function describeKind(result: KindResult) {
    return {
        distinct: result.distinct,
        occurrences: result.occurrences,
        items: result.items.map((item) => ({
            value: item.normalized,
            asWritten: item.written,
            count: item.count,
            ...(item.region === undefined ? {} : { region: item.region }),
        })),
    };
}

export const extractInfoScanTool = defineMcpTool({
    toolId: "extract-info",
    verb: "scan",
    title: "Extract emails, mobile numbers and numbers from text",
    description:
        "Scan text for email addresses, mobile phone numbers and plain numbers. Emails are lower-cased and de-duplicated. Bangladeshi mobile numbers (013–019) are found in every spelling — local, +880, 880, +88 01…, with spaces or hyphens, in English or Bangla digits — and written as +8801712345678; other countries' numbers need an explicit + and are returned as +<digits>. Numbers are whole numbers and decimals with grouping commas removed (1,24,500.75 becomes 124500.75); identifiers like A1042, versions and dotted dates are not counted. Each value comes with how many times it appeared and how it was written.",
    kind: "offline",
    inputSchema: z.object({
        text: extractInputSchema.describe("The text to scan, up to 1,000,000 characters"),
        internationalPhones: z
            .boolean()
            .default(DEFAULT_OPTIONS.internationalPhones)
            .describe(
                "Also find + numbers from other countries. Bangladeshi mobile numbers are always found",
            ),
    }),
    run: ({ text, internationalPhones }) => {
        const result = extractInfo(text, { internationalPhones });

        if (!result.ok) {
            return refuseWithReason("Extract information", result.reason, {});
        }

        const [email, phone, number] = INFO_KINDS.map((kind) => describeKind(result[kind]));

        return succeed(
            `${result.email.distinct} emails, ${result.phone.distinct} mobile numbers, ${result.number.distinct} numbers`,
            { emails: email, phones: phone, numbers: number },
        );
    },
});
