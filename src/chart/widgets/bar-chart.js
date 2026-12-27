/**
 * This file is part of the package magicsunday/webtrees-chart-lib.
 *
 * For the full copyright and license information, please read the
 * LICENSE file distributed with this source code.
 */

import { max } from "d3-array";
import { axisBottom, axisLeft } from "d3-axis";
import { brushSelection, brushX } from "d3-brush";
import { interpolate } from "d3-interpolate";
import { path } from "d3-path";
import { scaleBand, scaleLinear } from "d3-scale";
import { select } from "d3-selection";
import { formatNumber } from "../../text/format-number.js";
import "d3-transition";

import { stripAxisDomainPath, stripAxisTickLines } from "../axis/axis-chrome.js";
import { roundedBarPath } from "../bars/rounded-bar-path.js";
import { createChartTooltip, tooltipHeader, tooltipLines, tooltipStat } from "../tooltip.js";
import { bindTooltipMarks } from "../tooltip-marks.js";
import { sanitizeLabelValueRows } from "../util/coerce.js";
import BaseWidget from "./base-widget.js";

const DEFAULT_OPTIONS = {
    height: 240,
    // Y-axis dropped → no left margin needed for tick labels; keep
    // top room for the floating bar-value labels and bottom room for
    // both the tick labels and the editorial sub-rule (y=26).
    margin: { top: 20, right: 4, bottom: 36, left: 4 },
    orientation: "vertical",
    brush: false,
    xLabel: "",
    yLabel: "",
};

/**
 * The fractional padding between bands.
 */
const BAR_PADDING = 0.2;

/** @type {Set<unknown>} */
const ORIENTATIONS = new Set(["vertical", "horizontal"]);

const CATEGORY_LABEL_LINE_HEIGHT = 16;

/**
 * @param {Array<{label: string, axisLabel?: string|number|undefined}>} rows
 * @param {boolean} isVertical
 * @returns {Map<string, string[]>}
 */
function categoryDisplayLabels(rows, isVertical) {
    const labels = new Map();
    if (isVertical) {
        for (const { label, axisLabel } of rows) {
            if (typeof axisLabel === "string" && axisLabel.trim() !== "") {
                labels.set(label, axisLabel.trim().split(/\r?\n/));
            }
        }
    }

    return labels;
}

/**
 * @param {Map<string, string[]>} displayLabels
 * @returns {number}
 */
function categoryLabelBandHeight(displayLabels) {
    return (
        ((max(displayLabels.values(), (lines) => lines.length) ?? 1) - 1) *
        CATEGORY_LABEL_LINE_HEIGHT
    );
}

/**
 * Format only the vertical category-axis text, leaving the scale key untouched.
 *
 * @param {SVGGElement|null} axis
 * @param {Map<string, string[]>} displayLabels
 */
function renderDisplayLabels(axis, displayLabels) {
    if (axis === null || displayLabels.size === 0) {
        return;
    }

    for (const tick of axis.querySelectorAll("text")) {
        const category = tick.textContent ?? "";
        const lines = displayLabels.get(category);
        if (lines === undefined) {
            continue;
        }

        tick.setAttribute("aria-label", category);
        if (lines.length === 1) {
            tick.textContent = lines[0] ?? category;
            continue;
        }

        tick.replaceChildren();
        const text = select(tick);
        lines.forEach((line, index) => {
            const span = text.append("tspan").attr("x", 0).text(line);
            if (index > 0) {
                span.attr("dy", CATEGORY_LABEL_LINE_HEIGHT);
            }
        });
    }
}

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
 * Ticks are centred on their band, so the stride starts at the first label
 * that fits inside the svg and labels sticking out of it are left out.
 *
 * @param {SVGGElement|null} axis
 * @param {import("d3-scale").ScaleBand<string>} categorical
 * @param {number} offset Horizontal position of the axis inside the svg.
 * @param {number} svgWidth
 * @returns {string[]|null} Thinned ticks, or null to keep the original axis.
 */
function thinnedTicks(axis, categorical, offset, svgWidth) {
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

/**
 * Bar / histogram widget for categorical `{label, value}` rows. Renders either
 * vertical or horizontal bars; an optional d3-brush lets the consumer
 * drag-select a sub-range and react via the `selectionChanged` CustomEvent on
 * the host target.
 *
 * The widget is deliberately presentation-only: payload arrives pre-aggregated
 * from the consumer and the bars render in the order they arrive. Bars carry an
 * optional per-row `class` (for CSS palette hooks) and a `tooltip` body that,
 * when set, takes precedence over the default `formatNumber(value)`
 * rendering — same conventions as {@see LineChart}.
 *
 * Styling hooks (the consumer's stylesheet owns colour — the widget ships no
 * opinionated palette): `.msc-bar-chart` (root svg) wraps one inner `<g>` that
 * holds every group. The category axis is a `<g class="msc-bar-chart-x-axis">`
 * (vertical orientation) or `<g class="msc-bar-chart-y-axis">` (horizontal); in
 * vertical orientation a single faint `line.msc-bar-chart-x-axis-rule` closes
 * the block off below the tick labels. An optional axis caption renders as
 * `text.msc-bar-chart-axis-label.msc-bar-chart-x-label` (vertical) or
 * `text.msc-bar-chart-axis-label.msc-bar-chart-y-label` (horizontal). The bars
 * live in a `<g class="msc-bar-chart-bars">` whose children are
 * `path.msc-bar-chart-bar` elements — each also carrying the per-row `class`
 * string when supplied — and (vertical only) their floating values sit in a
 * `<g class="msc-bar-chart-bar-values">` of `text.msc-bar-chart-bar-value`.
 * When the brush is enabled the drag-select layer is a
 * `<g class="msc-bar-chart-bar-brush">`.
 *
 * Brush contract — when the brush is enabled, a drag-select dispatches a
 * `selectionChanged` CustomEvent on the host target with
 * `detail = { labels: string[] }` — an empty `labels` array signals a cleared
 * brush.
 *
 * @author  Rico Sonntag <mail@ricosonntag.de>
 * @license https://opensource.org/licenses/GPL-3.0 GNU General Public License v3.0
 * @link    https://github.com/magicsunday/webtrees-chart-lib/
 */
export default class BarChart extends BaseWidget {
    /** @type {(() => boolean)|undefined} */
    #relayoutBars;

    /**
     * @param {string|HTMLElement} target
     * @param {{
     *     height?: number,
     *     width?: number,
     *     margin?: {top: number, right: number, bottom: number, left: number},
     *     orientation?: "vertical" | "horizontal",
     *     brush?: boolean,
     *     thinCategoryLabels?: boolean,
     *     xLabel?: string,
     *     yLabel?: string,
     *     emptyMessage?: string,
     *     ariaLabel?: string
     * }} [options]
     */
    constructor(target, options) {
        super(target, options, {
            margin: DEFAULT_OPTIONS.margin,
            ariaLabel: "Bar chart",
        });
        // Each config field is applied through its native setter so the
        // validation/normalisation lives in one place; the options object stays
        // the convenient bulk-init path and `widget.field = …` works afterwards.
        this.orientation = this.options.orientation;
        this.brush = this.options.brush;
        this.thinCategoryLabels = this.options.thinCategoryLabels;
        this.xLabel = this.options.xLabel;
        this.yLabel = this.options.yLabel;
    }

    /**
     * The bar layout orientation — `"vertical"` (columns) or `"horizontal"`
     * (rows).
     *
     * @returns {"vertical" | "horizontal"}
     */
    get orientation() {
        return /** @type {"horizontal" | "vertical"} */ (this._orientation);
    }

    /**
     * @param {"vertical" | "horizontal"|undefined} value The orientation; a
     *   value outside the supported set resets to the default. The runtime guard
     *   keeps the JSON dispatcher (which assigns untyped values) safe.
     */
    set orientation(value) {
        this._orientation = /** @type {"vertical" | "horizontal"} */ (
            ORIENTATIONS.has(value) ? value : DEFAULT_OPTIONS.orientation
        );
    }

    /**
     * Whether the drag-select brush layer is rendered. Stored in the
     * `_brushEnabled` backing field; the accessor name matches the option name.
     *
     * @returns {boolean}
     */
    get brush() {
        return /** @type {boolean} */ (this._brushEnabled);
    }

    /**
     * @param {boolean|undefined} value The brush flag; a non-boolean value
     *   resets to the default. The runtime guard keeps the JSON dispatcher
     *   (which assigns untyped values) safe.
     */
    set brush(value) {
        this._brushEnabled = typeof value === "boolean" ? value : DEFAULT_OPTIONS.brush;
    }

    /**
     * Thin overlapping labels on the horizontal category axis, without changing
     * the underlying bars. This is opt-in to preserve existing axes.
     *
     * @returns {boolean}
     */
    get thinCategoryLabels() {
        return this._thinCategoryLabels === true;
    }

    /**
     * @param {boolean|undefined} value Enable thinning for vertical charts.
     */
    set thinCategoryLabels(value) {
        this._thinCategoryLabels = value === true;
    }

    /**
     * The optional caption rendered below the category axis (vertical
     * orientation). An empty string suppresses the caption.
     *
     * @returns {string}
     */
    get xLabel() {
        return /** @type {string} */ (this._xLabel);
    }

    /**
     * @param {string|undefined} value The category-axis caption; a non-string
     *   value resets to the default empty string. The runtime guard keeps the
     *   JSON dispatcher (which assigns untyped values) safe.
     */
    set xLabel(value) {
        this._xLabel = typeof value === "string" ? value : DEFAULT_OPTIONS.xLabel;
    }

    /**
     * The optional caption rendered beside the category axis (horizontal
     * orientation). An empty string suppresses the caption.
     *
     * @returns {string}
     */
    get yLabel() {
        return /** @type {string} */ (this._yLabel);
    }

    /**
     * @param {string|undefined} value The value-axis caption; a non-string value
     *   resets to the default empty string. The runtime guard keeps the JSON
     *   dispatcher (which assigns untyped values) safe.
     */
    set yLabel(value) {
        this._yLabel = typeof value === "string" ? value : DEFAULT_OPTIONS.yLabel;
    }

    /**
     * Reflow an opted-in vertical chart after its visible host changes width.
     * The caller owns resize scheduling. A drag already in progress completes
     * against its original geometry before the new width takes effect.
     *
     * @returns {boolean} Whether the chart reflowed immediately.
     */
    relayout() {
        return this.#relayoutBars?.() ?? false;
    }

    /**
     * @param {Array<{label: string, value: number, class?: string, tooltip?: string, tooltipLabel?: string, axisLabel?: string}>|null|undefined} data
     *   Categorical rows in display order. `class` is applied as
     *   the `class` attribute on the `<rect>` element so consumer
     *   CSS can colour individual bars. `tooltip` overrides the
     *   default value rendering inside the chart-lib tooltip. `axisLabel` is
     *   optional display-only text for vertical category ticks: explicit line
     *   breaks are respected, and the canonical `label` still names the bar.
     *
     * @returns {SVGSVGElement|HTMLElement}
     */
    draw(data) {
        this.#relayoutBars = undefined;
        this._clearRoot("svg.msc-bar-chart");

        if (!Array.isArray(data) || data.length === 0) {
            return this.renderEmptyState(this.emptyMessage);
        }

        const rows = sanitizeLabelValueRows(data, {
            passthrough: ["class", "tooltip", "tooltipLabel", "axisLabel"],
        }).map((row) => ({
            ...row,
            class: typeof row.class === "string" ? row.class : "",
            tooltip: typeof row.tooltip === "string" ? row.tooltip : "",
            tooltipLabel: typeof row.tooltipLabel === "string" ? row.tooltipLabel : "",
        }));

        if (rows.length === 0) {
            return this.renderEmptyState(this.emptyMessage);
        }

        // Optional axis caption needs its own band below the x-axis
        // rule — otherwise the caption would overlap the tick labels.
        // Mirrors the line-chart `xLabelBandHeight` convention. The
        // mirror case widens `margin.left` so the rotated y-caption
        // does not clip on the SVG edge in horizontal orientation
        // (default `margin.left=4` would otherwise place the rotated
        // text outside the viewBox).
        const xLabelBandHeight = 14;
        const yLabelBandWidth = 18;
        const baseMargin = this.margin;
        const isVerticalOrientation = this._orientation === "vertical";
        const displayLabels = categoryDisplayLabels(rows, isVerticalOrientation);
        const labelBandHeight = categoryLabelBandHeight(displayLabels);
        const margin = {
            ...baseMargin,
            bottom:
                baseMargin.bottom +
                labelBandHeight +
                (this._xLabel !== "" && isVerticalOrientation ? xLabelBandHeight : 0),
            left:
                baseMargin.left +
                (this._yLabel !== "" && !isVerticalOrientation ? yLabelBandWidth : 0),
        };
        const height = this._resolveHeight(DEFAULT_OPTIONS.height) + labelBandHeight;
        let width = this._resolveWidth(600, 240);
        const innerWidth = width - margin.left - margin.right;
        const innerHeight = height - margin.top - margin.bottom;
        const isVertical = isVerticalOrientation;

        const categorical = scaleBand()
            .domain(rows.map((row) => row.label))
            .range(isVertical ? [0, innerWidth] : [0, innerHeight])
            .padding(BAR_PADDING);

        const valueMax = max(rows, (row) => row.value) ?? 1;
        const linear = scaleLinear()
            .domain([0, valueMax])
            .nice()
            .range(isVertical ? [innerHeight, 0] : [0, innerWidth]);

        const tooltip = createChartTooltip();

        const svg = select(this.target)
            .append("svg")
            .attr("class", "msc-bar-chart")
            .attr("viewBox", `0 0 ${width} ${height}`)
            .attr("role", "img")
            .attr("aria-label", this.ariaLabel);

        const inner = svg.append("g").attr("transform", `translate(${margin.left}, ${margin.top})`);

        // Category (label) axis only — value axis is intentionally
        // omitted to mirror the Editorial histogram look.
        const categoryAxis = isVertical ? axisBottom(categorical) : axisLeft(categorical);

        const categoryAxisGroup = inner
            .append("g")
            .attr("class", isVertical ? "msc-bar-chart-x-axis" : "msc-bar-chart-y-axis")
            .attr("transform", isVertical ? `translate(0, ${innerHeight})` : "translate(0, 0)");
        const renderCategoryAxis = () => {
            categoryAxisGroup.call(categoryAxis.tickValues(null));
            renderDisplayLabels(categoryAxisGroup.node(), displayLabels);

            if (isVertical && this.thinCategoryLabels) {
                const ticks = thinnedTicks(
                    categoryAxisGroup.node(),
                    categorical,
                    margin.left,
                    width,
                );
                if (ticks !== null) {
                    // Redrawing the axis creates fresh tick texts, so the display
                    // labels are applied to them again.
                    categoryAxisGroup.call(categoryAxis.tickValues(ticks));
                    renderDisplayLabels(categoryAxisGroup.node(), displayLabels);
                }
            }

            categoryAxisGroup.call(stripAxisDomainPath).call(stripAxisTickLines);
        };
        renderCategoryAxis();

        // Editorial layout: the only visible axis chrome is a
        // single faint horizontal rule rendered *below* the tick
        // labels, which closes the histogram block off from the
        // section divider that follows.
        const ruleY = 26 + labelBandHeight;
        if (isVertical) {
            categoryAxisGroup
                .append("line")
                .attr("class", "msc-bar-chart-x-axis-rule")
                .attr("x1", 0)
                .attr("x2", innerWidth)
                .attr("y1", ruleY)
                .attr("y2", ruleY);
        }

        // Optional axis captions (category / value caption). The
        // caption mirrors d3-axis's tick positioning convention so
        // tick labels (above the rule) and the caption (below the
        // rule) sit on the same `y + 0.71em` baseline rhythm. d3
        // emits ticks with `y="9" dy="0.71em"` against the axis
        // translate — the equivalent below-rule offset is
        // `y=ruleY + 9` with the same dy, which lands the caption
        // baseline ~7 px below the rule, symmetric with the ~9 px
        // gap above the rule that the ticks occupy.
        if (isVertical && this._xLabel !== "") {
            const tickYOffset = 9;
            inner
                .append("text")
                .attr("class", "msc-bar-chart-axis-label msc-bar-chart-x-label")
                .attr("x", innerWidth / 2)
                .attr("y", innerHeight + ruleY + tickYOffset)
                .attr("dy", "0.71em")
                .attr("text-anchor", "middle")
                .text(this.xLabel);
        }
        if (!isVertical && this._yLabel !== "") {
            inner
                .append("text")
                .attr("class", "msc-bar-chart-axis-label msc-bar-chart-y-label")
                .attr(
                    "transform",
                    `rotate(-90) translate(${-innerHeight / 2}, ${-margin.left + 12})`,
                )
                .attr("text-anchor", "middle")
                .text(this.yLabel);
        }

        // SVG rect's `rx`/`ry` round all four corners; the design
        // only rounds the two top corners so the bar sits flush on
        // the x-axis baseline. We render the column as a <path> built
        // by the shared roundedBarPath, rounding only the top edge —
        // keeps the bottom square against the axis line.
        const bars = inner
            .append("g")
            .attr("class", "msc-bar-chart-bars")
            .selectAll("path.msc-bar-chart-bar")
            .data(rows)
            .enter()
            .append("path")
            .attr("class", (row) =>
                row.class === "" ? "msc-bar-chart-bar" : `msc-bar-chart-bar ${row.class}`,
            )
            .attr("role", "img")
            .attr("aria-label", (row) => `${row.label}: ${formatNumber(row.value)}`);

        // Set when a relayout was refused during a drag, so it runs once the drag ends.
        let retryRelayout = false;
        /** @type {ReturnType<BarChart["_attachBrush"]>|undefined} */
        let brush;

        if (isVertical) {
            // Cap each bar at the mockup's 56 px and centre it within
            // the band so wide-card histograms (few categories, lots
            // of horizontal room) don't render block-thick columns.
            const MAX_BAR_WIDTH = 56;
            const barWidth = () => Math.min(categorical.bandwidth(), MAX_BAR_WIDTH);
            const inset = () => (categorical.bandwidth() - barWidth()) / 2;
            /**
             * Path of one vertical bar growing up off the baseline. A height of 0
             * (an empty band and the entrance keyframe) gives the builder's
             * 1-px rounded stub.
             *
             * @param {number} xPos
             * @param {number} heightPx
             * @returns {string}
             */
            const barPath = (xPos, heightPx) =>
                roundedBarPath({
                    direction: "up",
                    base: innerHeight,
                    length: heightPx,
                    cross: xPos,
                    thickness: barWidth(),
                });
            /** @param {{label: string, value: number}} row */
            const xOf = (row) => (categorical(row.label) ?? 0) + inset();
            // A zero-value band is pinned to height 0 by its VALUE, not by the
            // scale: `linear(0)` can land a hair above the baseline (nice()/
            // float rounding), which would otherwise clamp the empty bar up to
            // the 2-px floor and make it indistinguishable from a single
            // occurrence. Height 0 → the builder's 1-px stub.
            /** @param {{label: string, value: number}} row */
            const heightOf = (row) => (row.value <= 0 ? 0 : innerHeight - linear(row.value));

            // Value label above each bar — mirrors the histogram mockup
            // where the count floats over the bar instead of relying on
            // a y-axis to be read off. Created here (not in a later pass)
            // so its entrance rides the bar inside the SAME _runEntry
            // closure — a second _runEntry would overwrite the first's
            // held closure and strand the bars at the baseline under
            // reveal-on-scroll.
            /** @param {{label: string, value: number}} row */
            const labelY = (row) => linear(row.value) - 6;
            const values = inner
                .append("g")
                .attr("class", "msc-bar-chart-bar-values")
                .selectAll("text.msc-bar-chart-bar-value")
                .data(rows)
                .enter()
                .append("text")
                .attr("class", "msc-bar-chart-bar-value")
                .attr("x", (row) => (categorical(row.label) ?? 0) + categorical.bandwidth() / 2)
                .attr("text-anchor", "middle")
                .text((row) => (row.value > 0 ? formatNumber(row.value) : ""));

            // Initial keyframe: every bar collapsed to the baseline
            // (height 0) with its value label resting on the baseline.
            bars.attr("d", (row) => barPath(xOf(row), 0));
            values.attr("y", innerHeight - 6);

            // Entrance: each bar grows up from the baseline to its value
            // (the label riding the bar tip), staggered by bar index for a
            // left-to-right sweep. _runEntry animates inline by default,
            // holds the initial keyframe for reveal-on-scroll, or — under
            // reduced motion — jumps straight to the final state.
            const ENTRY_MS = 600;
            const STAGGER_MS = 40;
            /** @param {{label: string, value: number}} row */
            const barGrowTween = (row) => {
                const grow = interpolate(0, heightOf(row));
                return (/** @type {number} */ t) => barPath(xOf(row), grow(t));
            };
            /** @param {{label: string, value: number}} row */
            const labelRideTween = (row) => {
                const grow = interpolate(0, heightOf(row));
                return (/** @type {number} */ t) => String(innerHeight - grow(t) - 6);
            };
            this._runEntry((animate) => {
                this._enterTween(
                    bars,
                    animate,
                    "bar-enter",
                    ENTRY_MS,
                    (selection) => selection.attr("d", (row) => barPath(xOf(row), heightOf(row))),
                    (transition) =>
                        transition
                            .delay((_row, index) => index * STAGGER_MS)
                            .attrTween("d", barGrowTween),
                );
                this._enterTween(
                    values,
                    animate,
                    "bar-value-enter",
                    ENTRY_MS,
                    (selection) => selection.attr("y", labelY),
                    (transition) =>
                        transition
                            .delay((_row, index) => index * STAGGER_MS)
                            .attrTween("y", labelRideTween),
                );
            });

            if (this.thinCategoryLabels) {
                const root = svg.node();
                const valueNodes = values.nodes();
                let measuredWithVisibleHost = this.target.clientWidth > 0;

                this.#relayoutBars = () => {
                    if (root?.parentNode !== this.target || this.target.clientWidth <= 0) {
                        return false;
                    }

                    const nextWidth = this._resolveWidth(600, 240);
                    if (nextWidth === width && measuredWithVisibleHost) {
                        return false;
                    }
                    if (brush?.active()) {
                        retryRelayout = true;

                        return false;
                    }

                    width = nextWidth;
                    measuredWithVisibleHost = true;
                    const nextInnerWidth = width - margin.left - margin.right;
                    categorical.range([0, nextInnerWidth]);
                    svg.attr("viewBox", `0 0 ${width} ${height}`);
                    renderCategoryAxis();
                    categoryAxisGroup
                        .select(".msc-bar-chart-x-axis-rule")
                        .attr("x2", nextInnerWidth);
                    inner.select(".msc-bar-chart-x-label").attr("x", nextInnerWidth / 2);

                    // The value follows the same entrance progress as its bar.
                    // Keep the current y keyframe and let any running tween
                    // continue using the updated scale, without starting it again.
                    bars.attr("d", (row, index) => {
                        const y = Number(valueNodes[index]?.getAttribute("y"));

                        return barPath(xOf(row), row.value <= 0 ? 0 : innerHeight - y - 6);
                    });
                    values.attr(
                        "x",
                        (row) => (categorical(row.label) ?? 0) + categorical.bandwidth() / 2,
                    );
                    brush?.resize(nextInnerWidth);

                    return true;
                };
            }
        } else {
            // Horizontal layout: render as plain rectangles (no
            // mockup precedent for rounded ends on horizontal bars).
            bars.attr("d", (row) => {
                const yPos = categorical(row.label) ?? 0;
                const widthPx = linear(row.value);
                const heightPx = categorical.bandwidth();
                const rect = path();
                rect.moveTo(0, yPos);
                rect.lineTo(widthPx, yPos);
                rect.lineTo(widthPx, yPos + heightPx);
                rect.lineTo(0, yPos + heightPx);
                rect.closePath();
                return rect.toString();
            });
        }

        bars.call(bindTooltipMarks, {
            root: svg,
            tooltip,
            show: (event, row) => {
                const header = row.tooltipLabel === "" ? row.label : row.tooltipLabel;
                const body = row.tooltip === "" ? formatNumber(row.value) : row.tooltip;
                tooltip.show(event, tooltipLines(tooltipHeader(header), tooltipStat(body)));
            },
        });

        if (this._brushEnabled) {
            brush = this._attachBrush(
                inner,
                categorical,
                rows,
                isVertical,
                innerWidth,
                innerHeight,
                () => {
                    if (retryRelayout) {
                        retryRelayout = false;
                        const scheduled = this.#relayoutBars;
                        queueMicrotask(() => {
                            if (this.#relayoutBars === scheduled) {
                                this.relayout();
                            }
                        });
                    }
                },
            );
        }

        return /** @type {SVGSVGElement} */ (svg.node());
    }

    /**
     * Attach a d3-brush along the categorical axis. The brush emits a
     * `selectionChanged` CustomEvent on the host element with `detail = {
     * labels: string[] }` so the consumer can cross-filter without depending on
     * d3 internals.
     *
     * @param {import("d3-selection").Selection<SVGGElement, unknown, null, undefined>} inner
     * @param {import("d3-scale").ScaleBand<string>} categorical
     * @param {Array<{label: string}>} rows
     * @param {boolean} isVertical
     * @param {number} innerWidth
     * @param {number} innerHeight
     * @param {() => void} onSettled Called when a drag of the user ends.
     *
     * @returns {{active: () => boolean, resize: (nextWidth: number) => void}} A handle that
     *   tells whether a drag is running and rescales the brush and its selection to a new
     *   width without emitting `selectionChanged`.
     */
    _attachBrush(inner, categorical, rows, isVertical, innerWidth, innerHeight, onSettled) {
        const brushAxisLength = isVertical ? innerWidth : innerHeight;
        let extentWidth = innerWidth;
        let dragging = false;
        let resizing = false;
        const target = this.target;

        const brush = brushX().extent([
            [0, 0],
            isVertical ? [innerWidth, innerHeight] : [innerHeight, innerWidth],
        ]);

        brush.on("start.relayout", () => {
            if (!resizing) {
                dragging = true;
            }
        });
        brush.on("end.relayout", () => {
            if (!resizing) {
                dragging = false;
                onSettled();
            }
        });

        brush.on("end", (event) => {
            if (resizing) {
                return;
            }

            if (event.selection === null) {
                target.dispatchEvent(
                    new CustomEvent("selectionChanged", {
                        detail: { labels: [] },
                    }),
                );
                return;
            }

            const [lo, hi] = event.selection;
            const selectedLabels = rows
                .map((row) => row.label)
                .filter((label) => {
                    const start = categorical(label);
                    if (typeof start !== "number") {
                        return false;
                    }
                    const end = start + categorical.bandwidth();
                    return end > lo && start < hi;
                });

            target.dispatchEvent(
                new CustomEvent("selectionChanged", {
                    detail: { labels: selectedLabels },
                }),
            );
        });

        const brushLayer = inner.append("g").attr("class", "msc-bar-chart-bar-brush");

        if (!isVertical) {
            // For horizontal bars the brush runs along the value
            // axis (visually horizontal), so the categorical-axis
            // length is `innerHeight`; rotate the brush group to
            // align with the categorical axis.
            brushLayer.attr("transform", `rotate(90) translate(0, -${brushAxisLength})`);
        }

        brushLayer.call(brush);

        return {
            active: () => dragging,
            /** @param {number} nextWidth */
            resize: (nextWidth) => {
                const node = brushLayer.node();
                const selection = node === null ? null : brushSelection(node);
                const ratio = extentWidth > 0 ? nextWidth / extentWidth : 1;
                extentWidth = nextWidth;
                brush.extent([
                    [0, 0],
                    [nextWidth, innerHeight],
                ]);
                resizing = true;

                try {
                    brushLayer.call(brush);
                    if (
                        selection !== null &&
                        typeof selection[0] === "number" &&
                        typeof selection[1] === "number"
                    ) {
                        brushLayer.call(brush.move, [selection[0] * ratio, selection[1] * ratio]);
                    }
                } finally {
                    resizing = false;
                }
            },
        };
    }
}
