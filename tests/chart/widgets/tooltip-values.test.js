import { afterEach, beforeEach, expect, test } from "@jest/globals";
import AreaDensity from "src/chart/widgets/area-density.js";
import BoxPlot from "src/chart/widgets/box-plot.js";
import DivergingBarChart from "src/chart/widgets/diverging-bar-chart.js";
import LineChart from "src/chart/widgets/line-chart.js";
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
