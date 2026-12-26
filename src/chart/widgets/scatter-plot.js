/**
 * This file is part of the package magicsunday/webtrees-chart-lib.
 *
 * For the full copyright and license information, please read the
 * LICENSE file distributed with this source code.
 */

import { extent, max } from "d3-array";
import { axisBottom, axisLeft } from "d3-axis";
import { scaleLinear } from "d3-scale";
import { select } from "d3-selection";
import "d3-transition";

import { formatNumber } from "../../text/format-number.js";
import { stripAxisDomainPath } from "../axis/axis-chrome.js";
import { createChartTooltip, tooltipHeader, tooltipLines, tooltipStat } from "../tooltip.js";
import { bindTooltipMarks } from "../tooltip-marks.js";
import BaseWidget from "./base-widget.js";

const DEFAULT_OPTIONS = {
    height: 280,
    margin: { top: 12, right: 16, bottom: 40, left: 48 },
    pointRadius: 3,
    pointOpacity: 0.5,
};

/**
 * Format a value of the x-axis. It is often a year, which carries no thousands separator.
 *
 * @param {number} value
 *
 * @returns {string}
 */
const formatYear = (value) => formatNumber(value, { useGrouping: false });

/**
 * Scatter plot of two numeric values per record, for example the year of birth
 * against the age at death.
 *
 * Records with the same pair of values would lie exactly on top of each other.
 * The caller sends one row for them with their number in `count`, and the widget
 * gives the circle the opacity that so many translucent circles would add up to.
 * Dense places stay readable that way, and the number of nodes does not grow with
 * the number of records. The widget does not merge rows.
 *
 * Styling hooks (the consumer's stylesheet owns the colour): `.msc-scatter-plot`
 * (root svg), the axis groups `.msc-scatter-plot-x-axis` and
 * `.msc-scatter-plot-y-axis`, the labels `text.msc-scatter-plot-x-label` and
 * `text.msc-scatter-plot-y-label`, and `circle.msc-scatter-plot-point`.
 *
 * The widget emits no selection event.
 *
 * @author  Rico Sonntag <mail@ricosonntag.de>
 * @license https://opensource.org/licenses/GPL-3.0 GNU General Public License v3.0
 * @link    https://github.com/magicsunday/webtrees-chart-lib/
 */
export default class ScatterPlot extends BaseWidget {
    /**
     * @param {string|HTMLElement} target
     * @param {{
     *     height?: number,
     *     width?: number,
     *     margin?: {top?: number, right?: number, bottom?: number, left?: number},
     *     xLabel?: string,
     *     yLabel?: string,
     *     emptyMessage?: string,
     *     ariaLabel?: string
     * }} [options]
     */
    constructor(target, options) {
        super(target, options, {
            margin: DEFAULT_OPTIONS.margin,
            ariaLabel: "Scatter plot",
        });

        this.xLabel = this.options.xLabel;
        this.yLabel = this.options.yLabel;
    }

    /**
     * The x-axis label text, or an empty string to omit the label.
     *
     * @returns {string}
     */
    get xLabel() {
        return /** @type {string} */ (this._xLabel);
    }

    /**
     * @param {string|undefined} value The x-axis label. Any other type resets it to an empty string.
     */
    set xLabel(value) {
        this._xLabel = typeof value === "string" ? value : "";
    }

    /**
     * The y-axis label text, or an empty string to omit the label.
     *
     * @returns {string}
     */
    get yLabel() {
        return /** @type {string} */ (this._yLabel);
    }

    /**
     * @param {string|undefined} value The y-axis label. Any other type resets it to an empty string.
     */
    set yLabel(value) {
        this._yLabel = typeof value === "string" ? value : "";
    }

    /**
     * @param {Array<{x: number, y: number, count?: number, tooltip?: string, tooltipLabel?: string}>|null|undefined} data
     *   One row per pair of values. `count` is the number of records with this pair, 1 by default.
     *   A row with a negative `y`, a value that is no finite number or a `count` that is not
     *   positive is left out.
     *
     * @returns {SVGSVGElement|HTMLElement}
     */
    draw(data) {
        this._clearRoot("svg.msc-scatter-plot");

        const rows = (Array.isArray(data) ? data : [])
            .filter((row) => row !== null && typeof row === "object")
            .map((row) => ({
                x: Number(row.x ?? Number.NaN),
                y: Number(row.y ?? Number.NaN),
                count: Number(row.count ?? 1),
                tooltip: typeof row.tooltip === "string" ? row.tooltip : "",
                tooltipLabel: typeof row.tooltipLabel === "string" ? row.tooltipLabel : "",
            }))
            .filter(
                (row) =>
                    Number.isFinite(row.x) &&
                    Number.isFinite(row.y) &&
                    row.y >= 0 &&
                    Number.isFinite(row.count) &&
                    row.count > 0,
            );

        if (rows.length === 0) {
            return this.renderEmptyState(this.emptyMessage);
        }

        const margin = this.margin;
        const height = this._resolveHeight(DEFAULT_OPTIONS.height);
        const width = this._resolveWidth(600, 240);
        const innerWidth = width - margin.left - margin.right;
        const innerHeight = height - margin.top - margin.bottom;

        const [first, last] = /** @type {[number, number]} */ (extent(rows, (row) => row.x));
        const x = scaleLinear().domain([first, last]).nice().range([0, innerWidth]);
        const y = scaleLinear()
            .domain([0, max(rows, (row) => row.y) || 1])
            .nice()
            .range([innerHeight, 0]);

        const svg = select(this.target)
            .append("svg")
            .attr("class", "msc-scatter-plot")
            .attr("viewBox", `0 0 ${width} ${height}`)
            .attr("role", "img")
            .attr("aria-label", this.ariaLabel);

        const inner = svg.append("g").attr("transform", `translate(${margin.left}, ${margin.top})`);

        inner
            .append("g")
            .attr("class", "msc-scatter-plot-x-axis")
            .attr("transform", `translate(0, ${innerHeight})`)
            .call(
                axisBottom(x)
                    .ticks(Math.max(2, Math.floor(innerWidth / 70)))
                    .tickFormat((value) => formatYear(Number(value))),
            )
            .call(stripAxisDomainPath);

        inner
            .append("g")
            .attr("class", "msc-scatter-plot-y-axis")
            .call(
                axisLeft(y)
                    .ticks(5)
                    .tickSize(-innerWidth)
                    .tickFormat((value) => formatNumber(Number(value))),
            )
            .call(stripAxisDomainPath);

        if (this.xLabel !== "") {
            inner
                .append("text")
                .attr("class", "msc-scatter-plot-x-label")
                .attr("x", innerWidth / 2)
                .attr("y", innerHeight + margin.bottom - 4)
                .attr("text-anchor", "middle")
                .text(this.xLabel);
        }

        if (this.yLabel !== "") {
            inner
                .append("text")
                .attr("class", "msc-scatter-plot-y-label")
                .attr(
                    "transform",
                    `rotate(-90) translate(${-innerHeight / 2}, ${-margin.left + 12})`,
                )
                .attr("text-anchor", "middle")
                .text(this.yLabel);
        }

        const tooltip = createChartTooltip();

        const points = inner
            .append("g")
            .attr("class", "msc-scatter-plot-points")
            .attr("opacity", 0);

        points
            .selectAll("circle")
            .data(rows)
            .enter()
            .append("circle")
            .attr("class", "msc-scatter-plot-point")
            .attr("cx", (row) => x(row.x))
            .attr("cy", (row) => y(row.y))
            .attr("r", DEFAULT_OPTIONS.pointRadius)
            .attr("fill-opacity", (row) => 1 - (1 - DEFAULT_OPTIONS.pointOpacity) ** row.count)
            .call(bindTooltipMarks, {
                root: svg,
                tooltip,
                label: (row) =>
                    `${row.tooltipLabel === "" ? formatYear(row.x) : row.tooltipLabel}: ${row.tooltip === "" ? formatNumber(row.y) : row.tooltip}`,
                show: (event, row) => {
                    tooltip.show(
                        event,
                        tooltipLines(
                            tooltipHeader(
                                row.tooltipLabel === "" ? formatYear(row.x) : row.tooltipLabel,
                            ),
                            tooltipStat(row.tooltip === "" ? formatNumber(row.y) : row.tooltip),
                        ),
                    );
                },
            });

        this._runEntry((animate) => {
            this._enter(points, animate, "points-enter", 500).attr("opacity", 1);
        });

        return /** @type {SVGSVGElement} */ (svg.node());
    }
}
