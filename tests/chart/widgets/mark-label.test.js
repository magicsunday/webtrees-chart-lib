import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import DivergingBarChart from "src/chart/widgets/diverging-bar-chart.js";
import DonutChart from "src/chart/widgets/donut-chart.js";
import EventTimeline from "src/chart/widgets/event-timeline.js";
import Heatmap from "src/chart/widgets/heatmap.js";
import LineChart from "src/chart/widgets/line-chart.js";
import MirrorHistogram from "src/chart/widgets/mirror-histogram.js";
import MonthRadial from "src/chart/widgets/month-radial.js";
import Treemap from "src/chart/widgets/treemap.js";
import { targetMaker } from "../../support/make-target.js";
import { stubReducedMotion } from "../../support/match-media.js";

const makeTarget = targetMaker("t", { width: 600, height: 300 });

const MIRROR = { top: [{ label: "20", value: 5 }], bottom: [{ label: "20", value: 5 }] };
const DIVERGING = { groups: ["1900"], bands: ["80-89"], data: [[{ left: 5, right: 5 }]] };

const labelsOf = (Widget, options, payload) => {
    const el = makeTarget();
    new Widget(el, options).draw(payload);

    return Array.from(el.querySelectorAll("[data-msc-mark]"), (mark) =>
        mark.getAttribute("aria-label"),
    );
};

beforeEach(() => {
    window.SVGElement.prototype.getComputedTextLength = () => 0;
    stubReducedMotion();
});

afterEach(() => {
    document.body.innerHTML = "";
    window.matchMedia = undefined;
});

describe("a screen reader can tell marks with equal values apart", () => {
    test.each([
        [
            MirrorHistogram,
            { topLabel: "Men", bottomLabel: "Women" },
            MIRROR,
            ["20 / Men: 5", "20 / Women: 5"],
        ],
        [MirrorHistogram, {}, MIRROR, ["20: 5", "20: 5"]],
        [
            DivergingBarChart,
            { leftLabel: "Men", rightLabel: "Women" },
            DIVERGING,
            ["80-89 / Men: 5", "80-89 / Women: 5"],
        ],
        [
            LineChart,
            {},
            {
                categories: ["1900"],
                series: [
                    { name: "Men", values: [5] },
                    { name: "Women", values: [5] },
                ],
            },
            ["1900 / Men: 5", "1900 / Women: 5"],
        ],
        [
            LineChart,
            {},
            { categories: ["1900"], series: [{ name: "Men", values: [5] }] },
            ["1900: 5"],
        ],
    ])("case %#", (Widget, options, payload, expected) => {
        expect(labelsOf(Widget, options, payload)).toEqual(expected);
    });
});

describe("a screen reader hears the name and the value of a mark", () => {
    test.each([
        [
            DonutChart,
            [
                { label: "A", value: 3 },
                { label: "B", value: 1 },
            ],
            ["A: 3", "B: 1"],
        ],
        [EventTimeline, [{ year: 1900, value: 1526 }], ["1900: 1,526"]],
        [Heatmap, { rows: ["R"], cols: ["C", "D"], values: [[4, 7]] }, ["R, C: 4", "R, D: 7"]],
        [
            MirrorHistogram,
            { top: [{ label: "20", value: 5 }], bottom: [{ label: "20", value: 7 }] },
            ["20: 5", "20: 7"],
        ],
        [
            DivergingBarChart,
            { groups: ["1900"], bands: ["80-89"], data: [[{ left: 5, right: 7 }]] },
            ["80-89: 5", "80-89: 7"],
        ],
        [MonthRadial, [{ label: "January", value: 3 }], ["January: 3"]],
        [
            Treemap,
            {
                items: [
                    { rank: 1, members: 30, label: "A" },
                    { rank: 2, members: 10, label: "B" },
                ],
            },
            ["A: 30", "B: 10"],
        ],
    ])("case %#", (Widget, payload, expected) => {
        expect(labelsOf(Widget, {}, payload)).toEqual(expected);
    });
});
