import { describe, expect, test } from "@jest/globals";

import { formatNumber } from "../../src/text/format-number.js";

describe("formatNumber", () => {
    test.each([
        ["de", "1.526,5"],
        ["en-US", "1,526.5"],
    ])("uses the page language %s", (language, expected) => {
        document.documentElement.lang = language;

        expect(formatNumber(1526.5)).toBe(expected);
    });

    test.each(["", "not a language"])("falls back to the browser language for %j", (language) => {
        document.documentElement.lang = language;

        expect(formatNumber(1526.5)).toBe((1526.5).toLocaleString());
    });

    test.each([
        ["de", "de"],
        ["", undefined],
        ["not a language", undefined],
    ])("keeps the options for %j", (language, locale) => {
        document.documentElement.lang = language;
        const options = { minimumFractionDigits: 1 };

        expect(formatNumber(28, options)).toBe((28).toLocaleString(locale, options));
        expect(formatNumber(28, options)).not.toBe(formatNumber(28));
    });
});
