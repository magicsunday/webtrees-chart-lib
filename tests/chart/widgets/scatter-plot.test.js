import { afterEach, describe, expect, test } from "@jest/globals";

import ScatterPlot from "src/chart/widgets/scatter-plot.js";
import { targetMaker } from "../../support/make-target.js";
import { stubMotionAllowed, stubReducedMotion } from "../../support/match-media.js";

afterEach(() => {
    document.body.innerHTML = "";
    window.matchMedia = undefined;
});

const makeTarget = targetMaker("s");

/**
 * Draws the rows and returns the circles.
 *
 * @param {Array<object>|null} rows
 * @param {object} [options]
 *
 * @returns {Element[]}
 */
function pointsOf(rows, options = {}) {
    makeTarget();
    new ScatterPlot("#s", options).draw(rows);

    return [...document.querySelectorAll("#s circle.msc-scatter-plot-point")];
}

describe("ScatterPlot", () => {
    test.each([
        ["no rows", []],
        ["no payload", null],
        ["a payload that is no list", { x: 1900, y: 5 }],
        ["a row without a value", [{ x: 1900 }]],
        ["a row whose value is null", [{ x: 1900, y: null }]],
        ["a row whose year is null", [{ x: null, y: 5 }]],
        ["a row that is null", [null]],
        ["a row that is missing", [undefined]],
        ["a value that is no number", [{ x: "abc", y: 5 }]],
        ["an infinite year", [{ x: Number.POSITIVE_INFINITY, y: 5 }]],
        ["an infinite value", [{ x: 1900, y: Number.POSITIVE_INFINITY }]],
        ["an infinite count", [{ x: 1900, y: 5, count: Number.POSITIVE_INFINITY }]],
        ["a count of zero", [{ x: 1900, y: 5, count: 0 }]],
        ["a value below zero", [{ x: 1900, y: -1 }]],
    ])("shows the empty state for %s", (_name, rows) => {
        expect(pointsOf(rows)).toHaveLength(0);
        expect(document.querySelector("#s > .chart-empty-state")).not.toBeNull();
    });

    test("places a later year further right and a higher value further up", () => {
        const [low, high] = pointsOf([
            { x: 1800, y: 20 },
            { x: 1900, y: 80 },
        ]);

        expect(Number(high.getAttribute("cx"))).toBeGreaterThan(Number(low.getAttribute("cx")));
        // A quarter of the plot height above the baseline, because the axis starts at zero.
        expect(Number(low.getAttribute("cy"))).toBe(171);
        expect(Number(high.getAttribute("cy"))).toBe(0);
    });

    test("ariaLabel option lands on the host <svg>", () => {
        pointsOf([{ x: 1900, y: 40 }], { ariaLabel: "Age at death" });

        expect(document.querySelector("#s svg").getAttribute("aria-label")).toBe("Age at death");
    });

    test("draws a value of zero on the baseline", () => {
        const [zero] = pointsOf([
            { x: 1800, y: 0 },
            { x: 1900, y: 80 },
        ]);

        // Height 280 without the margins of 12 and 40.
        expect(Number(zero.getAttribute("cy"))).toBe(228);
    });

    test("gives a pair the opacity of as many translucent circles", () => {
        const opacities = pointsOf([
            { x: 1800, y: 20 },
            { x: 1850, y: 30, count: 2 },
            { x: 1900, y: 80, count: 3 },
        ]).map((point) => point.getAttribute("fill-opacity"));

        expect(opacities).toEqual(["0.5", "0.75", "0.875"]);
    });

    test("draws a single record in the middle, above its year", () => {
        const [only] = pointsOf([{ x: 1900, y: 40 }], {
            width: 600,
            margin: { top: 0, right: 0, bottom: 0, left: 0 },
        });
        const labels = [...document.querySelectorAll("#s .msc-scatter-plot-x-axis text")];

        expect(Number(only.getAttribute("cx"))).toBe(300);
        expect(labels.map((label) => label.textContent)).toEqual(["1900"]);
    });

    test("shows the points and draws no axis lines", () => {
        stubReducedMotion();
        const [only] = pointsOf([{ x: 1900, y: 40 }]);

        expect(Number(only.getAttribute("r"))).toBeGreaterThan(0);
        expect(document.querySelector("#s .msc-scatter-plot-points").getAttribute("opacity")).toBe(
            "1",
        );
        expect(document.querySelector("#s path.domain")).toBeNull();
    });

    test("draws records that all have the value zero", () => {
        const [only] = pointsOf([{ x: 1900, y: 0 }]);

        expect(Number(only.getAttribute("cy"))).toBe(228);
    });

    test("writes years without a thousands separator", () => {
        pointsOf([
            { x: 1800, y: 20 },
            { x: 1900, y: 80 },
        ]);
        const labels = [...document.querySelectorAll("#s .msc-scatter-plot-x-axis text")].map(
            (label) => label.textContent,
        );

        expect(labels).toContain("1800");
        expect(labels).toContain("1900");
    });

    test("shows both axis labels only when they are given", () => {
        pointsOf([{ x: 1900, y: 40 }], { xLabel: "Year of birth", yLabel: "Age" });
        expect(document.querySelector("#s .msc-scatter-plot-x-label")?.textContent).toBe(
            "Year of birth",
        );
        expect(document.querySelector("#s .msc-scatter-plot-y-label")?.textContent).toBe("Age");

        document.body.innerHTML = "";
        pointsOf([{ x: 1900, y: 40 }]);
        expect(document.querySelector("#s .msc-scatter-plot-x-label")).toBeNull();
        expect(document.querySelector("#s .msc-scatter-plot-y-label")).toBeNull();
    });

    test("replaces the drawing of an earlier call", () => {
        makeTarget();
        const widget = new ScatterPlot("#s", {});
        widget.draw([{ x: 1900, y: 40 }]);
        widget.draw([{ x: 1910, y: 50 }]);

        expect(document.querySelectorAll("#s svg.msc-scatter-plot")).toHaveLength(1);
    });

    test("shows the given texts in the tooltip as text and names the point with them", () => {
        const [point] = pointsOf([
            { x: 1900, y: 40, tooltipLabel: "Born <b>1900</b>", tooltip: "40 years" },
        ]);
        point.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));

        expect(document.body.textContent).toContain("Born <b>1900</b>");
        expect(document.body.textContent).toContain("40 years");
        expect(point.getAttribute("aria-label")).toBe("Born <b>1900</b>: 40 years");
    });

    test("shows the plain values in the tooltip of a row without texts", () => {
        const [point] = pointsOf([{ x: 1900, y: 40 }]);
        point.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));

        expect(document.querySelector(".msc-chart-tooltip strong").textContent).toBe("1900");
        expect(document.querySelector(".msc-chart-tooltip__stat").textContent).toBe("40");
        expect(point.getAttribute("aria-label")).toBe("1900: 40");
    });

    test("hides the points until the held entrance plays", () => {
        stubMotionAllowed();
        pointsOf([{ x: 1900, y: 5 }], { animateOnReveal: true });

        expect(document.querySelector(".msc-scatter-plot-points").getAttribute("opacity")).toBe(
            "0",
        );
    });
});
