import { afterEach, describe, expect, test } from "@jest/globals";

import { formatNumber } from "../../src/text/format-number.js";

afterEach(() => {
    document.documentElement.removeAttribute("lang");
});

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

    test.each(["de", "", "not a language"])("keeps the options for %j", (language) => {
        document.documentElement.lang = language;

        expect(formatNumber(28, { minimumFractionDigits: 1 })).toMatch(/^28[.,]0$/);
    });
});
