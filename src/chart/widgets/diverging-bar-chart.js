/**
 * This file is part of the package magicsunday/webtrees-chart-lib.
 *
 * For the full copyright and license information, please read the
 * LICENSE file distributed with this source code.
 */

import { max as d3Max } from "d3-array";
import {
    easeBackOut,
    easeBounceOut,
    easeCubicInOut,
    easeCubicOut,
    easeElasticOut,
    easeExpOut,
    easeLinear,
    easeQuadOut,
    easeSinOut,
} from "d3-ease";
import { scaleBand, scaleLinear } from "d3-scale";
import { select } from "d3-selection";
import { formatNumber } from "../../text/format-number.js";

import { roundedBarPath } from "../bars/rounded-bar-path.js";
import { createChartTooltip, tooltipHeader, tooltipLines, tooltipStat } from "../tooltip.js";
import { bindTooltipMarks, markLabel } from "../tooltip-marks.js";
import BaseWidget from "./base-widget.js";

/**
 * Corner radius of the bars. The bars are thin (see `BAR_THICKNESS`), where this
 * radius is half the thickness and rounds each end into a cap, which reads
 * better than the smaller radius of the thicker bars of the other bar widgets.
 * A bar thinner than that clamps the radius to half its own thickness.
 */
const BAR_RADIUS = 7;

/**
 * The pixel thickness cap of each bar.
 */
const BAR_THICKNESS = 14;

/**
 * Named easings the `ease` option accepts as a string, so a consumer that wires
 * the widget through markup (no function reference) can still pick the feel.
 * A d3-ease function may also be passed directly. Default: `cubic-out`.
 *
 * @type {Record<string, (t: number) => number>}
 */
const EASINGS = {
    linear: easeLinear,
    "cubic-out": easeCubicOut,
    "cubic-in-out": easeCubicInOut,
    "quad-out": easeQuadOut,
    "sin-out": easeSinOut,
    "exp-out": easeExpOut,
    "back-out": easeBackOut,
    "bounce-out": easeBounceOut,
    "elastic-out": easeElasticOut,
};

/**
 * Diverging (two-sided) bar chart with an optional group picker — a
 * domain-neutral comparison of two opposing series across shared row
 * categories. The classic use is a demographic population pyramid (male vs.
 * female deaths per age band, picked per century), but nothing here is sex- or
 * age-specific: any two opposing series work (e.g. wins vs. losses per team
 * picked per season, imports vs. exports per goods class picked per year). With
 * a single group the chart is a static two-sided bar chart with no picker.
 *
 * Data contract (`draw(data)`):
 *
 *     {
 *       groups: string[],   // picker options; one selectable column-set each
 *       bands:  string[],   // shared row categories, top → bottom order
 *       data:   Array<Array<{ left: number, right: number }>>
 *                           // data[groupIndex][bandIndex] = the two counts
 *     }
 *
 * The `left` series grows leftward from the centre gutter, the `right` series
 * grows rightward; both share ONE value scale (the peak count across both sides
 * of the *selected* group) so bar lengths are directly comparable. The band
 * label is printed once in the centre gutter, framed by two rules. The picker
 * (rendered only when there is more than one group) sits above the chart and
 * redraws only the bars on switch.
 *
 * Options (all optional):
 *
 *     width?:        number                    // viewBox width  (default 720)
 *     height?:       number                    // accepted but INERT — the height is content-driven
 *                                              // from the band count (see the constructor)
 *     ease?:         string|((t:number)=>number) // entrance/switch easing — a d3-ease fn or a name from EASINGS (default "cubic-out")
 *     leftLabel?:    string                    // caption above the left column
 *     rightLabel?:   string                    // caption above the right column
 *     axisLabel?:    string                    // centre gutter title (e.g. "Age")
 *     categoryUnit?: string                    // unit appended to the band in the tooltip (e.g. "years")
 *     valueLabel?:   string                    // unit appended to the count in the tooltip (e.g. "individuals")
 *     groupLabel?:   (group: string) => string // formats each picker button's text
 *     ariaLabel?:    string                    // accessible label on the host <svg>
 *     emptyMessage?: string                    // placeholder text when data is empty
 *
 * Styling hooks (the consumer's stylesheet owns colour — the widget ships no
 * opinionated palette): the root is `.msc-diverging-bar-chart`; the group picker
 * is `.msc-diverging-bar-chart-picker` wrapping its
 * `.msc-diverging-bar-chart-group` buttons (rendered only for a multi-group
 * dataset). A single-group dataset has no picker; its lone group label is
 * printed once as `.msc-diverging-bar-chart-caption` so the static chart still
 * names the group it shows. The chart svg is
 * `.msc-diverging-bar-chart-svg`. Inside it the bar groups are
 * `.msc-diverging-bar-chart-bars-left` / `-bars-right` (each holding
 * `path.msc-diverging-bar-chart-bar-left` / `-bar-right`, outer corners rounded;
 * a zero band's bar carries the `.msc-diverging-bar-chart-bar--empty` modifier),
 * the band labels live in `.msc-diverging-bar-chart-bands`
 * (`text.msc-diverging-bar-chart-band`), the per-bar values in
 * `.msc-diverging-bar-chart-values`
 * (`text.msc-diverging-bar-chart-value-left` / `-value-right`), the side headers
 * in `.msc-diverging-bar-chart-header`
 * (`text.msc-diverging-bar-chart-sidelabel-left` / `-right`,
 * `.msc-diverging-bar-chart-axis-title`), and the centre rules in
 * `.msc-diverging-bar-chart-separators`
 * (`line.msc-diverging-bar-chart-separator`).
 *
 * @author  Rico Sonntag <mail@ricosonntag.de>
 * @license https://opensource.org/licenses/GPL-3.0 GNU General Public License v3.0
 * @link    https://github.com/magicsunday/webtrees-chart-lib/
 */
export default class DivergingBarChart extends BaseWidget {
    /**
     * @param {string|HTMLElement} target
     * @param {{
     *     width?: number,
     *     height?: number,
     *     ease?: string | ((t: number) => number),
     *     leftLabel?: string,
     *     rightLabel?: string,
     *     axisLabel?: string,
     *     categoryUnit?: string,
     *     valueLabel?: string,
     *     groupLabel?: (group: string) => string,
     *     ariaLabel?: string,
     *     emptyMessage?: string
     * }} [options]
     */
    constructor(target, options) {
        super(target, options, { emptyMessage: "" });

        // Width resolves responsively at draw time (see `_drawBars`); height is
        // content-driven from the band count, so the inherited `height`
        // accessor stays inert. Both `_width` / `_height` keep the
        // BaseWidget-set value (an explicit override, or `undefined` for
        // responsive) rather than an eager constructor resolution, so
        // `widget.width` reports `undefined` when unset like every other widget.
        this.leftLabel = this.options.leftLabel;
        this.rightLabel = this.options.rightLabel;
        this.axisLabel = this.options.axisLabel;
        this.categoryUnit = this.options.categoryUnit;
        this.valueLabel = this.options.valueLabel;
        this.ease = this.options.ease;
        this.groupLabel = this.options.groupLabel;

        /**
         * Per-band outward lengths of the last render, kept so a picker switch
         * can morph each bar from its current length to the new one (resize in
         * place) instead of regrowing from the gutter.
         *
         * @type {{left: Array<number>, right: Array<number>}}
         */
        this._prevLen = { left: [], right: [] };

        /**
         * The single shared body-level tooltip, lazily created on first draw and
         * reused across picker re-draws so a hover left visible on a bar that a
         * group switch removes can be hidden explicitly.
         *
         * @type {ReturnType<typeof createChartTooltip>|null}
         */
        this._tooltip = null;

        /**
         * Index of the group currently shown by the picker.
         *
         * @type {number}
         */
        this._activeGroup = 0;

        /**
         * Normalised payload kept so the picker can redraw a different group
         * without the consumer re-supplying the data.
         *
         * @type {{groups: Array<string>, bands: Array<string>, data: Array<Array<{left: number, right: number}>>}|null}
         */
        this._model = null;
    }

    /**
     * The caption rendered under the left-hand series.
     *
     * @returns {string}
     */
    get leftLabel() {
        return /** @type {string} */ (this._leftLabel);
    }

    /**
     * @param {string|undefined} value A non-string value falls back to an empty caption.
     */
    set leftLabel(value) {
        this._leftLabel = typeof value === "string" ? value : "";
    }

    /**
     * The caption rendered under the right-hand series.
     *
     * @returns {string}
     */
    get rightLabel() {
        return /** @type {string} */ (this._rightLabel);
    }

    /**
     * @param {string|undefined} value A non-string value falls back to an empty caption.
     */
    set rightLabel(value) {
        this._rightLabel = typeof value === "string" ? value : "";
    }

    /**
     * The label for the shared value axis.
     *
     * @returns {string}
     */
    get axisLabel() {
        return /** @type {string} */ (this._axisLabel);
    }

    /**
     * @param {string|undefined} value A non-string value falls back to an empty label.
     */
    set axisLabel(value) {
        this._axisLabel = typeof value === "string" ? value : "";
    }

    /**
     * The unit suffix appended to each category band label.
     *
     * @returns {string}
     */
    get categoryUnit() {
        return /** @type {string} */ (this._categoryUnit);
    }

    /**
     * @param {string|undefined} value A non-string value falls back to an empty unit.
     */
    set categoryUnit(value) {
        this._categoryUnit = typeof value === "string" ? value : "";
    }

    /**
     * The label describing the magnitude each bar encodes.
     *
     * @returns {string}
     */
    get valueLabel() {
        return /** @type {string} */ (this._valueLabel);
    }

    /**
     * @param {string|undefined} value A non-string value falls back to an empty label.
     */
    set valueLabel(value) {
        this._valueLabel = typeof value === "string" ? value : "";
    }

    /**
     * The resolved easing function used for the bar-length transitions.
     *
     * @returns {(normalizedTime: number) => number}
     */
    get ease() {
        return /** @type {(normalizedTime: number) => number} */ (this._ease);
    }

    /**
     * @param {((normalizedTime: number) => number)|string|undefined} value A function is
     *   used directly; a string selects a named easing; anything else falls back to cubic-out.
     */
    set ease(value) {
        // A non-string key (e.g. undefined) simply misses the table.
        this._ease =
            typeof value === "function"
                ? value
                : (EASINGS[/** @type {string} */ (value)] ?? easeCubicOut);
    }

    /**
     * The formatter turning a raw group key into its picker label.
     *
     * @returns {(group: string) => string}
     */
    get groupLabel() {
        return /** @type {(group: string) => string} */ (this._groupFormat);
    }

    /**
     * @param {((group: string) => string)|undefined} value A non-function value falls back
     *   to the identity `String(group)` formatter.
     */
    set groupLabel(value) {
        this._groupFormat =
            typeof value === "function" ? value : (/** @type {string} */ group) => String(group);
    }

    /**
     * @param {{groups: Array<string>, bands: Array<string>, data: Array<Array<{left: number, right: number}>>}|null|undefined} data
     * @returns {SVGSVGElement|HTMLElement}
     */
    draw(data) {
        this._clearRoot("div.msc-diverging-bar-chart");

        const model = sanitize(data);
        this._model = model;

        if (model === null) {
            return this.renderEmptyState(this.emptyMessage);
        }

        // Default to the most recent group that carries any count; falls back to
        // the last column so an all-zero dataset still renders a stable view.
        this._activeGroup = model.groups.length - 1;
        for (let i = model.groups.length - 1; i >= 0; i -= 1) {
            if (columnTotal(model.data[i]) > 0) {
                this._activeGroup = i;
                break;
            }
        }

        const root = select(this.target).append("div").attr("class", "msc-diverging-bar-chart");

        // A single group has nothing to switch between, so the picker is omitted
        // entirely and the chart renders as a static two-sided bar chart. The
        // viewer still needs to know which group it shows (e.g. which century),
        // so the lone group's label is printed once as a static caption in the
        // picker's place; the picker buttons already label every group when
        // there is more than one.
        if (model.groups.length > 1) {
            this._picker = root.append("div").attr("class", "msc-diverging-bar-chart-picker");
            this._picker
                .selectAll("button.msc-diverging-bar-chart-group")
                .data(model.groups)
                .enter()
                .append("button")
                .attr("type", "button")
                .attr("class", "msc-diverging-bar-chart-group")
                .text((group) => this.groupLabel(group))
                .on("click", (_event, group) => {
                    this._activeGroup = model.groups.indexOf(group);
                    this._drawBars(true);
                    this._syncPicker();
                });
        } else {
            this._picker = null;
            root.append("div")
                .attr("class", "msc-diverging-bar-chart-caption")
                // sanitize() returns null for an empty group list.
                .text(this.groupLabel(/** @type {string} */ (model.groups[0])));
        }

        this._chart = root.append("div").attr("class", "msc-diverging-bar-chart-plot");
        this._drawBars(false);
        this._syncPicker();

        return /** @type {HTMLDivElement} */ (root.node());
    }

    /**
     * Render (or redraw) the bars for the active group. When `animate` is true
     * the bars grow from the centre axis; otherwise the entrance is run through
     * {@see _runEntry} so reveal-on-scroll and reduced-motion are honoured.
     *
     * @param {boolean} pickerSwitch True when triggered by a picker click (animate inline)
     *
     * @private
     */
    _drawBars(pickerSwitch) {
        const model = this._model;
        if (model === null) {
            return;
        }

        const W = this._resolveWidth(720);
        const bands = model.bands;
        const column = model.data[this._activeGroup] ?? [];

        // Lay the bands out at a fixed row pitch (bar thickness + a small gap) and
        // size the viewBox to fit, so the bar-to-bar spacing matches the design
        // regardless of band count — the chart is exactly as tall as its rows
        // need rather than a fixed height stretched across them.
        const yTop = 24;
        const yBottom = 18;
        const rowGap = 13;
        const rowStep = BAR_THICKNESS + rowGap;
        const H = yTop + bands.length * rowStep + yBottom;

        // Hide the shared tooltip before tearing down the SVG: a bar hovered when
        // the group is switched never receives its own mouseleave, so its tooltip
        // would otherwise stay visible over the freshly drawn bars.
        this._tooltip = this._tooltip ?? createChartTooltip();
        this._tooltip.hide();

        // draw() creates the plot container before the first _drawBars() call.
        const chart = /** @type {NonNullable<typeof this._chart>} */ (this._chart);
        chart.selectAll("svg.msc-diverging-bar-chart-svg").remove();

        const svg = chart
            .append("svg")
            .attr("class", "msc-diverging-bar-chart-svg")
            .attr("viewBox", `0 0 ${W} ${H}`)
            .attr("preserveAspectRatio", "xMidYMid meet")
            .attr("role", "img")
            .attr("aria-label", this.ariaLabel === "" ? null : this.ariaLabel);

        // Group the plot into nested <g> layers under one wrapper, in paint
        // order: header captions, the gutter separators, the two bar fields,
        // then the band labels and value captions on top.
        const inner = svg.append("g").attr("class", "msc-diverging-bar-chart-inner");
        const headerG = inner.append("g").attr("class", "msc-diverging-bar-chart-header");
        const separatorG = inner.append("g").attr("class", "msc-diverging-bar-chart-separators");
        const leftG = inner.append("g").attr("class", "msc-diverging-bar-chart-bars-left");
        const rightG = inner.append("g").attr("class", "msc-diverging-bar-chart-bars-right");
        const bandG = inner.append("g").attr("class", "msc-diverging-bar-chart-bands");
        const valueG = inner.append("g").attr("class", "msc-diverging-bar-chart-values");

        // Centre gutter (band labels) framed by the separator rules at
        // ±gutterHalf — an 80-px-wide axis column matching the design — plus a
        // small margin for the value captions at the outer bar ends. The bars
        // start a further `barGap` out from the separators so there is clear air
        // between each rule and the bar it borders; both bar fields therefore
        // begin at ±barStart.
        const gutterHalf = 40;
        const barGap = 8;
        const barStart = gutterHalf + barGap;
        const margin = 40;
        const centre = W / 2;
        const leftRange = [centre - barStart, margin];
        const rightRange = [centre + barStart, W - margin];

        const yBot = H - yBottom;
        // Each band spans one full row pitch, so the bar (thinner than the band)
        // is centred in it and the gap between neighbouring bars is the row gap.
        const yBand = scaleBand().domain(bands).range([yTop, yBot]);

        const maxValue = d3Max(column, (cell) => Math.max(cell.left, cell.right)) || 1;
        const leftScale = scaleLinear().domain([0, maxValue]).range(leftRange);
        const rightScale = scaleLinear().domain([0, maxValue]).range(rightRange);

        const barH = Math.min(yBand.bandwidth(), BAR_THICKNESS);
        const inset = (yBand.bandwidth() - barH) / 2;

        // Side captions hug the centre gutter, aligned to where each field's
        // bars start: the left caption is right-aligned at the left bar-start,
        // the right caption left-aligned at the right bar-start. Omitted when no
        // label is supplied.
        if (this._leftLabel !== "") {
            headerG
                .append("text")
                .attr(
                    "class",
                    "msc-diverging-bar-chart-sidelabel msc-diverging-bar-chart-sidelabel-left",
                )
                .attr("x", centre - barStart)
                .attr("y", 14)
                .attr("text-anchor", "end")
                .text(this.leftLabel);
        }
        if (this._rightLabel !== "") {
            headerG
                .append("text")
                .attr(
                    "class",
                    "msc-diverging-bar-chart-sidelabel msc-diverging-bar-chart-sidelabel-right",
                )
                .attr("x", centre + barStart)
                .attr("y", 14)
                .attr("text-anchor", "start")
                .text(this.rightLabel);
        }

        // Centre axis title above the band-label gutter, completing the
        // three-part header that frames the two columns. Omitted when unset.
        if (this._axisLabel !== "") {
            headerG
                .append("text")
                .attr("class", "msc-diverging-bar-chart-axis-title")
                .attr("x", centre)
                .attr("y", 14)
                .attr("text-anchor", "middle")
                .text(this.axisLabel);
        }

        // Two solid rules frame the centre gutter — one on each side of the
        // band-label column — separating it from the left and right bar fields.
        for (const sx of [centre - gutterHalf, centre + gutterHalf]) {
            separatorG
                .append("line")
                .attr("class", "msc-diverging-bar-chart-separator")
                .attr("x1", sx)
                .attr("x2", sx)
                .attr("y1", yTop)
                .attr("y2", yBot);
        }

        const tooltip = this._tooltip;
        // The place of the bar already tells left vs. right, so the tooltip drops
        // the side and reads "<band> <categoryUnit>" + "<count> <valueLabel>"
        // (both units optional). E.g. "80–89 years" / "17 individuals".
        /**
         * @param {string} category
         * @param {number} value
         */
        const tip = (category, value) => {
            const unit = this._categoryUnit === "" ? "" : ` ${this._categoryUnit}`;
            const label = this._valueLabel === "" ? "" : ` ${this._valueLabel}`;
            // Count and its unit share one stat span so "4 individuals" reads as
            // a single uniformly-styled figure, not a big number + muted word.
            return tooltipLines(
                tooltipHeader(`${category}${unit}`),
                tooltipStat(`${formatNumber(value)}${label}`),
            );
        };

        /** @typedef {{band: string, left: number, right: number, y: number}} DivergingRow */
        /** @typedef {import("d3-selection").Selection<SVGPathElement, DivergingRow, SVGGElement, unknown>} DivergingBars */
        /** @typedef {import("d3-selection").Selection<SVGTextElement, DivergingRow, SVGGElement, unknown>} DivergingCaptions */
        /** @typedef {(r: DivergingRow, len: number) => string} DivergingPathFn */
        /** @type {DivergingRow[]} */
        const rows = bands.map((band, i) => ({
            band,
            left: column[i] ? column[i].left : 0,
            right: column[i] ? column[i].right : 0,
            y: (yBand(band) ?? 0) + inset,
        }));

        // Band labels in the centre gutter.
        bandG
            .selectAll("text.msc-diverging-bar-chart-band")
            .data(rows)
            .enter()
            .append("text")
            .attr("class", "msc-diverging-bar-chart-band")
            .attr("x", centre)
            .attr("y", (r) => r.y + barH / 2)
            .attr("text-anchor", "middle")
            .attr("dominant-baseline", "central")
            .text((r) => r.band);

        // Per-bar count captions at each bar's outer end — left series to the
        // left of its bar, right series to the right — so the exact figure reads
        // without a hover. A zero band shows no caption to keep the column quiet.
        // Their x rides the bar tip (set + animated by applyBoth below) so the
        // number is pushed outward as the bar grows rather than waiting at the
        // final spot.
        const leftValues = valueG
            .selectAll("text.msc-diverging-bar-chart-value-left")
            .data(rows)
            .enter()
            .append("text")
            .attr("class", "msc-diverging-bar-chart-value msc-diverging-bar-chart-value-left")
            .attr("y", (r) => r.y + barH / 2)
            .attr("text-anchor", "end")
            .attr("dominant-baseline", "central")
            .text((r) => (r.left > 0 ? formatNumber(r.left) : ""));

        const rightValues = valueG
            .selectAll("text.msc-diverging-bar-chart-value-right")
            .data(rows)
            .enter()
            .append("text")
            .attr("class", "msc-diverging-bar-chart-value msc-diverging-bar-chart-value-right")
            .attr("y", (r) => r.y + barH / 2)
            .attr("text-anchor", "start")
            .attr("dominant-baseline", "central")
            .text((r) => (r.right > 0 ? formatNumber(r.right) : ""));

        // Animate a bar field and its value captions together from a start
        // length to the target length, rebuilding the rounded-outer-corner path
        // and re-placing the caption at the bar tip each frame — so the number
        // rides the growing/​shrinking bar instead of waiting at the final spot.
        // The first entrance starts from 0 (bars unfurl out of the gutter); a
        // picker switch starts from the bar's CURRENT length so it just resizes
        // in place.
        /**
         * @param {DivergingBars}                 bars
         * @param {DivergingCaptions}             captions
         * @param {(len: number) => number}       capX
         * @param {(i: number) => number}         fromLenFn
         * @param {(r: DivergingRow) => number}   toLenFn
         * @param {DivergingPathFn}               pathFn
         * @param {boolean}                       doAnimate
         * @param {number}                        duration
         */
        const applyFinal = (
            bars,
            captions,
            capX,
            fromLenFn,
            toLenFn,
            pathFn,
            doAnimate,
            duration,
        ) => {
            this._enterTween(
                bars,
                doAnimate,
                "pyramid-bars",
                duration,
                (sel) => sel.attr("d", (r) => pathFn(r, toLenFn(r))),
                (tr) =>
                    tr.attrTween("d", (r, i) => {
                        const from = fromLenFn(i);
                        const to = toLenFn(r);
                        return (t) => pathFn(r, from + (to - from) * t);
                    }),
                this._ease,
            );

            this._enterTween(
                captions,
                doAnimate,
                "pyramid-caps",
                duration,
                (sel) => sel.attr("x", (r) => capX(toLenFn(r))),
                (tr) =>
                    tr.attrTween("x", (r, i) => {
                        const from = fromLenFn(i);
                        const to = toLenFn(r);
                        return (t) => String(capX(from + (to - from) * t));
                    }),
                this._ease,
            );
        };

        // Left series bars (grow left from the gutter inner edge). A zero band
        // keeps a 1-px placeholder pinned to the gutter (like the bar-chart) so
        // the row still reads as present.
        const leftInnerX = centre - barStart;
        /** @param {DivergingRow} r */
        const leftLen = (r) => Math.max(0, leftInnerX - leftScale(r.left));
        /** @type {DivergingPathFn} */
        const leftPath = (r, len) =>
            roundedBarPath({
                direction: "left",
                base: leftInnerX,
                length: len,
                cross: r.y,
                thickness: barH,
                radius: BAR_RADIUS,
            });
        const leftBars = leftG
            .selectAll("path.msc-diverging-bar-chart-bar-left")
            .data(rows)
            .enter()
            .append("path")
            .attr("class", "msc-diverging-bar-chart-bar-left")
            .classed("msc-diverging-bar-chart-bar--empty", (r) => r.left === 0)
            .call(bindTooltipMarks, {
                root: svg,
                tooltip,
                label: (r) => markLabel(r.band, this.leftLabel, r.left),
                show: (event, r) => tooltip.show(event, tip(r.band, r.left)),
            });

        // Right series bars (grow right from the gutter inner edge).
        const rightInnerX = centre + barStart;
        /** @param {DivergingRow} r */
        const rightLen = (r) => Math.max(0, rightScale(r.right) - rightInnerX);
        /** @type {DivergingPathFn} */
        const rightPath = (r, len) =>
            roundedBarPath({
                direction: "right",
                base: rightInnerX,
                length: len,
                cross: r.y,
                thickness: barH,
                radius: BAR_RADIUS,
            });
        const rightBars = rightG
            .selectAll("path.msc-diverging-bar-chart-bar-right")
            .data(rows)
            .enter()
            .append("path")
            .attr("class", "msc-diverging-bar-chart-bar-right")
            .classed("msc-diverging-bar-chart-bar--empty", (r) => r.right === 0)
            .call(bindTooltipMarks, {
                root: svg,
                tooltip,
                label: (r) => markLabel(r.band, this.rightLabel, r.right),
                show: (event, r) => tooltip.show(event, tip(r.band, r.right)),
            });

        // Capture the previous render's per-band lengths BEFORE overwriting them
        // with this column's targets, so a picker switch morphs from where each
        // bar currently is. The first draw has no history → start length 0.
        const prevLeft = this._prevLen.left;
        const prevRight = this._prevLen.right;
        this._prevLen = {
            left: rows.map((r) => leftLen(r)),
            right: rows.map((r) => rightLen(r)),
        };
        /** @type {(i: number) => number} */
        const fromLeft = pickerSwitch ? (i) => prevLeft[i] ?? 0 : () => 0;
        /** @type {(i: number) => number} */
        const fromRight = pickerSwitch ? (i) => prevRight[i] ?? 0 : () => 0;

        // Caption x rides the bar tip: 4 px beyond the outward edge (end-anchored
        // left of the left bar, start-anchored right of the right bar).
        /** @param {number} len */
        const leftCapX = (len) => leftInnerX - len - 4;
        /** @param {number} len */
        const rightCapX = (len) => rightInnerX + len + 4;

        // Hold the "from" keyframe on the freshly-created nodes IMMEDIATELY,
        // before the (possibly reveal-deferred) entry closure runs — otherwise a
        // deferred entry would leave the bars without a `d` and the captions
        // without an `x` (collapsing every number onto the gutter) until
        // playEntry finally fires.
        /**
         * @param {DivergingBars}           bars
         * @param {DivergingCaptions}       captions
         * @param {(len: number) => number} capX
         * @param {(i: number) => number}   fromLenFn
         * @param {DivergingPathFn}         pathFn
         */
        const holdFrom = (bars, captions, capX, fromLenFn, pathFn) => {
            bars.attr("d", (r, i) => pathFn(r, fromLenFn(i)));
            captions.attr("x", (_r, i) => capX(fromLenFn(i)));
        };
        holdFrom(leftBars, leftValues, leftCapX, fromLeft, leftPath);
        holdFrom(rightBars, rightValues, rightCapX, fromRight, rightPath);

        // Animate BOTH columns through ONE closure. _runEntry holds a single
        // deferred entry, so the two columns must share it — two separate
        // _runEntry calls would let the second overwrite the first and leave one
        // column stuck at its initial keyframe when the reveal finally plays.
        /**
         * @param {boolean} doAnimate
         * @param {number}  duration
         */
        const applyBoth = (doAnimate, duration) => {
            applyFinal(
                leftBars,
                leftValues,
                leftCapX,
                fromLeft,
                leftLen,
                leftPath,
                doAnimate,
                duration,
            );
            applyFinal(
                rightBars,
                rightValues,
                rightCapX,
                fromRight,
                rightLen,
                rightPath,
                doAnimate,
                duration,
            );
        };

        // A picker switch re-draws while the card is already on screen, so it
        // animates inline immediately. Routing it through the reveal-gated
        // _runEntry would hold the new bars at width 0 until a playEntry that,
        // for a one-shot reveal, has already fired and will never fire again.
        if (pickerSwitch) {
            // Retire any still-held reveal entry: it captured the previous
            // group's now-removed <rect> nodes, so playing it later would animate
            // detached nodes. The switched-in bars are handled here.
            this._entry = null;
            applyBoth(!this._prefersReducedMotion(), 600);

            return;
        }

        this._runEntry((doAnimate) => applyBoth(doAnimate, 900));
    }

    /**
     * Mirror the active group on the picker buttons and keep the pressed one inside
     * the picker when it scrolls. A picker without layout (a draw into a hidden or
     * detached host) reports no overflow, so it is not scrolled until a later switch.
     *
     * @private
     */
    _syncPicker() {
        const picker = this._picker;
        const element = picker?.node();

        if (!picker || !element) {
            return;
        }

        picker
            .selectAll("button.msc-diverging-bar-chart-group")
            .attr("aria-pressed", (_d, i) => (i === this._activeGroup ? "true" : "false"));

        if (element.scrollWidth <= element.clientWidth) {
            return;
        }

        const active = element.querySelector('button[aria-pressed="true"]');

        if (!active) {
            return;
        }

        // Compare physical edges in the same coordinate system, including in
        // RTL. Unlike scrollIntoView, this can only scroll the picker itself.
        const left = element.getBoundingClientRect().left + element.clientLeft;
        const right = left + element.clientWidth;
        const bounds = active.getBoundingClientRect();
        const offset = bounds.left < left ? bounds.left - left : Math.max(0, bounds.right - right);

        if (offset !== 0) {
            element.scrollBy({ left: offset, behavior: "instant" });
        }
    }
}

/**
 * Validate + normalise the payload. Returns null when there is no usable data
 * (no groups, no bands, or a malformed shape) so the caller can render the empty
 * state. Negative / non-finite counts are clamped to zero.
 *
 * @param {{groups: Array<string>, bands: Array<string>, data: Array<Array<{left: number, right: number}>>}|null|undefined} data
 * @returns {{groups: Array<string>, bands: Array<string>, data: Array<Array<{left: number, right: number}>>}|null}
 */
function sanitize(data) {
    if (data === null || typeof data !== "object") {
        return null;
    }

    const groups = Array.isArray(data.groups) ? data.groups.map(String) : [];
    const bands = Array.isArray(data.bands) ? data.bands.map(String) : [];
    const rawData = Array.isArray(data.data) ? data.data : [];

    if (groups.length === 0 || bands.length === 0) {
        return null;
    }

    const normalised = groups.map((_group, gi) => {
        const column = Array.isArray(rawData[gi]) ? rawData[gi] : [];
        return bands.map((_band, bi) => {
            const cell = column[bi];
            const left = cell ? Number(cell.left) : 0;
            const right = cell ? Number(cell.right) : 0;
            return {
                left: Number.isFinite(left) && left > 0 ? left : 0,
                right: Number.isFinite(right) && right > 0 ? right : 0,
            };
        });
    });

    return { groups, bands, data: normalised };
}

/**
 * Sum of the left + right counts in a group column.
 *
 * @param {Array<{left: number, right: number}>|undefined} column
 * @returns {number}
 */
function columnTotal(column) {
    if (!Array.isArray(column)) {
        return 0;
    }
    return column.reduce((sum, cell) => sum + cell.left + cell.right, 0);
}
