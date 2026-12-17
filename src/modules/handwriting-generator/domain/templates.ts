import { CHART_KINDS, type WritingLanguage } from "../types";
import { isMostlyBangla } from "./align";
import { splitUnits } from "./units";

/*
 * What the Add buttons put in the text box. Kept here and not in the message
 * catalogues, because it has to match the language being written, which is not
 * always the language of the site: a Bangla letter gets a Bangla chart.
 */

export const TEMPLATES = ["table", ...CHART_KINDS] as const;

export type Template = (typeof TEMPLATES)[number];

const TEXTS: Readonly<Record<WritingLanguage, Readonly<Record<Template | "example", string>>>> = {
    eng: {
        table: [
            "| Day | Hours | Note |",
            "| --- | --- | --- |",
            "| Sunday | 3 | revision |",
            "| Monday | 2 | new chapter |",
        ].join("\n"),
        pie: [
            "```pie Where the day goes",
            "Sleep: 8",
            "Class: 6",
            "Study: 4",
            "Other: 6",
            "```",
        ].join("\n"),
        doughnut: [
            "```doughnut Monthly budget",
            "Rent: 45",
            "Food: 30",
            "Travel: 15",
            "Books: 10",
            "```",
        ].join("\n"),
        bar: ["```bar Rainfall (cm)", "May: 27", "June: 34", "July: 42", "August: 31", "```"].join(
            "\n",
        ),
        line: [
            "```line Temperature",
            "6 am: 22",
            "9 am: 26",
            "Noon: 31",
            "3 pm: 33",
            "6 pm: 28",
            "```",
        ].join("\n"),
        area: [
            "```area Visitors",
            "Mon: 12",
            "Tue: 18",
            "Wed: 15",
            "Thu: 24",
            "Fri: 30",
            "```",
        ].join("\n"),
        scatter: [
            "```scatter Height and weight",
            "150: 45",
            "156: 52",
            "160: 54",
            "167: 63",
            "172: 70",
            "```",
        ].join("\n"),
        example: [
            "# Field notes, week three",
            "The river rose by forty centimetres after the rain, and the small bridge was closed for two days.",
            "- Check the gauge every morning",
            "- Ask about the boat",
            "",
            "| Day | Level (cm) | Remark |",
            "| --- | --- | --- |",
            "| Sunday | 112 | calm, clear sky |",
            "| Monday | 148 | heavy rain all night |",
            "",
            "```pie Where the time went",
            "Reading: 40",
            "Walking: 25",
            "Boat: 20",
            "Tea: 15",
            "```",
        ].join("\n"),
    },
    ben: {
        table: [
            "| দিন | ঘণ্টা | মন্তব্য |",
            "| --- | --- | --- |",
            "| রবি | ৩ | পড়া ঝালাই |",
            "| সোম | ২ | নতুন অধ্যায় |",
        ].join("\n"),
        pie: ["```pie দিন কাটে যেভাবে", "ঘুম: ৮", "ক্লাস: ৬", "পড়া: ৪", "অন্য: ৬", "```"].join(
            "\n",
        ),
        doughnut: [
            "```doughnut মাসের খরচ",
            "ভাড়া: ৪৫",
            "খাবার: ৩০",
            "যাতায়াত: ১৫",
            "বই: ১০",
            "```",
        ].join("\n"),
        bar: ["```bar বৃষ্টি (সেমি)", "মে: ২৭", "জুন: ৩৪", "জুলাই: ৪২", "আগস্ট: ৩১", "```"].join(
            "\n",
        ),
        line: ["```line তাপমাত্রা", "সকাল: ২২", "দুপুর: ৩১", "বিকাল: ৩৩", "রাত: ২৬", "```"].join(
            "\n",
        ),
        area: [
            "```area দর্শক",
            "রবি: ১২",
            "সোম: ১৮",
            "মঙ্গল: ১৫",
            "বুধ: ২৪",
            "বৃহঃ: ৩০",
            "```",
        ].join("\n"),
        scatter: [
            "```scatter উচ্চতা ও ওজন",
            "১৫০: ৪৫",
            "১৫৬: ৫২",
            "১৬০: ৫৪",
            "১৬৭: ৬৩",
            "১৭২: ৭০",
            "```",
        ].join("\n"),
        example: [
            "# মাঠের নোট, তৃতীয় সপ্তাহ",
            "বৃষ্টির পর নদীর পানি চল্লিশ সেন্টিমিটার বেড়েছে, আর ছোট সেতুটি দুই দিন বন্ধ ছিল।",
            "- রোজ সকালে মাপ দেখা",
            "- নৌকার খোঁজ নেওয়া",
            "",
            "| দিন | পানি (সেমি) | মন্তব্য |",
            "| --- | --- | --- |",
            "| রবি | ১১২ | শান্ত, পরিষ্কার আকাশ |",
            "| সোম | ১৪৮ | সারা রাত বৃষ্টি |",
            "",
            "```pie সময় গেল কোথায়",
            "পড়া: ৪০",
            "হাঁটা: ২৫",
            "নৌকা: ২০",
            "চা: ১৫",
            "```",
        ].join("\n"),
    },
};

/**
 * The language a page is being written in: that of its text, or before there is
 * any, that of the photo's letters, and failing both the reader's own.
 */
export function languageOf(
    text: string,
    photoLetters: readonly string[],
    fallback: WritingLanguage,
): WritingLanguage {
    for (const units of [splitUnits(text), photoLetters]) {
        if (units.some((unit) => /\p{L}/u.test(unit))) {
            return isMostlyBangla(units) ? "ben" : "eng";
        }
    }

    return fallback;
}

export function templateText(template: Template | "example", language: WritingLanguage): string {
    return TEXTS[language][template];
}
