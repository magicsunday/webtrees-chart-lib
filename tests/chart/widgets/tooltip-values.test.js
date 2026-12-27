import { afterEach, beforeEach, expect, test } from "@jest/globals";
import AreaDensity from "src/chart/widgets/area-density.js";
import BoxPlot from "src/chart/widgets/box-plot.js";
import ChordDiagram from "src/chart/widgets/chord-diagram.js";
import DivergingBarChart from "src/chart/widgets/diverging-bar-chart.js";
import Heatmap from "src/chart/widgets/heatmap.js";
import LineChart from "src/chart/widgets/line-chart.js";
import SankeyFlow from "src/chart/widgets/sankey-flow.js";
import StackedBar from "src/chart/widgets/stacked-bar.js";
import StreamGraph from "src/chart/widgets/stream-graph.js";
import { targetMaker } from "../../support/make-target.js";
import { stubReducedMotion } from "../../support/match-media.js";

const makeTarget = targetMaker("t", { width: 600, height: 300 });

beforeEach(() => {
    window.SVGElement.prototype.getComputedTextLength = () => 0;
    stubReducedMotion();
});

afterEach(() => {
    document.body.innerHTML = "";
    window.matchMedia = undefined;
});

/** Each row holds a value that the tooltip can mix up with a neighbour. */
test.each([
    [
        "each side of a diverging bar",
        DivergingBarChart,
        {},
        { groups: ["1900"], bands: ["80-89"], data: [[{ left: 5, right: 7 }]] },
        [
            ["80-89", "5"],
            ["80-89", "7"],
        ],
    ],
    [
        "the quartiles of a box",
        BoxPlot,
        {},
        [{ category: "1900", values: [1, 2, 3, 4, 5] }],
        [["1900", "Median 3", "P25 2 · P75 4 · n=5"]],
    ],
    [
        "the unit of a single point among several lines",
        LineChart,
        { yUnit: " %", perPointTooltip: true },
        {
            categories: ["1900"],
            series: [
                { name: "Men", values: [5] },
                { name: "Women", values: [7] },
            ],
        },
        [
            ["1900", "Men: 5 %"],
            ["1900", "Women: 7 %"],
        ],
    ],
    [
        "no value for a line with a gap",
        LineChart,
        {},
        {
            categories: ["1900"],
            series: [
                { name: "Men", values: [5] },
                { name: "Women", values: [null] },
            ],
        },
        [["1900", "Men: 5"]],
    ],
    [
        "the own texts of a density point",
        AreaDensity,
        {},
        [
            { x: 1, y: 5, tooltipLabel: "First" },
            { x: 2, y: 6, tooltip: "six" },
        ],
        [
            ["First", "5"],
            ["2", "six"],
        ],
    ],
    [
        "the value, the share and the total of each segment of a stacked bar",
        StackedBar,
        {},
        {
            categories: ["A", "B"],
            tooltipLabels: ["First", "Second"],
            series: [
                { name: "Men", data: [4, 1] },
                { name: "Women", data: [12, 4] },
            ],
        },
        [
            ["First", "Men: 4 (25%)", "16 total in this category"],
            ["Second", "Men: 1 (20%)", "5 total in this category"],
            ["First", "Women: 12 (75%)", "16 total in this category"],
            ["Second", "Women: 4 (80%)", "5 total in this category"],
        ],
    ],
    [
        "the total of each arc and the value of each ribbon",
        ChordDiagram,
        {
            i18n: {
                tooltipValueSingular: "{count} marriage",
                tooltipValuePlural: "{count} marriages",
            },
        },
        {
            labels: ["Alpha", "Beta", "Gamma"],
            matrix: [
                [0, 5, 1],
                [5, 0, 2],
                [1, 2, 0],
            ],
        },
        [
            ["Alpha", "6"],
            ["Beta", "7"],
            ["Gamma", "3"],
            ["Alpha ↔ Beta", "5 marriages"],
            ["Alpha ↔ Gamma", "1 marriage"],
            ["Beta ↔ Gamma", "2 marriages"],
        ],
    ],
    [
        "the value of each flow",
        SankeyFlow,
        { i18n: { totalSingular: "{count} person", totalPlural: "{count} people" } },
        {
            nodes: [{ name: "A" }, { name: "B" }, { name: "C" }],
            links: [
                { source: 0, target: 1, value: 1 },
                { source: 0, target: 2, value: 3 },
            ],
        },
        [
            ["A → B", "1 person"],
            ["A → C", "3 people"],
        ],
    ],
    [
        "the value of each cell of a heatmap",
        Heatmap,
        { valueLabel: "births" },
        {
            rows: ["1900", "1910"],
            cols: ["Jan", "Feb"],
            values: [
                [1, 2],
                [3, 4],
            ],
        },
        [
            ["1900 · Jan", "1 births"],
            ["1900 · Feb", "2 births"],
            ["1910 · Jan", "3 births"],
            ["1910 · Feb", "4 births"],
        ],
    ],
    [
        "the total and the peak of each band of a stream",
        StreamGraph,
        {},
        {
            steps: [1900, 1910],
            names: ["Anna", "Otto"],
            series: { Anna: { 1900: 5, 1910: 2 }, Otto: { 1900: 0, 1910: 1 } },
        },
        [
            ["Anna", "7 items", "peak at 1900s"],
            ["Otto", "1 item", "peak at 1910s"],
        ],
    ],
])("the tooltip shows %s", (_name, Widget, options, payload, expected) => {
    const el = makeTarget();
    new Widget(el, options).draw(payload);

    const shown = Array.from(el.querySelectorAll("[data-msc-mark]"), (mark) => {
        mark.focus();
        return Array.from(
            document.querySelector(".msc-chart-tooltip").querySelectorAll("*:not(br)"),
            (line) => line.textContent,
        );
    });

    expect(shown).toEqual(expected);
});
