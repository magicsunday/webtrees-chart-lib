/**
 * This file is part of the package magicsunday/webtrees-chart-lib.
 *
 * For the full copyright and license information, please read the
 * LICENSE file distributed with this source code.
 */

import { sankey, sankeyJustify, sankeyLinkHorizontal } from "d3-sankey";
import { scaleOrdinal } from "d3-scale";
import { schemeTableau10 } from "d3-scale-chromatic";
import { select } from "d3-selection";
import "d3-transition";

import { formatNumber } from "../../text/format-number.js";
import {
    createChartTooltip,
    escapeHtml,
    tooltipHeader,
    tooltipLines,
    tooltipStat,
} from "../tooltip.js";
import { bindTooltipMarks } from "../tooltip-marks.js";
import BaseWidget from "./base-widget.js";

const DEFAULT_OPTIONS = {
    height: 320,
    margin: { top: 8, right: 130, bottom: 8, left: 130 },
};

/**
 * The node rectangle width in pixels.
 */
const NODE_WIDTH = 14;

/**
 * The vertical padding between nodes in a column, in pixels.
 */
const NODE_PAD = 10;

/**
 * Sankey diagram for directed weighted flows between two columns of nodes (e.g.
 * source category → target category). The caller is responsible for delivering
 * a DAG payload — d3-sankey throws "circular link" otherwise. For bipartite
 * use-cases where a node could appear on both ends, the caller splits the node
 * set so source-side and target-side nodes occupy disjoint index ranges; this
 * widget caches the cycle-failure case and renders the empty state rather than
 * letting the throw take down the consumer.
 *
 * Styling hooks (the consumer's stylesheet owns colour — the widget ships no
 * opinionated palette): `.msc-sankey-flow` (root svg) wraps a
 * `<g class="msc-sankey-flow-links">` group of `path.msc-sankey-flow-link` edges
 * and a `<g class="msc-sankey-flow-nodes">` group whose `g.msc-sankey-flow-node`
 * entries each hold a `rect` and a `text.msc-sankey-flow-node-label`. The edge
 * `stroke` and the node `fill` are set as presentation attributes from an
 * ordinal scale, so a host stylesheet rule overrides them without `!important`.
 *
 * @author  Rico Sonntag <mail@ricosonntag.de>
 * @license https://opensource.org/licenses/GPL-3.0 GNU General Public License v3.0
 * @link    https://github.com/magicsunday/webtrees-chart-lib/
 */
export default class SankeyFlow extends BaseWidget {
    /** @type {(() => boolean)|null} */
    #relayoutWidth = null;

    /**
     * @param {string|HTMLElement} target
     * @param {{
     *     height?: number,
     *     width?: number,
     *     margin?: {top: number, right: number, bottom: number, left: number},
     *     emptyMessage?: string,
     *     ariaLabel?: string,
     *     i18n?: {
     *         totalSingular?: string,
     *         totalPlural?: string
     *     }
     * }} [options]
     */
    constructor(target, options) {
        super(target, options, {
            margin: DEFAULT_OPTIONS.margin,
            ariaLabel: "Sankey flow",
        });
        // Each config field is applied through its native setter so the
        // validation/normalisation lives in one place; the options object stays
        // the convenient bulk-init path and `widget.field = …` works afterwards.
        this.i18n = this.options.i18n;
    }

    /**
     * Recompute width-dependent geometry of the current SVG without starting
     * an entrance or replacing elements. The consumer calls this after a
     * meaningful width change and owns any observer or debounce. An explicit
     * widget width still wins over the measured host width.
     *
     * @returns {boolean} Whether a mounted, visible diagram changed width.
     */
    relayout() {
        return this.#relayoutWidth?.() ?? false;
    }

    /**
     * @param {{
     *     nodes: Array<{name: string}>,
     *     links: Array<{
     *         source: number,
     *         target: number,
     *         value: number,
     *         samples?: Array<{name: string, xref?: string}>
     *     }>
     * }|null|undefined} data
     *
     * @returns {SVGSVGElement|HTMLElement}
     */
    draw(data) {
        this.#relayoutWidth = null;
        this._clearRoot("svg.msc-sankey-flow");

        if (
            !data ||
            !Array.isArray(data.nodes) ||
            data.nodes.length === 0 ||
            !Array.isArray(data.links) ||
            data.links.length === 0
        ) {
            return this.renderEmptyState(this.emptyMessage);
        }

        const height = this._resolveHeight(DEFAULT_OPTIONS.height);
        const margin = this.margin;
        let width = this._resolveWidth(900, 360);

        const tooltip = createChartTooltip();

        const colour = scaleOrdinal()
            .domain(data.nodes.map((entry) => entry.name))
            .range(schemeTableau10);

        const sankeyLayout = sankey()
            .nodeWidth(NODE_WIDTH)
            .nodePadding(NODE_PAD)
            .nodeAlign(sankeyJustify);
        /** @param {number} layoutWidth */
        const setExtent = (layoutWidth) =>
            sankeyLayout.extent([
                [margin.left, margin.top],
                [layoutWidth - margin.right, height - margin.bottom],
            ]);
        setExtent(width);

        // d3-sankey throws "circular link" the moment its input
        // resolves to a directed cycle. Treat that as "no usable
        // data" rather than letting the whole consumer break.
        let graph;
        try {
            graph = sankeyLayout({
                nodes: data.nodes.map((entry) => ({ ...entry })),
                links: data.links.map((link) => ({ ...link })),
            });
        } catch (_error) {
            return this.renderEmptyState(this.emptyMessage);
        }

        const svg = select(this.target)
            .append("svg")
            .attr("class", "msc-sankey-flow")
            .attr("role", "img")
            .attr("aria-label", this.ariaLabel);

        const linkPath = sankeyLinkHorizontal();

        const links = svg
            .append("g")
            .attr("class", "msc-sankey-flow-links")
            .selectAll("path.msc-sankey-flow-link")
            .data(graph.links)
            .enter()
            .append("path")
            .attr("class", "msc-sankey-flow-link")
            .attr("fill", "none")
            .attr("stroke", (link) => colour(link.source.name))
            .attr("stroke-opacity", 0)
            .attr("stroke-width", 0)
            .attr("role", "img")
            .attr(
                "aria-label",
                (link) => `${link.source.name} → ${link.target.name}: ${formatNumber(link.value)}`,
            );

        const i18n = this.i18n;
        /** @param {number} count */
        const linkValueLabel = (count) => {
            const template =
                count === 1
                    ? (i18n.totalSingular ?? "{count} item")
                    : (i18n.totalPlural ?? "{count} items");
            return template.replace("{count}", formatNumber(count));
        };

        links.call(bindTooltipMarks, {
            root: svg,
            tooltip,
            show: (event, link) => {
                const head = tooltipLines(
                    tooltipHeader(`${link.source.name} → ${link.target.name}`),
                    tooltipStat(linkValueLabel(link.value)),
                );
                const samples = Array.isArray(link.samples) ? link.samples : [];
                const sampleList = samples
                    .filter((sample) => sample !== null && typeof sample === "object")
                    .map((sample) => escapeHtml(String(sample.name ?? "")))
                    .filter((name) => name !== "")
                    .join("<br>");
                const body = sampleList
                    ? `${head}<div class="msc-chart-tooltip__meta">${sampleList}</div>`
                    : head;
                tooltip.show(event, body);
            },
        });

        const nodes = svg
            .append("g")
            .attr("class", "msc-sankey-flow-nodes")
            .selectAll("g.msc-sankey-flow-node")
            .data(graph.nodes)
            .enter()
            .append("g")
            .attr("class", "msc-sankey-flow-node");

        const nodeRects = nodes
            .append("rect")
            .attr("fill", (entry) => colour(entry.name))
            .attr("opacity", 0);

        const nodeLabels = nodes
            .append("text")
            .attr("class", "msc-sankey-flow-node-label")
            .attr("dominant-baseline", "middle")
            .attr("opacity", 0)
            .text((entry) => entry.name);

        const paintGeometry = () => {
            svg.attr("viewBox", `0 0 ${width} ${height}`);
            links.attr("d", linkPath);
            nodeRects
                .attr("x", (entry) => entry.x0)
                .attr("y", (entry) => entry.y0)
                .attr("width", (entry) => Math.max(0, entry.x1 - entry.x0))
                .attr("height", (entry) => Math.max(0, entry.y1 - entry.y0));
            nodeLabels
                .attr("x", (entry) => (entry.x0 < width / 2 ? entry.x1 + 6 : entry.x0 - 6))
                .attr("y", (entry) => (entry.y0 + entry.y1) / 2)
                .attr("text-anchor", (entry) => (entry.x0 < width / 2 ? "start" : "end"));
        };
        paintGeometry();

        this.#relayoutWidth = () => {
            if (!svg.node()?.isConnected || this.target.clientWidth === 0) {
                return false;
            }

            const nextWidth = this._resolveWidth(900, 360);
            if (nextWidth === width) {
                return false;
            }

            // The layout keeps the graph's node and link objects, so the
            // event handlers and a held or running entrance stay valid. The
            // vertical positions are cleared first because d3-sankey reads
            // them while relaxing the columns, and a stale value would make
            // the result differ from a fresh layout.
            for (const node of graph.nodes) {
                const position = /** @type {{y0?: number|undefined, y1?: number|undefined}} */ (
                    /** @type {unknown} */ (node)
                );
                position.y0 = undefined;
                position.y1 = undefined;
            }
            setExtent(nextWidth)(graph);
            width = nextWidth;
            paintGeometry();

            return true;
        };

        // Entry cascade: links fade + thicken (staggered by index), then node
        // rects fade in, then labels — a left-to-right reveal. Initial keyframes
        // (opacity / stroke 0) are set above; _runEntry animates inline, holds
        // for reveal-on-scroll, or jumps to the final state under reduced
        // motion. All three steps run in one closure so the cascade is preserved
        // whenever it plays.
        this._runEntry((animate) => {
            this._enter(links, animate, "sankey-enter", 900, (_, index) => index * 40)
                .attr("stroke-opacity", 0.45)
                .attr("stroke-width", (link) => Math.max(1, link.width));

            this._enter(nodeRects, animate, "sankey-nodes", 600, 450).attr("opacity", 0.9);

            this._enter(nodeLabels, animate, "sankey-labels", 600, 600).attr("opacity", 1);
        });

        return /** @type {SVGSVGElement} */ (svg.node());
    }
}
