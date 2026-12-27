/**
 * This file is part of the package magicsunday/webtrees-chart-lib.
 *
 * For the full copyright and license information, please read the
 * LICENSE file distributed with this source code.
 */

import { ascending, max as d3Max, min as d3Min, quantile } from "d3-array";
import { axisBottom, axisLeft } from "d3-axis";
import { scaleBand, scaleLinear } from "d3-scale";
import { select } from "d3-selection";
import { formatNumber } from "../../text/format-number.js";

import { stripAxisDomainPath } from "../axis/axis-chrome.js";
import {
    createChartTooltip,
    tooltipHeader,
    tooltipLines,
    tooltipStat,
    tooltipSub,
} from "../tooltip.js";
import { bindTooltipMarks } from "../tooltip-marks.js";
import BaseWidget from "./base-widget.js";

const DEFAULT_OPTIONS = {
    height: 280,
    margin: { top: 12, right: 24, bottom: 32, left: 48 },
    orientation: "vertical",
    medianLabel: "Median",
};

/**
 * The fractional padding between adjacent cohort bands.
 */
const BOX_PADDING = 0.3;

/**
 * The whisker length as a multiple of the inter-quartile range. Samples beyond
 * the resulting fence render as outliers.
 */
const WHISKER_MULTIPLIER = 1.5;

/** @type {Set<unknown>} */
const ORIENTATIONS = new Set(["vertical", "horizontal"]);

/**
 * Box-and-whisker chart that summarises each category's value distribution as
 * quartiles + whisker bounds + outliers. Carries strictly more information than
 * a single mean-trend line — the median, IQR width and outlier cloud all show
 * up at a glance.
 *
 * Quartile computation lives inside the widget so the caller ships raw sample
 * arrays per category, not pre-aggregated statistics. The whisker length
 * follows the standard 1.5× IQR convention; samples beyond a whisker render as
 * outlier dots.
 *
 * Tooltip on each box surfaces median + IQR + sample count so the visual can be
 * read without mental arithmetic. The widget emits no selection event.
 *
 * Styling hooks (the consumer's stylesheet owns colour — the widget ships no
 * opinionated palette): `.msc-box-plot` (root svg) wraps one inner `<g>` holding
 * the category axis (`.msc-box-plot-x-axis` / `.msc-box-plot-y-axis`, whose
 * ticks each carry a `text.msc-box-plot-sample-size` with the count, empty for a
 * category without values), the gridded value axis
 * (`.msc-box-plot-y-axis--grid` / `.msc-box-plot-x-axis--grid`), and the
 * `.msc-box-plot-boxes` group. Each category with values is a
 * `g.msc-box-plot-cohort` (plus any caller-supplied `class`) holding `rect.msc-box-plot-box` (the IQR box),
 * the median — either a single `line.msc-box-plot-median` or, around the centred
 * `text.msc-box-plot-median-value`, a
 * `line.msc-box-plot-median.msc-box-plot-median--left` /
 * `line.msc-box-plot-median.msc-box-plot-median--right` pair —
 * `line.msc-box-plot-whisker` with
 * `line.msc-box-plot-whisker-cap.msc-box-plot-whisker-cap--low` / `--high`,
 * faint `line.msc-box-plot-box-guide.msc-box-plot-box-guide--p25` / `--p75`
 * hover guides, `circle.msc-box-plot-outlier` dots, and an invisible
 * `rect.msc-box-plot-hover-target` carrying the tabindex + aria-label.
 *
 * @author  Rico Sonntag <mail@ricosonntag.de>
 * @license https://opensource.org/licenses/GPL-3.0 GNU General Public License v3.0
 * @link    https://github.com/magicsunday/webtrees-chart-lib/
 */
export default class BoxPlot extends BaseWidget {
    /**
     * @param {string|HTMLElement} target
     * @param {{
     *     height?: number,
     *     width?: number,
     *     margin?: {top: number, right: number, bottom: number, left: number},
     *     orientation?: "vertical" | "horizontal",
     *     medianLabel?: string,
     *     animateOnReveal?: boolean,
     *     emptyMessage?: string,
     *     ariaLabel?: string
     * }} [options]
     */
    constructor(target, options) {
        super(target, options, {
            margin: DEFAULT_OPTIONS.margin,
            ariaLabel: "Box plot chart",
        });
        // Each config field is applied through its native setter so the
        // validation/normalisation lives in one place; the options object stays
        // the convenient bulk-init path and `widget.field = …` works afterwards.
        this.orientation = this.options.orientation;
        this.medianLabel = this.options.medianLabel;
    }

    /**
     * The word in front of the median in the tooltip and in the label of a box.
     *
     * @returns {string}
     */
    get medianLabel() {
        return /** @type {string} */ (this._medianLabel);
    }

    /**
     * @param {string | undefined} value A translated word, anything but a
     *   non-empty string resets to the default.
     */
    set medianLabel(value) {
        this._medianLabel =
            typeof value === "string" && value !== "" ? value : DEFAULT_OPTIONS.medianLabel;
    }

    /**
     * The layout orientation, either `"vertical"` or `"horizontal"`.
     *
     * @returns {"vertical" | "horizontal"}
     */
    get orientation() {
        return /** @type {"horizontal" | "vertical"} */ (this._orientation);
    }

    /**
     * @param {"vertical" | "horizontal" | undefined} value The orientation; any
     *   value outside the allowed set resets to the default. The runtime guard
     *   keeps the JSON dispatcher (which assigns untyped values) safe.
     */
    set orientation(value) {
        this._orientation = /** @type {"vertical" | "horizontal"} */ (
            ORIENTATIONS.has(value) ? value : DEFAULT_OPTIONS.orientation
        );
    }

    /**
     * @param {Array<{category: string, tooltipLabel?: string, values: number[], class?: string}>|null|undefined} data
     *   One row per category. `values` is the raw sample array;
     *   the widget sorts + quartiles internally. `tooltipLabel`
     *   (optional) carries a long-form heading for tooltip +
     *   aria-label while `category` stays short for the axis
     *   tick; missing `tooltipLabel` falls back to `category`.
     *   Categories with fewer than four samples render as a
     *   degenerate box (just the median + sample dots) so a
     *   sparse cohort still shows up rather than being silently
     *   dropped. A category without values keeps its place on the
     *   axis as a gap when it lies between two categories with
     *   values, and is left out at both ends.
     *
     * @returns {SVGSVGElement|HTMLElement}
     */
    draw(data) {
        this._clearRoot("svg.msc-box-plot");

        if (!Array.isArray(data) || data.length === 0) {
            return this.renderEmptyState(this.emptyMessage);
        }

        const rows = data
            .filter((row) => row !== null && typeof row === "object" && Array.isArray(row.values))
            .map((row) => ({
                category: String(row.category ?? ""),
                tooltipLabel:
                    typeof row.tooltipLabel === "string" && row.tooltipLabel !== ""
                        ? row.tooltipLabel
                        : String(row.category ?? ""),
                class: typeof row.class === "string" ? row.class : "",
                values: row.values
                    .map((value) => Number(value))
                    .filter((value) => Number.isFinite(value))
                    .sort(ascending),
            }))
            .filter((row) => row.category !== "");
        const cohorts = rows
            .filter((row) => row.values.length > 0)
            .map((row) => {
                const stats = this._computeStats(row.values);
                return { ...row, ...stats };
            });

        if (cohorts.length === 0) {
            return this.renderEmptyState(this.emptyMessage);
        }

        const hasValues = rows.map((row) => row.values.length > 0);
        const categories = rows
            .slice(hasValues.indexOf(true), hasValues.lastIndexOf(true) + 1)
            .map((row) => row.category);

        const margin = this.margin;
        const height = this._resolveHeight(DEFAULT_OPTIONS.height);
        const width = this._resolveWidth(600, 240);
        const innerWidth = width - margin.left - margin.right;
        const innerHeight = height - margin.top - margin.bottom;
        const isVertical = this._orientation === "vertical";

        const categorical = scaleBand()
            .domain(categories)
            .range(isVertical ? [0, innerWidth] : [0, innerHeight])
            .padding(BOX_PADDING);

        const valueExtent = [
            d3Min(cohorts, (row) => row.min) ?? 0,
            d3Max(cohorts, (row) => row.max) ?? 1,
        ];

        const linear = scaleLinear()
            .domain(valueExtent)
            .nice()
            .range(isVertical ? [innerHeight, 0] : [0, innerWidth]);

        const tooltip = createChartTooltip();

        const svg = select(this.target)
            .append("svg")
            .attr("class", "msc-box-plot")
            .attr("viewBox", `0 0 ${width} ${height}`)
            .attr("role", "img")
            .attr("aria-label", this.ariaLabel);

        const inner = svg.append("g").attr("transform", `translate(${margin.left}, ${margin.top})`);

        // Category axis (X for vertical, Y for horizontal). The
        // per-tick stub lines stay so the cohort boundaries read as
        // anchored ticks (CSS controls their colour, mirroring the
        // line-chart x-axis treatment).
        const categoryAxisGroup = inner
            .append("g")
            .attr("class", isVertical ? "msc-box-plot-x-axis" : "msc-box-plot-y-axis")
            .attr("transform", isVertical ? `translate(0, ${innerHeight})` : "translate(0, 0)")
            .call(isVertical ? axisBottom(categorical) : axisLeft(categorical))
            .call(stripAxisDomainPath);

        // Append the sample-size label as a sibling of each tick's
        // existing category text — keeps the n= number anchored to
        // the axis (not the box) so hover dimming of a cohort does
        // not visually drag the count with it. Matched to the
        // cohort by category name via the tick's datum. Absolute
        // positioning via `y` + `dominant-baseline`; `dy` is not
        // re-applied here so re-renders cannot drift.
        const safeCohorts = Array.isArray(cohorts) ? cohorts : [];
        const cohortByCategory = new Map(
            safeCohorts
                .filter((row) => row !== null && typeof row === "object")
                .map((row) => [String(row.category ?? ""), row]),
        );
        categoryAxisGroup
            .selectAll(".tick")
            .append("text")
            .attr("class", "msc-box-plot-sample-size")
            .attr("text-anchor", isVertical ? "middle" : "end")
            .attr("dominant-baseline", isVertical ? "hanging" : "middle")
            .attr("x", isVertical ? 0 : -8)
            .attr("y", isVertical ? 22 : 16)
            .text((category) => {
                const row = cohortByCategory.get(String(category ?? ""));
                const count = Array.isArray(row?.values) ? row.values.length : 0;

                return count > 0 ? `n=${formatNumber(count)}` : "";
            });

        // Value axis. `tickSize(-innerWidth)` (or `-innerHeight` for
        // the horizontal orientation) turns each tick line into a
        // gridline that spans the plot area, giving the eye an
        // anchor for reading box positions.
        const gridSpan = isVertical ? -innerWidth : -innerHeight;
        inner
            .append("g")
            .attr(
                "class",
                isVertical
                    ? "msc-box-plot-y-axis msc-box-plot-y-axis--grid"
                    : "msc-box-plot-x-axis msc-box-plot-x-axis--grid",
            )
            .attr("transform", isVertical ? "translate(0, 0)" : `translate(0, ${innerHeight})`)
            .call(
                (isVertical ? axisLeft(linear) : axisBottom(linear))
                    .ticks(5)
                    .tickSize(gridSpan)
                    .tickPadding(8)
                    .tickFormat((value) => formatNumber(Number(value))),
            )
            .call(stripAxisDomainPath);

        const boxes = inner
            .append("g")
            .attr("class", "msc-box-plot-boxes")
            .selectAll("g.msc-box-plot-cohort")
            .data(cohorts)
            .enter()
            .append("g")
            .attr("class", (row) =>
                row.class === "" ? "msc-box-plot-cohort" : `msc-box-plot-cohort ${row.class}`,
            )
            .attr("transform", (row) =>
                isVertical
                    ? `translate(${categorical(row.category) ?? 0}, 0)`
                    : `translate(0, ${categorical(row.category) ?? 0})`,
            );

        const boxThickness = categorical.bandwidth();
        const centreLine = boxThickness / 2;

        if (isVertical) {
            // Per-cohort hover guides — two faint dashed gridlines
            // that extend the box's P25 / P75 edges across the
            // plot area. Each cohort's group carries its own pair
            // calibrated so the lines reach both plot edges in
            // group-local coordinates. Default transparent; CSS
            // raises opacity when the parent cohort is hovered or
            // selected.
            boxes
                .append("line")
                .attr("class", "msc-box-plot-box-guide msc-box-plot-box-guide--p25")
                .attr("x1", (row) => -(categorical(row.category) ?? 0))
                .attr("x2", (row) => innerWidth - (categorical(row.category) ?? 0))
                .attr("y1", (row) => linear(row.q1))
                .attr("y2", (row) => linear(row.q1));

            boxes
                .append("line")
                .attr("class", "msc-box-plot-box-guide msc-box-plot-box-guide--p75")
                .attr("x1", (row) => -(categorical(row.category) ?? 0))
                .attr("x2", (row) => innerWidth - (categorical(row.category) ?? 0))
                .attr("y1", (row) => linear(row.q3))
                .attr("y2", (row) => linear(row.q3));

            // Whiskers.
            boxes
                .append("line")
                .attr("class", "msc-box-plot-whisker")
                .attr("x1", centreLine)
                .attr("x2", centreLine)
                .attr("y1", (row) => linear(row.whiskerLow))
                .attr("y2", (row) => linear(row.whiskerHigh));

            // Whisker caps.
            boxes
                .append("line")
                .attr("class", "msc-box-plot-whisker-cap msc-box-plot-whisker-cap--low")
                .attr("x1", centreLine - boxThickness / 4)
                .attr("x2", centreLine + boxThickness / 4)
                .attr("y1", (row) => linear(row.whiskerLow))
                .attr("y2", (row) => linear(row.whiskerLow));

            boxes
                .append("line")
                .attr("class", "msc-box-plot-whisker-cap msc-box-plot-whisker-cap--high")
                .attr("x1", centreLine - boxThickness / 4)
                .attr("x2", centreLine + boxThickness / 4)
                .attr("y1", (row) => linear(row.whiskerHigh))
                .attr("y2", (row) => linear(row.whiskerHigh));

            // IQR box.
            boxes
                .append("rect")
                .attr("class", "msc-box-plot-box")
                .attr("x", 0)
                .attr("width", boxThickness)
                .attr("y", (row) => linear(row.q3))
                .attr("height", (row) => Math.max(1, linear(row.q1) - linear(row.q3)));

            // Median numeric label centred on the median line.
            // Rendered first so getBBox is available for the
            // line-split width measurement below.
            const medianTexts = boxes
                .append("text")
                .attr("class", "msc-box-plot-median-value")
                .attr("text-anchor", "middle")
                .attr("dominant-baseline", "middle")
                .attr("x", centreLine)
                .attr("y", (row) => linear(row.median))
                .text((row) => formatNumber(row.median));

            // Median line split into two segments: left of the
            // numeric label and right of it. Gap is measured from
            // the rendered text's bounding box when the host
            // environment can measure SVG geometry (browsers
            // return real widths; jsdom returns a zero-width
            // DOMRect), otherwise falls back to a glyph-count
            // approximation against the rendered locale string at
            // ~6 px per digit. When the rendered label is wider
            // than the band itself, draw a single full-width line
            // and let the text paint over it — splitting would
            // collapse both segments to zero length.
            medianTexts.each(function (row) {
                const bbox = typeof this.getBBox === "function" ? this.getBBox() : null;
                const halfWidth =
                    bbox !== null && bbox.width > 0
                        ? bbox.width / 2
                        : (formatNumber(row.median).length * 6) / 2;
                const gap = 3;
                const cutLeft = Math.max(0, centreLine - halfWidth - gap);
                const cutRight = Math.min(boxThickness, centreLine + halfWidth + gap);
                const yMedian = linear(row.median);
                const parent = select(/** @type {SVGGElement} */ (this.parentNode));

                if (cutLeft <= 0 && cutRight >= boxThickness) {
                    parent
                        .insert("line", "text.median-value")
                        .attr("class", "msc-box-plot-median")
                        .attr("x1", 0)
                        .attr("x2", boxThickness)
                        .attr("y1", yMedian)
                        .attr("y2", yMedian);

                    return;
                }

                parent
                    .insert("line", "text.median-value")
                    .attr("class", "msc-box-plot-median msc-box-plot-median--left")
                    .attr("x1", 0)
                    .attr("x2", cutLeft)
                    .attr("y1", yMedian)
                    .attr("y2", yMedian);
                parent
                    .insert("line", "text.median-value")
                    .attr("class", "msc-box-plot-median msc-box-plot-median--right")
                    .attr("x1", cutRight)
                    .attr("x2", boxThickness)
                    .attr("y1", yMedian)
                    .attr("y2", yMedian);
            });

            // Outlier dots.
            boxes
                .selectAll("circle.msc-box-plot-outlier")
                .data((row) => row.outliers.map((value) => ({ row, value })))
                .enter()
                .append("circle")
                .attr("class", "msc-box-plot-outlier")
                .attr("cx", centreLine)
                .attr("cy", (entry) => linear(entry.value))
                .attr("r", 3);
        } else {
            boxes
                .append("line")
                .attr("class", "msc-box-plot-whisker")
                .attr("y1", centreLine)
                .attr("y2", centreLine)
                .attr("x1", (row) => linear(row.whiskerLow))
                .attr("x2", (row) => linear(row.whiskerHigh));

            boxes
                .append("line")
                .attr("class", "msc-box-plot-whisker-cap msc-box-plot-whisker-cap--low")
                .attr("y1", centreLine - boxThickness / 4)
                .attr("y2", centreLine + boxThickness / 4)
                .attr("x1", (row) => linear(row.whiskerLow))
                .attr("x2", (row) => linear(row.whiskerLow));

            boxes
                .append("line")
                .attr("class", "msc-box-plot-whisker-cap msc-box-plot-whisker-cap--high")
                .attr("y1", centreLine - boxThickness / 4)
                .attr("y2", centreLine + boxThickness / 4)
                .attr("x1", (row) => linear(row.whiskerHigh))
                .attr("x2", (row) => linear(row.whiskerHigh));

            boxes
                .append("rect")
                .attr("class", "msc-box-plot-box")
                .attr("y", 0)
                .attr("height", boxThickness)
                .attr("x", (row) => linear(row.q1))
                .attr("width", (row) => Math.max(1, linear(row.q3) - linear(row.q1)));

            boxes
                .append("line")
                .attr("class", "msc-box-plot-median")
                .attr("y1", 0)
                .attr("y2", boxThickness)
                .attr("x1", (row) => linear(row.median))
                .attr("x2", (row) => linear(row.median));

            // Median numeric label centred on the median line.
            // The horizontal orientation draws a single full-height
            // line behind the label; consumer CSS can carry a
            // background-coloured paint-order stroke under the
            // glyph if a visual break is desired.
            boxes
                .append("text")
                .attr("class", "msc-box-plot-median-value")
                .attr("text-anchor", "middle")
                .attr("dominant-baseline", "middle")
                .attr("x", (row) => linear(row.median))
                .attr("y", centreLine)
                .text((row) => formatNumber(row.median));

            boxes
                .selectAll("circle.msc-box-plot-outlier")
                .data((row) => row.outliers.map((value) => ({ row, value })))
                .enter()
                .append("circle")
                .attr("class", "msc-box-plot-outlier")
                .attr("cy", centreLine)
                .attr("cx", (entry) => linear(entry.value))
                .attr("r", 3);
        }

        // Hover hit-target — invisible rect covering the box +
        // whisker extent so tooltip surfaces from anywhere in the
        // cohort lane.
        boxes
            .append("rect")
            .attr("class", "msc-box-plot-hover-target")
            .attr("fill", "transparent")
            .attr("role", "img")
            .attr(
                "aria-label",
                (row) =>
                    `${row.tooltipLabel}: ${this._medianLabel} ${formatNumber(row.median)}, P25 ${formatNumber(row.q1)}, P75 ${formatNumber(row.q3)}, n=${formatNumber(row.values.length)}`,
            )
            .attr("x", 0)
            .attr("y", 0)
            .attr("width", isVertical ? boxThickness : innerWidth)
            .attr("height", isVertical ? innerHeight : boxThickness)
            .call(bindTooltipMarks, {
                root: svg,
                tooltip,
                show: (event, row) => {
                    tooltip.show(
                        event,
                        tooltipLines(
                            tooltipHeader(row.tooltipLabel),
                            tooltipStat(`${this._medianLabel} ${formatNumber(row.median)}`),
                            tooltipSub(
                                `P25 ${formatNumber(row.q1)} · P75 ${formatNumber(row.q3)} · n=${formatNumber(row.values.length)}`,
                            ),
                        ),
                    );
                },
            });

        if (this.options.animateOnReveal === true) {
            this.#animatePlot(boxes, linear, isVertical, centreLine, boxThickness);
        }

        return /** @type {SVGSVGElement} */ (svg.node());
    }

    /**
     * @template {{median: number, q1: number, q3: number, whiskerLow: number, whiskerHigh: number}} Cohort
     * @template {import("d3-selection").BaseType} Parent
     * @template ParentDatum
     * @param {import("d3-selection").Selection<SVGGElement, Cohort, Parent, ParentDatum>} boxes
     * @param {import("d3-scale").ScaleLinear<number, number>} linear
     * @param {boolean} isVertical
     * @param {number} centreLine
     * @param {number} boxThickness
     */
    #animatePlot(boxes, linear, isVertical, centreLine, boxThickness) {
        const axis = isVertical ? "y" : "x";
        const size = isVertical ? "height" : "width";
        const cross = isVertical ? "x" : "y";
        const from = `${axis}1`;
        const to = `${axis}2`;
        const interquartile = boxes.select("rect.msc-box-plot-box");
        const whisker = boxes.select("line.msc-box-plot-whisker");
        const caps = [
            boxes.select("line.msc-box-plot-whisker-cap--low"),
            boxes.select("line.msc-box-plot-whisker-cap--high"),
        ];
        const outliers = boxes.selectAll("circle.msc-box-plot-outlier");

        interquartile.attr(axis, (row) => linear(row.median)).attr(size, 0);
        whisker.attr(from, (row) => linear(row.median)).attr(to, (row) => linear(row.median));
        for (const cap of caps) {
            cap.attr(from, (row) => linear(row.median))
                .attr(to, (row) => linear(row.median))
                .attr(`${cross}1`, centreLine)
                .attr(`${cross}2`, centreLine);
        }
        outliers.attr("r", 0);

        // The median, axes, hit targets and tooltips don't animate. Only
        // the marks extend, so playEntry keeps the existing cohort nodes.
        this._runEntry((animate) => {
            this._enter(interquartile, animate, "box-plot-iqr", 300)
                .attr(axis, (row) => linear(isVertical ? row.q3 : row.q1))
                .attr(size, (row) => Math.max(1, Math.abs(linear(row.q3) - linear(row.q1))));

            this._enter(whisker, animate, "box-plot-whisker", 260, 230)
                .attr(from, (row) => linear(row.whiskerLow))
                .attr(to, (row) => linear(row.whiskerHigh));
            for (const [index, cap] of caps.entries()) {
                this._enter(cap, animate, "box-plot-cap", 260, 230)
                    .attr(from, (row) => linear(index === 0 ? row.whiskerLow : row.whiskerHigh))
                    .attr(to, (row) => linear(index === 0 ? row.whiskerLow : row.whiskerHigh))
                    .attr(`${cross}1`, centreLine - boxThickness / 4)
                    .attr(`${cross}2`, centreLine + boxThickness / 4);
            }

            this._enter(outliers, animate, "box-plot-outlier", 180, 520).attr("r", 3);
        });
    }

    /**
     * Compute the quartile + whisker + outlier breakdown for one cohort. Values
     * arrive pre-sorted in ascending order.
     *
     * @param {number[]} sorted  Ascending sample array
     *
     * @returns {{
     *     min: number,
     *     max: number,
     *     median: number,
     *     q1: number,
     *     q3: number,
     *     whiskerLow: number,
     *     whiskerHigh: number,
     *     outliers: number[]
     * }}
     */
    _computeStats(sorted) {
        // Callers only pass non-empty cohorts, so both ends exist.
        const first = /** @type {number} */ (sorted[0]);
        const last = /** @type {number} */ (sorted[sorted.length - 1]);
        const q1 = quantile(sorted, 0.25) ?? first;
        const median = quantile(sorted, 0.5) ?? first;
        const q3 = quantile(sorted, 0.75) ?? last;
        const iqr = q3 - q1;
        const lowerFence = q1 - WHISKER_MULTIPLIER * iqr;
        const upperFence = q3 + WHISKER_MULTIPLIER * iqr;
        const inFence = sorted.filter((v) => v >= lowerFence && v <= upperFence);
        const whiskerLow = inFence.length > 0 ? /** @type {number} */ (inFence[0]) : first;
        const whiskerHigh =
            inFence.length > 0 ? /** @type {number} */ (inFence[inFence.length - 1]) : last;
        const outliers = sorted.filter((v) => v < lowerFence || v > upperFence);
        return {
            min: first,
            max: last,
            median,
            q1,
            q3,
            whiskerLow,
            whiskerHigh,
            outliers,
        };
    }
}
