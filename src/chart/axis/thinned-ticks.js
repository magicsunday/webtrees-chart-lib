/**
 * This file is part of the package magicsunday/webtrees-chart-lib.
 *
 * For the full copyright and license information, please read the
 * LICENSE file distributed with this source code.
 */

import { max } from "d3-array";

/**
 * Measure the widest physical line rather than the sum of all tspan advances.
 *
 * @param {SVGTextElement} tick
 * @returns {number}
 */
function tickWidth(tick) {
    const lines = tick.querySelectorAll("tspan");
    const items = lines.length > 0 ? [...lines] : [tick];
    return (
        max(items, (item) =>
            typeof item.getComputedTextLength === "function" ? item.getComputedTextLength() : 0,
        ) ?? 0
    );
}

/**
 * Determine a uniform tick stride from styled SVG text. The label widths and
 * the category positions share SVG coordinates, even inside a scaled viewBox.
 * Ticks are centred on their band or point, so the stride starts at the first
 * label that fits inside the svg and labels sticking out of it are left out.
 *
 * @param {SVGGElement|null} axis
 * @param {import("d3-scale").ScaleBand<string>|import("d3-scale").ScalePoint<string>} categorical
 * @param {number} offset Horizontal position of the axis inside the svg.
 * @param {number} svgWidth
 * @returns {string[]|null} Thinned ticks, or null to keep the original axis.
 */
export function thinnedTicks(axis, categorical, offset, svgWidth) {
    const categories = categorical.domain();
    const step = categorical.step();
    if (axis === null || step <= 0) {
        return null;
    }

    const widths = [...axis.querySelectorAll("text")].map(tickWidth);
    const longest = max(widths) ?? 0;

    const tickGap = 8;
    // An invisible or non-layout environment cannot supply usable widths, so
    // there is no label to thin out.
    const stride = longest > 0 ? Math.ceil((longest + tickGap) / step) : 1;
    if (stride <= 1) {
        return null;
    }

    const fits = categories.map((category, index) => {
        const center = offset + (categorical(category) ?? 0) + categorical.bandwidth() / 2;
        const half = (widths[index] ?? 0) / 2;

        return center - half >= 0 && center + half <= svgWidth;
    });
    const anyFits = fits.includes(true);
    // With no label narrow enough for the svg, the plain stride is all that is left.
    const first = anyFits ? fits.indexOf(true) : 0;

    return categories.filter(
        (_, index) => index >= first && (index - first) % stride === 0 && (fits[index] || !anyFits),
    );
}
