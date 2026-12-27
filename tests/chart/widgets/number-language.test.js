import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import AreaDensity from "src/chart/widgets/area-density.js";
import BarChart from "src/chart/widgets/bar-chart.js";
import BoxPlot from "src/chart/widgets/box-plot.js";
import ChordDiagram from "src/chart/widgets/chord-diagram.js";
import DivergingBarChart from "src/chart/widgets/diverging-bar-chart.js";
import DonutChart from "src/chart/widgets/donut-chart.js";
import EventTimeline from "src/chart/widgets/event-timeline.js";
import GaugeArc from "src/chart/widgets/gauge-arc.js";
import Heatmap from "src/chart/widgets/heatmap.js";
import LineChart from "src/chart/widgets/line-chart.js";
import MirrorHistogram from "src/chart/widgets/mirror-histogram.js";
import MonthRadial from "src/chart/widgets/month-radial.js";
import NameBubbles from "src/chart/widgets/name-bubbles.js";
import NetworkGraph from "src/chart/widgets/network-graph.js";
import SankeyFlow from "src/chart/widgets/sankey-flow.js";
import ScatterPlot from "src/chart/widgets/scatter-plot.js";
import StackedBar from "src/chart/widgets/stacked-bar.js";
import StreamGraph from "src/chart/widgets/stream-graph.js";
import Treemap from "src/chart/widgets/treemap.js";
import WorldMap from "src/chart/widgets/world-map.js";
import { stubBoundingBox } from "../../support/jsdom-gaps.js";
import { targetMaker } from "../../support/make-target.js";
import { stubReducedMotion } from "../../support/match-media.js";

const GEOJSON = {
    type: "FeatureCollection",
    features: [
        {
            type: "Feature",
            properties: { iso_a2: "DE", name: "Germany" },
            geometry: {
                type: "Polygon",
                coordinates: [
                    [
                        [0, 0],
                        [1, 0],
                        [1, 1],
                        [0, 0],
                    ],
                ],
            },
        },
    ],
};

const ROWS = [
    [
        "AreaDensity",
        AreaDensity,
        [
            { x: 1526, y: 1526 },
            { x: 2526, y: 1526 },
        ],
    ],
    ["BarChart", BarChart, [{ label: "A", value: 1526 }]],
    ["BoxPlot", BoxPlot, [{ category: "A", values: [1526, 1526, 1526, 1526, 1526] }]],
    [
        "a horizontal BoxPlot",
        BoxPlot,
        [{ category: "A", values: [1526, 1526, 1526, 1526, 1526] }],
        { orientation: "horizontal" },
    ],
    [
        "ChordDiagram",
        ChordDiagram,
        {
            labels: ["A", "B"],
            matrix: [
                [0, 1526],
                [1526, 0],
            ],
        },
    ],
    [
        "DivergingBarChart",
        DivergingBarChart,
        { groups: ["A"], bands: ["B"], data: [[{ left: 1526, right: 1526 }]] },
    ],
    ["DonutChart", DonutChart, [{ label: "A", value: 1526 }]],
    ["EventTimeline", EventTimeline, [{ year: 1900, value: 1526 }]],
    ["Heatmap", Heatmap, { rows: ["A"], cols: ["B"], values: [[1526]] }],
    ["LineChart", LineChart, { categories: ["A"], series: [{ name: "S", values: [1526] }] }],
    [
        "a LineChart with two lines",
        LineChart,
        {
            categories: ["A"],
            series: [
                { name: "S", values: [1526] },
                { name: "T", values: [2526] },
            ],
        },
    ],
    [
        "a LineChart with a tooltip for each point",
        LineChart,
        {
            categories: ["A"],
            series: [
                { name: "S", values: [1526] },
                { name: "T", values: [2526] },
            ],
        },
        { perPointTooltip: true },
    ],
    [
        "MirrorHistogram",
        MirrorHistogram,
        { top: [{ label: "A", value: 1526 }], bottom: [{ label: "A", value: 1526 }] },
    ],
    ["MonthRadial", MonthRadial, [{ label: "A", value: 1526 }]],
    [
        "SankeyFlow",
        SankeyFlow,
        { nodes: [{ name: "A" }, { name: "B" }], links: [{ source: 0, target: 1, value: 1526 }] },
    ],
    ["ScatterPlot", ScatterPlot, [{ x: 1900, y: 1526 }]],
    ["StackedBar", StackedBar, { categories: ["A"], series: [{ name: "S", data: [1526] }] }],
    ["Treemap", Treemap, { items: [{ rank: 1, members: 1526, label: "A" }] }],
    [
        "WorldMap",
        WorldMap,
        [{ code: "DE", count: 1526, label: "A" }],
        { geojson: GEOJSON, legendLabel: "Records" },
    ],
];

const makeTarget = targetMaker("t", { width: 600, height: 300 });

beforeEach(() => {
    window.SVGElement.prototype.getComputedTextLength = () => 0;
    stubReducedMotion();
});

afterEach(() => {
    document.body.innerHTML = "";
    window.matchMedia = undefined;
});

describe("numbers follow the language of the page", () => {
    test.each(ROWS)("%s", (_name, Widget, payload, options = {}) => {
        document.documentElement.lang = "de";
        const el = makeTarget();
        new Widget(el, options).draw(payload);

        const tooltip = document.querySelector(".msc-chart-tooltip");

        for (const mark of el.querySelectorAll("[data-msc-mark]")) {
            mark.focus();

            for (const text of [mark.getAttribute("aria-label"), tooltip.textContent]) {
                expect(text).toMatch(/\d\.\d{3}/);
                expect(text).not.toMatch(/\d,\d{3}|1526|2526/);
            }
        }

        expect(document.activeElement.hasAttribute("data-msc-mark")).toBe(true);
        expect(el.textContent).not.toMatch(/\d,\d{3}|1526|2526/);
    });

    test.each([
        ["de", 28.44, "28,4"],
        ["en-US", 28.44, "28.4"],
        ["de", 100, "100"],
    ])("the gauge in %s shows %d as %s", (language, value, expected) => {
        document.documentElement.lang = language;
        const el = makeTarget();
        new GaugeArc(el, {}).draw(value);

        expect(el.querySelector(".msc-gauge-arc-value tspan").textContent).toBe(expected);
    });

    test.each([
        [Treemap, "de", "75,0%"],
        [Treemap, "en-US", "75.0%"],
        [DonutChart, "de", "75,0%"],
        [DonutChart, "en-US", "75.0%"],
    ])("a share always has one decimal, case %#", (Widget, language, expected) => {
        document.documentElement.lang = language;
        const el = makeTarget();
        new Widget(el, {}).draw(
            Widget === Treemap
                ? {
                      items: [
                          { rank: 1, members: 3, label: "A" },
                          { rank: 2, members: 1, label: "B" },
                      ],
                  }
                : [
                      { label: "A", value: 3 },
                      { label: "B", value: 1 },
                  ],
        );
        el.querySelector('[tabindex="0"]').focus();

        expect(document.querySelector(".msc-chart-tooltip").textContent).toContain(expected);
    });

    test("the captions of treemap tiles of every size", () => {
        document.documentElement.lang = "de";
        const el = makeTarget();
        new Treemap(el, {}).draw({
            items: [90000, 40000, 20000, 9000, 5000, 3000, 2000].map((members, rank) => ({
                rank,
                members,
                label: "A",
            })),
        });
        const captions = (size) =>
            Array.from(
                el.querySelectorAll(`.msc-treemap-value-${size}`),
                (text) => text.textContent,
            );

        expect([captions("sm"), captions("xs")]).toEqual([["5.000", "3.000"], ["2.000"]]);
        expect(el.textContent).toContain("90.000");
    });

    test("the total of a stream band", () => {
        document.documentElement.lang = "de";
        const el = makeTarget();
        new StreamGraph(el, {}).draw({
            steps: [1900, 1910],
            names: ["A"],
            series: { A: { 1900: 1000, 1910: 526 } },
        });
        const mark = el.querySelector('[tabindex="0"]');
        mark.focus();

        expect(mark.getAttribute("aria-label")).toContain("1.526");
        expect(document.querySelector(".msc-chart-tooltip").textContent).toContain("1.526");
    });

    // The axes of the years are left out, a year carries no separator.
    test.each([
        ["AreaDensity", AreaDensity, [".msc-area-density-x-axis", ".msc-area-density-y-axis"]],
        ["BoxPlot", BoxPlot, ["svg"]],
        ["LineChart", LineChart, ["svg"]],
        ["ScatterPlot", ScatterPlot, [".msc-scatter-plot-y-axis"]],
        ["StackedBar", StackedBar, [".msc-stacked-bar-y-axis"]],
    ])("the ticks of the value axes of %s", (name, Widget, axes) => {
        document.documentElement.lang = "de";
        const el = makeTarget();
        new Widget(el, {}).draw(ROWS.find(([row]) => row === name)[2]);

        for (const axis of axes) {
            const ticks = Array.from(
                el.querySelectorAll(`${axis} .tick text`),
                (tick) => tick.textContent,
            );

            expect(ticks).toContainEqual(expect.stringMatching(/^\d\.\d{3}$/));
            expect(ticks).not.toContainEqual(expect.stringMatching(/\d{4}/));
        }
    });

    test("the badge of a shortened network", () => {
        document.documentElement.lang = "de";
        const el = makeTarget();
        new NetworkGraph(el, {}).draw({
            nodes: [{ id: "a", label: "A", group: "g", href: "#/a" }],
            links: [],
            highlightPath: [],
            hubId: "a",
            shownCount: 1526,
            totalCount: 2526,
        });

        expect(el.querySelector(".msc-network-graph-badge").textContent).toBe("1.526 / 2.526");
    });

    test("the title and the caption of a name bubble", () => {
        document.documentElement.lang = "de";
        const restore = stubBoundingBox({ x: 0, y: 0, width: 0, height: 0 });
        const el = makeTarget();
        new NameBubbles(el, {}).draw([{ label: "A", value: 1526 }]);
        restore();

        expect(el.querySelector("title").textContent).toBe("A: 1.526");
        expect(el.querySelector(".msc-name-bubbles-value-text").textContent).toBe("1.526");
    });

    test("the x values of a scatter plot, a year without a separator", () => {
        document.documentElement.lang = "de";
        const el = makeTarget();
        new ScatterPlot(el, {}).draw([
            { x: 0.5, y: 1 },
            { x: 1526, y: 2 },
        ]);
        const marks = Array.from(el.querySelectorAll("[data-msc-mark]"));

        expect(marks.map((mark) => mark.getAttribute("aria-label"))).toEqual(["0,5: 1", "1526: 2"]);
        marks[0].focus();
        expect(document.querySelector(".msc-chart-tooltip").textContent).toBe("0,51");
    });

    test("the x-axis of a scatter plot with fractions", () => {
        document.documentElement.lang = "de";
        const el = makeTarget();
        new ScatterPlot(el, {}).draw([
            { x: 0.5, y: 1 },
            { x: 2.5, y: 2 },
        ]);

        expect(el.querySelector(".msc-scatter-plot-x-axis").textContent).toMatch(/\d,\d/);
        expect(el.querySelector(".msc-scatter-plot-x-axis").textContent).not.toContain(".");
    });

    test("a long count of a name bubble gets smaller by the width of its separators", () => {
        const restore = stubBoundingBox({ x: 0, y: 0, width: 0, height: 0 });
        const el = makeTarget();
        new NameBubbles(el, {}).draw([{ label: "A", value: 1526000000 }]);
        restore();
        const radius = Number(el.querySelector("circle").getAttribute("r"));
        const size = Number.parseFloat(
            el.querySelector(".msc-name-bubbles-value-text").style.fontSize,
        );

        expect(size * 0.6 * "1,526,000,000".length).toBeLessThanOrEqual(radius * 1.6 + 0.001);
    });

    test("the share in the tooltip of a stacked bar", () => {
        document.documentElement.lang = "ar-EG";
        const el = makeTarget();
        new StackedBar(el, {}).draw({
            categories: ["A"],
            series: [
                { name: "One", data: [1] },
                { name: "Two", data: [3] },
            ],
        });
        el.querySelector('[tabindex="0"]').focus();

        expect(document.querySelector(".msc-chart-tooltip__row").textContent).toMatch(/\(٢٥%\)$/);
    });

    test("the ranges in the legend of a world map", () => {
        document.documentElement.lang = "ar-EG";
        const el = makeTarget();
        new WorldMap(el, { geojson: GEOJSON, legendLabel: "Records" }).draw([
            { code: "DE", count: 1000 },
        ]);

        expect(
            Array.from(
                el.querySelectorAll(".msc-world-map-legend-step"),
                (step) => step.textContent,
            ),
        ).toEqual(["١–٩", "١٠–٩٩", "١٠٠–٩٩٩", "≥ ١٬٠٠٠"]);
    });

    test("the sample size of a box", () => {
        document.documentElement.lang = "de";
        const el = makeTarget();
        new BoxPlot(el, {}).draw([{ category: "A", values: Array(1526).fill(1) }]);

        const mark = el.querySelector('[tabindex="0"]');
        mark.focus();

        for (const text of [
            el.querySelector(".msc-box-plot-sample-size").textContent,
            mark.getAttribute("aria-label"),
            document.querySelector(".msc-chart-tooltip").textContent,
        ]) {
            expect(text).toMatch(/n=1\.526$/);
        }
    });

    test("the box plot names the median with the given word", () => {
        const el = makeTarget();
        new BoxPlot(el, { medianLabel: "Mediane" }).draw([
            { category: "A", values: [1, 2, 3, 4, 5] },
        ]);
        const mark = el.querySelector('[tabindex="0"]');
        mark.focus();

        expect(mark.getAttribute("aria-label")).toBe("A: Mediane 3, P25 2, P75 4, n=5");
        expect(document.querySelector(".msc-chart-tooltip__stat").textContent).toBe("Mediane 3");
    });
});
