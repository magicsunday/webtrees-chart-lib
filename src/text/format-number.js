/**
 * This file is part of the package magicsunday/webtrees-chart-lib.
 *
 * For the full copyright and license information, please read the
 * LICENSE file distributed with this source code.
 */

/**
 * Format a number in the language of the page, which can differ from the
 * language of the browser. The browser language applies when the page names no
 * language or an invalid one.
 *
 * @param {number} value
 * @param {Intl.NumberFormatOptions} [options]
 * @returns {string}
 */
export function formatNumber(value, options) {
    try {
        return value.toLocaleString(document.documentElement.lang, options);
    } catch {
        // An empty or invalid language tag must not stop the chart.
        return value.toLocaleString(undefined, options);
    }
}
