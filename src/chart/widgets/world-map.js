/**
 * This file is part of the package magicsunday/webtrees-chart-lib.
 *
 * For the full copyright and license information, please read the
 * LICENSE file distributed with this source code.
 */

import { max } from "d3-array";
import { geoEquirectangular, geoPath } from "d3-geo";
import { interpolateRgb } from "d3-interpolate";
import { interpolateBlues } from "d3-scale-chromatic";
import { select } from "d3-selection";
import { formatNumber } from "../../text/format-number.js";
import { createChartTooltip, tooltipHeader, tooltipLines, tooltipStat } from "../tooltip.js";
import { bindTooltipMarks } from "../tooltip-marks.js";
import BaseWidget from "./base-widget.js";

const DEFAULT_OPTIONS = {
    width: 640,
    height: 320,
};

/**
 * The lowest count of each color step. The steps grow by magnitude, because the
 * counts of a family tree do. With even steps the home country takes the full
 * color and the other countries look alike.
 */
const STEPS = [1, 10, 100, 1000];

/**
 * The radius of a point feature in pixels, for a country whose area is too small
 * for the map.
 */
const POINT_RADIUS = 3;

/**
 * D3-powered choropleth map. Geojson is consumer-owned (not bundled).
 *
 * Each data row joins to a map feature by case-insensitive ISO-3166-1 alpha-2,
 * with the row's `code` trimmed before lookup so backend whitespace (NBSP,
 * leading/trailing spaces from CSV imports) does not silently drop rows.
 * Country areas without a matching row render with `data-count="0"` and a neutral
 * fill via the `--chart-empty-fill` CSS variable. A row whose count is not
 * greater than zero is treated like a missing row.
 *
 * The colour of a feature is the step its count falls into, and a step has the
 * same colour in every map of the same accent. A feature with a `Point` geometry
 * stands for a country whose area is too small for the map. It is drawn as a
 * small circle, and only when it has a row.
 *
 * Caller-overridable: projection (must implement d3-geo's fitSize). The
 * constructor throws on a geojson that is not a FeatureCollection and drops
 * features that are not objects, so render never aborts mid-flight after
 * clearing the target. A feature without a known ISO code has no row.
 *
 * The widget emits no selection event.
 *
 * Styling hooks (the consumer's stylesheet owns the `--chart-empty-fill` tint —
 * the widget fills matched features inline from the colour scale): the root is
 * `svg.msc-world-map` holding one `path.msc-world-map-region` per drawn feature,
 * each carrying `data-iso` (the feature's resolved ISO code) and `data-count` (the
 * joined value, `0` when no row matched). With a shown `legendLabel` the svg
 * and the `div.msc-world-map-legend` below it sit in a `div.msc-world-map-frame`,
 * which then replaces the svg as the element in the host, so the host's own
 * layout cannot separate the two. `draw()` returns the svg in both cases.
 *
 * @author  Rico Sonntag <mail@ricosonntag.de>
 * @license https://opensource.org/licenses/GPL-3.0 GNU General Public License v3.0
 * @link    https://github.com/magicsunday/webtrees-chart-lib/
 */
export default class WorldMap extends BaseWidget {
    /**
     * @param {string|HTMLElement} target
     * @param {{
     *     geojson: object,
     *     projection?: ({fitSize: ((size: [number, number], object: object) => import("d3-geo").GeoProjection)})|undefined,
     *     accent?: string|undefined,
     *     legendLabel?: string|undefined,
     *     width?: number|undefined,
     *     height?: number|undefined
     * }} options
     * The inherited `emptyMessage` option is deliberately omitted: this widget
     * never renders the empty-state placeholder — `draw([])` keeps the map and
     * paints every country area with `emptyFill` — so an empty message has no effect.
     */
    constructor(target, options) {
        super(target, options);
        // Each config field is applied through its native setter so the
        // validation/normalisation lives in one place; the options object stays
        // the convenient bulk-init path and `widget.field = …` works afterwards.
        // `geojson` and `projection` are the exception: a map with no usable
        // geometry cannot render, so their setters throw rather than tolerantly
        // defaulting like the rest.
        this.geojson = this.options.geojson;
        this.projection = this.options.projection;
        // Unlike the other accent-bearing widgets, an unset accent must stay
        // `undefined` so draw falls back to the default blues palette rather than
        // painting `currentColor`; lower the inherited baseline before activating
        // the accessor. (The accent default is subclass-raised, not passed through
        // super, since world-map is the only widget that needs a non-baseline one.)
        /** @type {string|undefined} */
        this._defaultAccent = undefined;
        this.accent = this.options.accent;
        this.legendLabel = this.options.legendLabel;
    }

    /**
     * The localized caption of the colour scale legend. An empty string shows no
     * legend, and so does a draw that colours no country. The legend names the
     * range of each colour step up to the one of the highest count. Its height
     * counts against the widget's height. A host that
     * has no layout when it is drawn into (hidden or detached) cannot measure
     * the legend, so the widget then grows by the legend's height.
     *
     * @returns {string}
     */
    get legendLabel() {
        // The constructor always runs the setter, so the backing field is set.
        return /** @type {string} */ (this._legendLabel);
    }

    /**
     * @param {string|undefined} value The caption, stored trimmed. A missing or
     *   non-string value turns the legend off.
     */
    set legendLabel(value) {
        this._legendLabel = typeof value === "string" ? value.trim() : "";
    }

    /**
     * The GeoJSON `FeatureCollection` whose features are rendered as choropleth
     * regions. Null and undefined features are filtered out so draw never aborts
     * mid-flight after clearing the target.
     *
     * @returns {object}
     */
    get geojson() {
        // The setter throws on a missing value, so a constructed widget has one.
        return /** @type {object} */ (this._geojson);
    }

    /**
     * @param {object|undefined} value The GeoJSON FeatureCollection. Unlike the
     *   other options this is REQUIRED and its setter THROWS — a map without
     *   geometry cannot render, so there is no sensible tolerant default. The
     *   throw is the documented exception to the tolerant-setter contract.
     *
     * @throws {Error} When the value is missing, not an object, or not a GeoJSON
     *   FeatureCollection with a features array.
     */
    set geojson(value) {
        if (value === null || typeof value !== "object") {
            throw new Error(`${this.constructor.name}: options.geojson is required`);
        }
        const collection = /** @type {{type?: unknown, features?: unknown}} */ (value);
        if (collection.type !== "FeatureCollection" || !Array.isArray(collection.features)) {
            throw new Error(
                `${this.constructor.name}: options.geojson must be a GeoJSON FeatureCollection`,
            );
        }
        this._geojson = {
            ...value,
            features: collection.features.filter(
                (feature) => feature !== null && typeof feature === "object",
            ),
        };
    }

    /**
     * The d3-geo projection used to lay the features out, or `undefined` to use
     * the default equirectangular projection resolved at draw time.
     *
     * @returns {({fitSize: ((size: [number, number], object: object) => import("d3-geo").GeoProjection)})|undefined}
     */
    get projection() {
        return this._projection;
    }

    /**
     * @param {({fitSize: ((size: [number, number], object: object) => import("d3-geo").GeoProjection)})|undefined} value A d3-geo-style projection.
     *   A missing value clears the override so draw falls back to the default
     *   equirectangular projection. When present it MUST implement `fitSize` —
     *   the setter THROWS otherwise (a projection that cannot fit the geometry
     *   to the SVG extent cannot render the map).
     *
     * @throws {Error} When a non-undefined value does not implement `fitSize`.
     */
    set projection(value) {
        if (value !== undefined && typeof value?.fitSize !== "function") {
            throw new Error(`${this.constructor.name}: options.projection must implement fitSize`);
        }
        this._projection = value;
    }

    /**
     * @param {Array<{code: string, label?: string, count: number, tooltip?: string}>|null|undefined} data
     *   One row per country. `tooltip` replaces the formatted count in the tooltip
     *   and in the accessible name, for example to add a share.
     * @returns {SVGSVGElement|HTMLElement}
     */
    draw(data) {
        this._clearRoot(":is(svg.msc-world-map, div.msc-world-map-frame)");

        // Unlike the other widgets, the map's geometry IS the
        // primary signal — readers expect to see the world even
        // when no records landed on it. Skip the empty-state
        // placeholder and render the map with every country area on
        // `emptyFill` instead; that still distinguishes "no data
        // recorded" without hiding the chart.
        const rows = sanitizeRows(data);
        const byIso = new Map(rows.map((row) => [row.code, row]));

        const width = this._resolveWidth(DEFAULT_OPTIONS.width);
        const height = this._resolveHeight(DEFAULT_OPTIONS.height);

        // `accent` overrides the default blues palette with a host-supplied colour,
        // so the map stays in sync with the other parts of its view. The lowest step
        // is a tint of it that still stands out from a country without data, and
        // the highest step is the accent itself.
        //
        // `var(--token)` strings are resolved against the chart host's computed
        // style first, because d3-interpolate can't follow CSS custom properties.
        const accentRaw = this._accent ?? null;
        const accent = accentRaw === null ? null : resolveCssColor(this.target, accentRaw);
        const palette =
            accent === null
                ? (/** @type {number} */ fraction) => interpolateBlues(0.2 + 0.7 * fraction)
                : interpolateRgb(interpolateRgb("#ffffff", accent)(0.4), accent);
        const colors = STEPS.map((_, index) => palette(index / (STEPS.length - 1)));
        // Countries without any data stay on the neutral
        // `--chart-empty-fill` so the map still reads as "no record"
        // for those territories — the accent scale is reserved for
        // countries that contributed a count.
        const emptyFill = "var(--chart-empty-fill, #eee)";
        const features = /** @type {{features: any[]}} */ (this._geojson).features.filter(
            (feature) => feature.geometry?.type !== "Point" || byIso.has(upperIso(feature)),
        );

        let root = this.target;
        let mapHeight = height;
        if (this.legendLabel !== "" && features.some((feature) => byIso.has(upperIso(feature)))) {
            root = document.createElement("div");
            root.className = "msc-world-map-frame";
            root.style.cssText = `width: 100%; min-width: 0; max-width: ${width}px; margin: 0 auto;`;
            this.target.append(root);
            // The legend goes in first: the map gets the height it leaves over.
            const legend = appendLegend(
                root,
                this.legendLabel,
                colors.slice(0, stepOf(/** @type {number} */ (max(rows, (row) => row.count))) + 1),
            );
            mapHeight = Math.max(1, height - legend.offsetHeight);
        }

        const projection = (this._projection ?? geoEquirectangular()).fitSize(
            [width, mapHeight],
            /** @type {import("d3-geo").ExtendedFeatureCollection} */ (this._geojson),
        );
        const path = geoPath(projection).pointRadius(POINT_RADIUS);

        // Without a legend the svg is appended to the host. Inside the frame it
        // goes in front of the legend and is a block, so no baseline gap opens
        // between the two.
        const framed = root !== this.target;
        const svgParent = select(root);
        const svg = (framed ? svgParent.insert("svg", ":first-child") : svgParent.append("svg"))
            .attr("class", "msc-world-map")
            .attr("width", width)
            .attr("height", mapHeight)
            .attr("viewBox", `0 0 ${width} ${mapHeight}`)
            .attr("style", `${framed ? "display: block; " : ""}max-width: 100%; height: auto;`);

        const countries = svg
            .append("g")
            .selectAll("path.msc-world-map-region")
            .data(features)
            .join("path")
            .attr("class", "msc-world-map-region")
            .attr("d", path)
            .attr("data-iso", (feature) => upperIso(feature))
            .attr("data-count", (feature) => String(byIso.get(upperIso(feature))?.count ?? 0));

        countries.each(
            /** @this {import("d3-selection").BaseType} */ function (feature) {
                const row = byIso.get(upperIso(feature));
                // Every joined node is a `<path>` (see `.join("path")` above).
                /** @type {SVGPathElement} */ (this).style.fill = row
                    ? /** @type {string} */ (colors[stepOf(row.count)])
                    : emptyFill;
            },
        );

        const tooltip = createChartTooltip();

        /**
         * Return the name of a country with data and what the tooltip says about it.
         *
         * @param {{properties?: {[key: string]: unknown} | null}} feature
         *
         * @returns {[string, string]}
         */
        const caption = (feature) => {
            const iso = upperIso(feature);
            const row = /** @type {{label?: string, count: number, tooltip?: string}} */ (
                byIso.get(iso)
            );

            return [
                String(row.label ?? feature.properties?.name ?? iso),
                row.tooltip ?? formatNumber(row.count),
            ];
        };

        // Countries without data stay quiet. A tooltip that shows "0" reads as
        // noise on a map covered in unused territories.
        countries
            .filter((feature) => byIso.has(upperIso(feature)))
            .call(bindTooltipMarks, {
                root: svg,
                tooltip,
                show: (event, feature) => {
                    const [name, count] = caption(feature);
                    tooltip.show(event, tooltipLines(tooltipHeader(name), tooltipStat(count)));
                },
                label: (feature) => caption(feature).join(": "),
            });

        return /** @type {SVGSVGElement} */ (svg.node());
    }
}

/**
 * The index of the color step that a count falls into.
 *
 * @param {number} count A count greater than zero
 *
 * @returns {number}
 */
function stepOf(count) {
    return Math.max(0, STEPS.filter((lowest) => count >= lowest).length - 1);
}

/**
 * Append the legend, one swatch with its range for each color.
 *
 * @param {HTMLElement} target
 * @param {string} label
 * @param {string[]} colors The colors of the steps, from the lowest on
 *
 * @returns {HTMLDivElement}
 */
function appendLegend(target, label, colors) {
    const legend = select(target)
        .append("div")
        .attr("class", "msc-world-map-legend")
        .style("display", "flex")
        .style("flex-wrap", "wrap")
        .style("gap", "0 1em");
    legend.append("span").text(label);

    colors.forEach((color, index) => {
        const lowest = /** @type {number} */ (STEPS[index]);
        const next = STEPS[index + 1];
        const step = legend.append("span").attr("class", "msc-world-map-legend-step");
        step.append("span")
            .attr("aria-hidden", "true")
            .style("display", "inline-block")
            .style("width", "0.75em")
            .style("height", "0.75em")
            .style("margin-inline-end", "0.35em")
            .style("background-color", color);
        step.append("span").text(
            next === undefined
                ? `≥ ${formatNumber(lowest)}`
                : `${formatNumber(lowest)}–${formatNumber(next - 1)}`,
        );
    });

    return /** @type {HTMLDivElement} */ (legend.node());
}

/**
 * @param {unknown} data
 * @returns {Array<{code: string, label?: string, count: number, tooltip?: string}>} The usable rows with a count greater than zero
 */
function sanitizeRows(data) {
    if (!Array.isArray(data)) {
        return [];
    }
    const out = [];
    for (const row of data) {
        if (row === null || typeof row !== "object") {
            continue;
        }
        if (typeof row.code !== "string") {
            continue;
        }
        const code = row.code.trim().toUpperCase();
        if (code.length === 0 || !Number.isFinite(row.count) || row.count <= 0) {
            continue;
        }
        out.push({ ...row, code });
    }
    return out;
}

/**
 * Natural Earth ships a handful of features with `ISO_A2 = "-99"` — France,
 * Norway, Kosovo, N. Cyprus, Somaliland — because their extended-hierarchy
 * entries are split across multiple territories and the public-domain dataset
 * deliberately leaves the field sentinel-valued. Fall back to the country name
 * when the ISO field is the "-99" sentinel so the choropleth still colours
 * those countries on a regular tree.
 */
/** @type {Record<string, string>} */
const NAME_TO_ISO2_FALLBACK = {
    france: "FR",
    norway: "NO",
    kosovo: "XK",
    "n. cyprus": "CY",
    "northern cyprus": "CY",
    somaliland: "SO",
};

/**
 * Resolve a CSS colour string against the host element's computed style so
 * d3-interpolate sees a concrete hex / rgb() value. Accepts either
 * `var(--token)` (extracted via getPropertyValue) or any plain CSS colour
 * (returned as-is). Falls back to the input when the lookup yields an empty
 * string (the host element isn't in the live DOM yet during unit-test
 * snapshots).
 *
 * @param {HTMLElement} host
 * @param {string} value
 * @returns {string}
 */
function resolveCssColor(host, value) {
    const trimmed = value.trim();
    const match = /^var\(\s*(--[^,\s)]+)/.exec(trimmed);
    if (match === null) {
        return trimmed;
    }
    if (typeof window === "undefined" || typeof window.getComputedStyle !== "function") {
        return trimmed;
    }
    const resolved = window
        .getComputedStyle(host)
        .getPropertyValue(/** @type {string} */ (match[1]))
        .trim();
    return resolved === "" ? trimmed : resolved;
}

/**
 * Safe ISO accessor — coerces non-string iso_a2 (numeric sentinel values like
 * -99 emitted by some Natural Earth converters, null/undefined properties, or
 * null feature itself) into an uppercase string.
 *
 * @param {unknown} feature
 * @returns {string}
 */
function upperIso(feature) {
    if (feature === null || typeof feature !== "object") {
        return "";
    }
    // Natural Earth GeoJSONs ship uppercase keys (`ISO_A2`, `ISO_A2_EH`),
    // hand-cleaned exports often switch to lowercase (`iso_a2`). Accept
    // whichever variant is present so the widget is compatible with the
    // common public GeoJSON sources without forcing the caller to
    // pre-transform their data.
    const feat = /** @type {{properties?: Record<string, unknown>}} */ (feature);
    const props = feat.properties ?? /** @type {Record<string, unknown>} */ ({});
    const iso = props.iso_a2 ?? props.ISO_A2 ?? props.ISO_A2_EH ?? null;
    if (iso !== null && iso !== undefined && iso !== "-99") {
        return String(iso).toUpperCase();
    }

    // ISO sentinel — fall back to name lookup.
    const name = props.NAME ?? props.NAME_LONG ?? props.name ?? null;
    if (typeof name === "string") {
        const fallback = NAME_TO_ISO2_FALLBACK[name.toLowerCase()];
        if (fallback !== undefined) {
            return fallback;
        }
    }

    return "";
}
