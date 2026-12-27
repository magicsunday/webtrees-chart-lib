import { afterEach, describe, expect, test } from "@jest/globals";
import { select } from "d3-selection";

import LineChart from "src/chart/widgets/line-chart.js";
import { targetMaker } from "../../support/make-target.js";
import { stubReducedMotion } from "../../support/match-media.js";
import { stubTextLength } from "../../support/text-length.js";

afterEach(() => {
    document.body.innerHTML = "";
    // Drop any reduced-motion override so it can't leak into other tests.
    window.matchMedia = undefined;
});

const SINGLE_SAMPLE = {
    categories: ["1900s", "1910s", "1920s"],
    series: [{ name: "births", values: [12, 18, 22] }],
};

const MULTI_SAMPLE = {
    categories: ["1900s", "1910s", "1920s"],
    series: [
        { name: "Male", values: [65, 68, 71] },
        { name: "Female", values: [70, 73, 75] },
    ],
};

const makeTarget = targetMaker("l");

describe("LineChart — empty states", () => {
    test("draw(null) renders empty-state", () => {
        makeTarget();
        new LineChart("#l", {}).draw(null);
        expect(document.querySelector("#l > .chart-empty-state")).not.toBeNull();
        expect(document.querySelector("#l svg.msc-line-chart")).toBeNull();
    });

    test("missing categories yields empty-state", () => {
        makeTarget();
        new LineChart("#l", {}).draw({ series: [{ name: "x", values: [1] }] });
        expect(document.querySelector("#l > .chart-empty-state")).not.toBeNull();
    });

    test("missing series yields empty-state", () => {
        makeTarget();
        new LineChart("#l", {}).draw({ categories: ["a"] });
        expect(document.querySelector("#l > .chart-empty-state")).not.toBeNull();
    });

    test("all-zero values fall through to empty-state", () => {
        makeTarget();
        new LineChart("#l", {}).draw({
            categories: ["a", "b"],
            series: [{ name: "x", values: [0, 0] }],
        });
        expect(document.querySelector("#l > .chart-empty-state")).not.toBeNull();
    });
});

describe("LineChart — a line at zero", () => {
    const draw = (values) => {
        const host = makeTarget();
        new LineChart(host, { zeroIsData: true }).draw({
            categories: ["1900s", "1910s", "1920s"],
            series: [{ name: "rate", values }],
        });

        return host;
    };

    test("zeroIsData draws values that are all zero on the baseline", () => {
        const host = draw([0, null, 0]);
        const points = [...host.querySelectorAll("circle.msc-line-chart-point")];
        const ticks = [...host.querySelectorAll(".msc-line-chart-y-axis .tick")];

        expect(host.querySelector(".chart-empty-state")).toBeNull();
        expect(points).toHaveLength(2);
        expect(ticks[0].textContent).toBe("0");
        for (const point of points) {
            expect(ticks[0].getAttribute("transform")).toBe(
                `translate(0,${Number(point.getAttribute("cy")) + 0.5})`,
            );
        }
        expect(ticks.length).toBeGreaterThan(1);
    });

    test("zeroIsData keeps the empty message for a chart of gaps", () => {
        expect(draw([null, null, null]).querySelector(".chart-empty-state")).not.toBeNull();
    });
});

describe("LineChart — thinCategoryLabels", () => {
    const categories = Array.from({ length: 12 }, (_, index) => `${index + 10}th`);
    const labels = (options, width, measure = (text) => text.length * 10) => {
        const host = makeTarget("l", { width });
        const restore = stubTextLength(measure);
        new LineChart(host, options).draw({
            categories,
            series: [{ name: "births", values: categories.map((_, index) => index + 1) }],
        });
        restore();

        return [...host.querySelectorAll(".msc-line-chart-x-axis .tick")].map(
            (tick) => tick.querySelector("text").textContent,
        );
    };

    test("a narrow chart leaves out the labels that would overlap and keeps every tick and point", () => {
        const texts = labels({ thinCategoryLabels: true, xLabelEvery: 5 }, 364);

        // 300 pixels for 12 categories give a step of 25, a label takes 40.
        expect(texts).toEqual(categories.map((text, index) => (index % 2 === 0 ? text : "")));
        expect(document.querySelectorAll("circle.msc-line-chart-point")).toHaveLength(12);
    });

    test("a wide chart keeps every label, whatever xLabelEvery says", () => {
        expect(labels({ thinCategoryLabels: true, xLabelEvery: 5 }, 1200)).toEqual(categories);
    });

    test("without the option the labels follow xLabelEvery", () => {
        expect(labels({ xLabelEvery: 5 }, 364).filter((text) => text !== "")).toEqual([
            "10th",
            "15th",
            "20th",
        ]);
    });

    test("a label of several lines that is left out has no name either", () => {
        const host = makeTarget("l", { width: 364 });
        const restore = stubTextLength((text) => text.length * 10);
        new LineChart(host, { thinCategoryLabels: true }).draw({
            categories: categories.map((text) => `${text}\ncent.`),
            series: [{ name: "births", values: categories.map(() => 1) }],
        });
        restore();
        const texts = [...host.querySelectorAll(".msc-line-chart-x-axis text")];

        // "cent." is the wider line with 50 pixels, so every third label stays.
        expect(texts.map((text) => text.getAttribute("aria-label"))).toEqual(
            categories.map((text, index) => (index % 3 === 0 ? `${text} cent.` : null)),
        );
        expect(texts[1].childElementCount).toBe(0);
    });
});

describe("LineChart — single-series rendering", () => {
    test("renders one line path + one g.msc-line-chart-series for the single series", () => {
        makeTarget();
        new LineChart("#l", {}).draw(SINGLE_SAMPLE);
        expect(document.querySelectorAll("#l svg path.msc-line-chart-line")).toHaveLength(1);
        expect(document.querySelectorAll("#l svg g.msc-line-chart-series")).toHaveLength(1);
    });

    test("renders one circle.msc-line-chart-point per category", () => {
        makeTarget();
        new LineChart("#l", {}).draw(SINGLE_SAMPLE);
        expect(document.querySelectorAll("#l svg circle.msc-line-chart-point")).toHaveLength(
            SINGLE_SAMPLE.categories.length,
        );
    });

    test("single-series gets the area fill by default", () => {
        makeTarget();
        new LineChart("#l", {}).draw(SINGLE_SAMPLE);
        expect(document.querySelector("#l svg path.msc-line-chart-area")).not.toBeNull();
    });

    test("showArea:false suppresses the area fill", () => {
        makeTarget();
        new LineChart("#l", { showArea: false }).draw(SINGLE_SAMPLE);
        expect(document.querySelector("#l svg path.msc-line-chart-area")).toBeNull();
    });

    test("single-series does NOT carry the multi-series modifier class", () => {
        makeTarget();
        new LineChart("#l", {}).draw(SINGLE_SAMPLE);
        const cls = document.querySelector("#l svg.msc-line-chart")?.getAttribute("class") ?? "";
        expect(cls).not.toContain("msc-line-chart--multi");
    });

    test("single-series does NOT render a legend strip", () => {
        makeTarget();
        new LineChart("#l", {}).draw(SINGLE_SAMPLE);
        expect(document.querySelector("#l svg .msc-line-chart-line-legend")).toBeNull();
    });
});

describe("LineChart — multi-series rendering", () => {
    test("multi-series payload renders one path.msc-line-chart-line per series", () => {
        makeTarget();
        new LineChart("#l", {}).draw(MULTI_SAMPLE);
        expect(
            document.querySelectorAll("#l svg.msc-line-chart--multi path.msc-line-chart-line"),
        ).toHaveLength(2);
    });

    test("multi-series svg carries the modifier class", () => {
        makeTarget();
        new LineChart("#l", {}).draw(MULTI_SAMPLE);
        expect(document.querySelector("#l svg.msc-line-chart--multi")).not.toBeNull();
    });

    test("multi-series suppresses the area fill", () => {
        makeTarget();
        new LineChart("#l", {}).draw(MULTI_SAMPLE);
        expect(document.querySelector("#l svg path.msc-line-chart-area")).toBeNull();
    });

    test("each series group is tagged with data-series-name", () => {
        makeTarget();
        new LineChart("#l", {}).draw(MULTI_SAMPLE);
        const names = Array.from(document.querySelectorAll("#l svg g.msc-line-chart-series")).map(
            (g) => g.getAttribute("data-series-name"),
        );
        expect(names).toEqual(["Male", "Female"]);
    });

    test("each point takes the colour of its line and its legend entry", () => {
        makeTarget();
        new LineChart("#l", {}).draw(MULTI_SAMPLE);

        const colours = [...document.querySelectorAll("#l g.msc-line-chart-series")].map(
            (group, index) => {
                const line = /** @type {SVGElement} */ (
                    group.querySelector("path.msc-line-chart-line")
                );
                const swatch = /** @type {SVGElement} */ (
                    document.querySelectorAll("#l .msc-line-chart-legend-swatch")[index]
                );
                const points = [
                    .../** @type {NodeListOf<SVGElement>} */ (
                        group.querySelectorAll("circle.msc-line-chart-point")
                    ),
                ];

                expect(points.length).toBeGreaterThan(0);
                expect(new Set(points.map((point) => point.style.fill))).toEqual(
                    new Set([line.style.stroke]),
                );
                expect(swatch.style.fill).toBe(line.style.stroke);

                return line.style.stroke;
            },
        );

        expect(colours[0]).not.toBe("");
        expect(colours[1]).not.toBe(colours[0]);
    });

    test("leaves the colour of the points to the stylesheet with one series or class tokens", () => {
        makeTarget();
        const chart = new LineChart("#l", {});

        for (const data of [
            SINGLE_SAMPLE,
            {
                categories: ["1900s"],
                series: [
                    { name: "M", class: "male", values: [1] },
                    { name: "F", class: "female", values: [2] },
                ],
            },
        ]) {
            chart.draw(data);
            const points = [
                .../** @type {NodeListOf<SVGElement>} */ (
                    document.querySelectorAll("#l circle.msc-line-chart-point")
                ),
            ];

            expect(points.length).toBeGreaterThan(0);
            expect(points.map((point) => point.style.fill).join("")).toBe("");
        }
    });

    test("per-series class lands on the g.msc-line-chart-series group", () => {
        makeTarget();
        new LineChart("#l", {}).draw({
            categories: ["1900s"],
            series: [
                { name: "M", class: "male", values: [1] },
                { name: "F", class: "female", values: [2] },
            ],
        });
        const groups = document.querySelectorAll("#l svg g.msc-line-chart-series");
        expect(groups[0].getAttribute("class")).toContain("male");
        expect(groups[1].getAttribute("class")).toContain("female");
    });

    test("aria-label per point encodes category, line and value", () => {
        makeTarget();
        new LineChart("#l", {}).draw(MULTI_SAMPLE);
        const first = document.querySelector("#l svg circle.msc-line-chart-point");
        expect(first?.getAttribute("aria-label")).toBe("1900s / Male: 65");
    });

    test("multi-series renders a legend with one swatch+label per series", () => {
        makeTarget();
        new LineChart("#l", {}).draw(MULTI_SAMPLE);
        expect(
            document.querySelectorAll(
                "#l svg .msc-line-chart-line-legend rect.msc-line-chart-legend-swatch",
            ),
        ).toHaveLength(2);
        const labels = Array.from(
            document.querySelectorAll(
                "#l svg .msc-line-chart-line-legend text.msc-line-chart-legend-label",
            ),
        ).map((t) => t.textContent);
        expect(labels).toEqual(["Male", "Female"]);
    });
});

describe("LineChart — redraw + edge cases", () => {
    test("redraw between single + multi modes replaces the prior svg", () => {
        makeTarget();
        const chart = new LineChart("#l", {});
        chart.draw(MULTI_SAMPLE);
        chart.draw(SINGLE_SAMPLE);
        expect(document.querySelectorAll("#l svg.msc-line-chart")).toHaveLength(1);
        expect(document.querySelector("#l svg.msc-line-chart--multi")).toBeNull();
    });

    test("empty-name series are filtered out before render", () => {
        makeTarget();
        new LineChart("#l", {}).draw({
            categories: ["a", "b"],
            series: [
                { name: "", values: [1, 2] },
                { name: "valid", values: [3, 4] },
            ],
        });
        expect(document.querySelectorAll("#l svg g.msc-line-chart-series")).toHaveLength(1);
        expect(
            document
                .querySelector("#l svg g.msc-line-chart-series")
                ?.getAttribute("data-series-name"),
        ).toBe("valid");
    });

    test("missing trailing values default to zero", () => {
        makeTarget();
        new LineChart("#l", {}).draw({
            categories: ["a", "b", "c", "d"],
            series: [{ name: "short", values: [1, 2] }],
        });
        const points = Array.from(
            document.querySelectorAll("#l svg circle.msc-line-chart-point"),
        ).map((c) => c.getAttribute("aria-label"));
        expect(points).toEqual(["a: 1", "b: 2", "c: 0", "d: 0"]);
    });

    test("invalid values render at zero without turning a null gap into a point", () => {
        stubReducedMotion();
        makeTarget();
        new LineChart("#l", {}).draw({
            categories: ["valid", "negative", "infinite", "not a number", "suppressed"],
            series: [{ name: "Synthetic rate", values: [10, -2, Infinity, NaN, null] }],
        });

        const points = [...document.querySelectorAll("#l .msc-line-chart-point")];
        expect(points.map((point) => point.getAttribute("aria-label"))).toEqual([
            "valid: 10",
            "negative: 0",
            "infinite: 0",
            "not a number: 0",
        ]);

        const y = points.map((point) => Number(point.getAttribute("cy")));
        expect(y.every(Number.isFinite)).toBe(true);
        expect(y[0]).toBeLessThan(y[1]);
        expect(y.slice(2)).toEqual([y[1], y[1]]);
    });
});

describe("LineChart — multiSeriesArea opt-in", () => {
    test("multiSeriesArea:true renders one path.msc-line-chart-area per series in multi-series mode", () => {
        // Opt-in adds a layered area fill underneath each line; without
        // the flag the multi-series branch suppresses areas so adjacent
        // lines stay readable.
        makeTarget();
        new LineChart("#l", { multiSeriesArea: true }).draw(MULTI_SAMPLE);
        expect(document.querySelectorAll("#l svg path.msc-line-chart-area")).toHaveLength(2);
    });

    test("single-series area-fill leaves style.fill empty so CSS owns the colour", () => {
        // resolveSeriesColour branch 1: !isMultiSeries → null. The
        // refactor routes single-series area-fill through the same
        // helper now, so the inline-style contract must stay
        // unchanged for the default single-series path.
        makeTarget();
        new LineChart("#l", {}).draw(SINGLE_SAMPLE);
        const area = document.querySelector(
            "#l svg g.msc-line-chart-series path.msc-line-chart-area",
        );
        expect(area).not.toBeNull();
        expect(area?.style.fill).toBe("");
    });

    test("showArea:false overrides multiSeriesArea:true", () => {
        // The global kill-switch wins — a consumer that wants a
        // line-only multi-series chart can pass showArea:false
        // even after enabling multiSeriesArea, and no area paths
        // render.
        makeTarget();
        new LineChart("#l", { showArea: false, multiSeriesArea: true }).draw(MULTI_SAMPLE);
        expect(document.querySelector("#l svg path.msc-line-chart-area")).toBeNull();
    });

    test("multi-series area-fill colour pins inline for unclassed series so it matches the line", () => {
        // Unclassed multi-series payload — area + line should
        // share the d3 ordinal scale colour so the fill matches
        // its line instead of falling through to the global
        // `.area` CSS rule.
        makeTarget();
        new LineChart("#l", { multiSeriesArea: true }).draw(MULTI_SAMPLE);
        const areas = document.querySelectorAll(
            "#l svg g.msc-line-chart-series path.msc-line-chart-area",
        );
        const lines = document.querySelectorAll(
            "#l svg g.msc-line-chart-series path.msc-line-chart-line",
        );
        expect(areas).toHaveLength(2);
        expect(lines).toHaveLength(2);
        // Inline style colour pinned and equal between matching series.
        expect(areas[0].style.fill).not.toBe("");
        expect(lines[0].style.stroke).not.toBe("");
        expect(areas[0].style.fill).toBe(lines[0].style.stroke);
    });

    test("multi-series with per-series class returns no inline fill so CSS owns the colour", () => {
        // Class-themed series let host CSS pin the colour — the
        // widget must NOT publish an inline style override that
        // would beat the stylesheet's `.series.male .area` rule.
        makeTarget();
        new LineChart("#l", { multiSeriesArea: true }).draw({
            categories: ["1900s"],
            series: [
                { name: "M", class: "male", values: [10] },
                { name: "F", class: "female", values: [20] },
            ],
        });
        const areas = document.querySelectorAll(
            "#l svg g.msc-line-chart-series path.msc-line-chart-area",
        );
        const lines = document.querySelectorAll(
            "#l svg g.msc-line-chart-series path.msc-line-chart-line",
        );
        // resolveSeriesColour returns null for both area + line on
        // class-themed series. Locking both sides keeps the shared
        // helper's contract end-to-end (area-fill AND line-stroke).
        expect(areas[0].style.fill).toBe("");
        expect(areas[1].style.fill).toBe("");
        expect(lines[0].style.stroke).toBe("");
        expect(lines[1].style.stroke).toBe("");
    });
});

describe("LineChart — yUnit tooltip suffix", () => {
    test("multi-series tooltip honours tooltips[index] override when supplied", () => {
        // Per-series tooltips[index] beats every fallback. yUnit is
        // not appended on the overridden row — the override is a
        // full-cell replacement, not a numeric value.
        makeTarget();
        new LineChart("#l", {}).draw({
            categories: ["1900s"],
            series: [
                { name: "M", values: [10], tooltips: ["custom-row-override"] },
                { name: "F", values: [20] },
            ],
        });
        const point = document.querySelector("#l svg circle.msc-line-chart-point");
        // Synthesise the mouseover so the tooltip DOM appears.
        point?.dispatchEvent(new Event("mouseover", { bubbles: true }));
        const tooltipText = document.querySelector(".msc-chart-tooltip")?.textContent ?? "";
        expect(tooltipText).toContain("M: custom-row-override");
        // Series without an override falls through to value + (default empty) yUnit.
        expect(tooltipText).toContain("F: 20");
    });

    test("multi-series tooltip appends yUnit suffix when no tooltips override is given", () => {
        // No per-series tooltips array → fallback formats each row as
        // `name: value + yUnit`. Locks the percentage/unit suffix on
        // the multi-series branch.
        makeTarget();
        new LineChart("#l", { yUnit: " %" }).draw({
            categories: ["1900s"],
            series: [
                { name: "M", values: [10] },
                { name: "F", values: [20] },
            ],
        });
        const point = document.querySelector("#l svg circle.msc-line-chart-point");
        point?.dispatchEvent(new Event("mouseover", { bubbles: true }));
        const tooltipText = document.querySelector(".msc-chart-tooltip")?.textContent ?? "";
        expect(tooltipText).toContain("M: 10 %");
        expect(tooltipText).toContain("F: 20 %");
    });

    test("empty tooltips[index] string still falls through to value + yUnit (caller-disabled cell)", () => {
        // The "" check intentionally treats empty as no-override so
        // a caller can clear a single row without dropping the
        // array.
        makeTarget();
        new LineChart("#l", { yUnit: " %" }).draw({
            categories: ["1900s"],
            series: [
                { name: "M", values: [10], tooltips: [""] },
                { name: "F", values: [20] },
            ],
        });
        const point = document.querySelector("#l svg circle.msc-line-chart-point");
        point?.dispatchEvent(new Event("mouseover", { bubbles: true }));
        const tooltipText = document.querySelector(".msc-chart-tooltip")?.textContent ?? "";
        expect(tooltipText).toContain("M: 10 %");
    });

    test("single-series tooltip also appends yUnit when no per-point override is supplied", () => {
        // Symmetric with the multi-series branch — a single
        // percentage chart that ships values without per-point
        // tooltip overrides reads as "23.5 %" not a bare number.
        makeTarget();
        new LineChart("#l", { yUnit: " %" }).draw(SINGLE_SAMPLE);
        const point = document.querySelector("#l svg circle.msc-line-chart-point");
        point?.dispatchEvent(new Event("mouseover", { bubbles: true }));
        const tooltipText = document.querySelector(".msc-chart-tooltip")?.textContent ?? "";
        // First single-series sample value is 12 — must read "12 %".
        expect(tooltipText).toContain("12 %");
    });
});

describe("LineChart — perPointTooltip opt-in", () => {
    test("perPointTooltip:true shows only the hovered series in multi-series mode", () => {
        // Cohort-style charts (e.g. survival curve) want the
        // cross-series comparison to happen visually via the line
        // shapes, not by listing every series in the tooltip.
        // Hovering one point surfaces only that point's series.
        makeTarget();
        new LineChart("#l", { perPointTooltip: true }).draw({
            categories: ["1900s"],
            series: [
                { name: "M", values: [10] },
                { name: "F", values: [20] },
            ],
        });
        const point = document.querySelector("#l svg circle.msc-line-chart-point");
        point?.dispatchEvent(new Event("mouseover", { bubbles: true }));
        const tooltipText = document.querySelector(".msc-chart-tooltip")?.textContent ?? "";
        // First series M is rendered first → its point is the one we hover.
        expect(tooltipText).toContain("M");
        expect(tooltipText).toContain("10");
        // The F series must NOT appear in the per-point tooltip.
        expect(tooltipText).not.toContain("F: 20");
    });

    test("perPointTooltip:false preserves the aggregated multi-row tooltip", () => {
        // Default behaviour: hovering any point still lists every
        // series at that x-category. Locks the default against an
        // accidental flip of the opt-in flag.
        makeTarget();
        new LineChart("#l", {}).draw({
            categories: ["1900s"],
            series: [
                { name: "M", values: [10] },
                { name: "F", values: [20] },
            ],
        });
        const point = document.querySelector("#l svg circle.msc-line-chart-point");
        point?.dispatchEvent(new Event("mouseover", { bubbles: true }));
        const tooltipText = document.querySelector(".msc-chart-tooltip")?.textContent ?? "";
        expect(tooltipText).toContain("M: 10");
        expect(tooltipText).toContain("F: 20");
    });
});

describe("LineChart — explicit multiline category labels", () => {
    test("collapses blanks around line breaks in a point label", () => {
        makeTarget();
        new LineChart("#l").draw({
            categories: ["a \t\r\n\n b", "plain  spaced"],
            series: [{ name: "Births", values: [1, 2] }],
        });

        const points = document.querySelectorAll("#l .msc-line-chart-point");
        expect(points[0]?.getAttribute("aria-label")).toBe("a b: 1");
        expect(points[1]?.getAttribute("aria-label")).toBe("plain  spaced: 2");
    });

    test("draws a label of a very long blank run without stalling", () => {
        makeTarget();
        const blanks = " ".repeat(200000);
        const started = performance.now();
        new LineChart("#l").draw({
            categories: [`${blanks}\nx`, `${blanks}\ny`],
            series: [{ name: "Births", values: [1, 2] }],
        });

        expect(document.querySelectorAll("#l .msc-line-chart-point")).toHaveLength(2);
        // Quadratic matching takes far longer than this budget, a linear pass stays well inside it.
        expect(performance.now() - started).toBeLessThan(2000);
    });

    test("reads a tick and its point alike when a label has blank or trailing lines", () => {
        makeTarget();
        new LineChart("#l", { xLabel: "Year" }).draw({
            categories: ["a \n\n b", "c\n", "d"],
            series: [{ name: "Births", values: [1, 2, 3] }],
        });

        const ticks = [...document.querySelectorAll("#l .msc-line-chart-x-axis .tick text")];
        expect(
            [...(ticks[0]?.querySelectorAll("tspan") ?? [])].map((line) => line.textContent),
        ).toEqual(["a", "b"]);
        expect(ticks[0]?.getAttribute("aria-label")).toBe("a b");
        // A trailing break leaves a single line, so it stacks nothing and reserves nothing.
        expect(ticks[1]?.querySelectorAll("tspan")).toHaveLength(0);
        const points = document.querySelectorAll("#l .msc-line-chart-point");
        expect(points[0]?.getAttribute("aria-label")).toBe("a b: 1");
        expect(points[1]?.getAttribute("aria-label")).toBe("c: 2");
    });

    test("wraps a visible tick while keeping its point title and tooltip on one line", () => {
        makeTarget();
        const chart = new LineChart("#l", { xLabel: "Year" });
        chart.draw(SINGLE_SAMPLE);
        const selector = "#l .msc-line-chart-x-axis";
        const oldAxisPosition = document.querySelector(selector)?.getAttribute("transform");

        chart.draw({
            categories: ["21st century\r\nBCE", "20th century"],
            series: [{ name: "Births", values: [12, 18] }],
        });

        const ticks = document.querySelectorAll(`${selector} .tick text`);
        expect(
            Array.from(ticks[0]?.querySelectorAll("tspan") ?? [], (part) => part.textContent),
        ).toEqual(["21st century", "BCE"]);
        expect(ticks[1]?.querySelector("tspan")).toBeNull();
        expect(ticks[1]?.textContent).toBe("20th century");
        expect(document.querySelector(selector)?.getAttribute("transform")).not.toBe(
            oldAxisPosition,
        );

        const point = document.querySelector("#l .msc-line-chart-point");
        expect(point?.getAttribute("aria-label")).toBe("21st century BCE: 12");
        point?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
        expect(document.querySelector(".msc-chart-tooltip")?.textContent).toContain(
            "21st century BCE",
        );
    });

    test("a hidden tick does not reserve a second line or replace a custom tooltip label", () => {
        makeTarget();
        const chart = new LineChart("#l", { xLabelEvery: 2 });
        chart.draw(SINGLE_SAMPLE);
        const selector = "#l .msc-line-chart-x-axis";
        const oldAxisPosition = document.querySelector(selector)?.getAttribute("transform");

        chart.draw({
            categories: ["19th century", "20th century\nBCE", "21st century"],
            series: [
                { name: "Births", values: [12, 18, 22], tooltipLabels: ["", "Custom header", ""] },
            ],
        });

        expect(document.querySelector(`${selector} .tick tspan`)).toBeNull();
        expect(document.querySelector(selector)?.getAttribute("transform")).toBe(oldAxisPosition);
        const point = document.querySelectorAll("#l .msc-line-chart-point")[1];
        point?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
        expect(document.querySelector(".msc-chart-tooltip")?.textContent).toContain(
            "Custom header",
        );
    });
});

describe("LineChart — display-only axis labels", () => {
    test("wraps a translated tick without changing its category identity or tooltip", () => {
        makeTarget();
        const chart = new LineChart("#l", { xLabel: "Year" });
        const categories = ["2. Jahrhundert v. u. Z.", "第二世纪", "1. Jahrhundert"];
        const series = [
            { name: "Births", values: [12, 18, 22], tooltipLabels: ["", "Custom header", ""] },
        ];
        chart.draw({ categories, series });
        const axis = "#l .msc-line-chart-x-axis";
        const originalPosition = document.querySelector(axis)?.getAttribute("transform");

        chart.draw({
            categories,
            axisLabels: {
                "2. Jahrhundert v. u. Z.": "2. Jh.\nv. u. Z.",
                第二世纪: "公元前\n第二世纪",
                "1. Jahrhundert": "1. Jh.",
            },
            series,
        });

        const ticks = [...document.querySelectorAll(`${axis} .tick text`)];
        expect(
            ticks
                .slice(0, 2)
                .map((tick) => [...tick.querySelectorAll("tspan")].map((line) => line.textContent)),
        ).toEqual([
            ["2. Jh.", "v. u. Z."],
            ["公元前", "第二世纪"],
        ]);
        expect(ticks[2]?.textContent).toBe("1. Jh.");
        expect(document.querySelector(axis)?.getAttribute("transform")).not.toBe(originalPosition);

        const points = document.querySelectorAll("#l .msc-line-chart-point");
        expect(points[0]?.getAttribute("aria-label")).toBe("2. Jahrhundert v. u. Z.: 12");
        points[0]?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
        expect(document.querySelector(".msc-chart-tooltip")?.textContent).toContain(
            "2. Jahrhundert v. u. Z.",
        );
        points[1]?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
        expect(document.querySelector(".msc-chart-tooltip")?.textContent).toContain(
            "Custom header",
        );
    });

    test("ignores missing, malformed and thinned overrides without reserving space", () => {
        makeTarget();
        const chart = new LineChart("#l", { xLabelEvery: 2 });
        const categories = ["toString", "Hidden", "Last"];
        const series = [{ name: "Births", values: [12, 18, 22] }];
        chart.draw({ categories, series });
        const axis = "#l .msc-line-chart-x-axis";
        const originalPosition = document.querySelector(axis)?.getAttribute("transform");

        chart.draw({ categories, axisLabels: { Hidden: "Hidden\nSecond line", Last: "" }, series });

        expect(
            [...document.querySelectorAll(`${axis} .tick text`)].map((tick) => tick.textContent),
        ).toEqual(["toString", "", "Last"]);
        expect(document.querySelector(axis)?.getAttribute("transform")).toBe(originalPosition);
    });

    test.each([
        ["null", null, "0"],
        ["an array", ["Overridden"], "0"],
        ["a non-string value", { Births: 7 }, "Births"],
    ])("keeps the category caption when axisLabels is %s", (_, axisLabels, category) => {
        makeTarget();

        new LineChart("#l").draw({
            categories: [category],
            axisLabels,
            series: [{ name: "Births", values: [12] }],
        });

        expect(document.querySelector("#l .msc-line-chart-x-axis .tick text")?.textContent).toBe(
            category,
        );
    });
});

describe("LineChart — multiline tick geometry", () => {
    test("keeps the first line on the single-line baseline and moves the caption down", () => {
        makeTarget();
        const chart = new LineChart("#l", { xLabel: "Year" });
        const series = [{ name: "Births", values: [12, 18] }];
        const captionOffset = () => {
            const axis = document.querySelector("#l .msc-line-chart-x-axis");
            const axisY = Number(/,\s*([\d.]+)\)/.exec(axis?.getAttribute("transform") ?? "")?.[1]);
            return (
                Number(document.querySelector("#l .msc-line-chart-x-label")?.getAttribute("y")) -
                axisY
            );
        };

        chart.draw({ categories: ["21st", "20th"], series });
        const singleLineOffset = captionOffset();

        chart.draw({ categories: ["21st century\nBCE", "20th"], series });

        const tick = document.querySelector("#l .msc-line-chart-x-axis .tick text");
        const lines = [...(tick?.querySelectorAll("tspan") ?? [])];
        expect(lines.map((line) => line.getAttribute("x"))).toEqual(["0", "0"]);
        // The first tspan replaces the text's own dy, so it has to repeat d3's offset.
        expect(lines[0]?.getAttribute("dy")).toBe(tick?.getAttribute("dy"));
        const secondLineDy = Number(lines[1]?.getAttribute("dy"));
        expect(secondLineDy).toBeGreaterThan(0);
        expect(captionOffset() - singleLineOffset).toBe(secondLineDy);
        expect(tick?.getAttribute("aria-label")).toBe("21st century BCE");
    });

    test("reserves the height of the tallest visible multiline tick", () => {
        makeTarget();
        const chart = new LineChart("#l", { xLabel: "Year" });
        const series = [{ name: "Births", values: [1, 2, 3] }];
        const axisY = () =>
            Number(
                /,\s*([\d.]+)\)/.exec(
                    document
                        .querySelector("#l .msc-line-chart-x-axis")
                        ?.getAttribute("transform") ?? "",
                )?.[1],
            );

        chart.draw({ categories: ["a", "b", "c"], series });
        const noBreak = axisY();
        chart.draw({ categories: ["a\nb", "b", "c"], series });
        const oneBreak = axisY();
        chart.draw({ categories: ["a\nb", "b\nc\nd", "c"], series });
        const twoBreaks = axisY();

        expect(noBreak - oneBreak).toBeGreaterThan(0);
        expect(noBreak - twoBreaks).toBe(2 * (noBreak - oneBreak));
    });
});

describe("LineChart — axis captions", () => {
    test("xLabel option renders a centred caption below the x-axis", () => {
        // The caption sits in its own band below the tick labels —
        // mirrors the area-density widget's convention and the
        // statistics-chart design mockup's `gs-axis-text` layout.
        makeTarget();
        new LineChart("#l", { xLabel: "Age" }).draw(SINGLE_SAMPLE);
        const label = document.querySelector(
            "#l svg .msc-line-chart-axis-label.msc-line-chart-x-label",
        );
        expect(label).not.toBeNull();
        expect(label?.textContent).toBe("Age");
        expect(label?.getAttribute("text-anchor")).toBe("middle");
    });

    test("yLabel option renders a rotated caption beside the y-axis", () => {
        makeTarget();
        new LineChart("#l", { yLabel: "Years" }).draw(SINGLE_SAMPLE);
        const label = document.querySelector(
            "#l svg .msc-line-chart-axis-label.msc-line-chart-y-label",
        );
        expect(label).not.toBeNull();
        expect(label?.textContent).toBe("Years");
        // The rotation transform anchors the caption against the y-axis edge.
        expect(label?.getAttribute("transform")).toContain("rotate(-90)");
    });

    test("empty xLabel / yLabel options leave the slots un-rendered", () => {
        // Default behaviour: no caption element appears in the DOM.
        // Locks that legacy call sites which never set the options
        // don't suddenly grow an empty <text> node.
        makeTarget();
        new LineChart("#l", {}).draw(SINGLE_SAMPLE);
        expect(document.querySelector("#l svg .msc-line-chart-axis-label")).toBeNull();
    });

    test("xLabel + multi-series legend reserve enough vertical space to avoid overlap", () => {
        // Regression-lock the band-stacking math: the legend lives
        // in the bottom of the svg and the caption sits above it.
        // If margin.bottom growth gets dropped, the two would land
        // on the same y-coordinate and read as overlapping glyphs.
        makeTarget();
        new LineChart("#l", { xLabel: "Age" }).draw({
            categories: ["1900s"],
            series: [
                { name: "M", values: [10] },
                { name: "F", values: [20] },
            ],
        });
        const label = document.querySelector(
            "#l svg .msc-line-chart-axis-label.msc-line-chart-x-label",
        );
        const legendFirstItem = document.querySelector("#l svg .msc-line-chart-line-legend > g");
        const labelY = Number(label?.getAttribute("y") ?? 0);
        const legendTransform = legendFirstItem?.getAttribute("transform") ?? "";
        const legendYMatch = legendTransform.match(/translate\([^,]+,\s*([\d.]+)\)/);
        const legendY = Number(legendYMatch?.[1] ?? 0);
        // The caption sits above the legend — pin the ordering so a
        // future swap of the two render bands fails the test.
        expect(labelY).toBeLessThan(legendY);
        // And at least one line-height (~14px) of breathing room.
        expect(legendY - labelY).toBeGreaterThanOrEqual(14);
    });
});

describe("LineChart — entry animation (rise from baseline)", () => {
    /** @returns {number[]} the `cy` of every rendered point */
    const pointCys = () =>
        [...document.querySelectorAll("#l svg circle.msc-line-chart-point")].map((c) =>
            Number(c.getAttribute("cy")),
        );

    test("a plain draw applies the baseline initial keyframe (all points share one y)", () => {
        makeTarget();
        new LineChart("#l", {}).draw(SINGLE_SAMPLE);

        // _runEntry plays inline, so the initial keyframe (every point pinned to
        // the baseline) is in place synchronously before the async rise tween.
        const cys = pointCys();
        expect(cys.length).toBe(SINGLE_SAMPLE.categories.length);
        expect(new Set(cys).size).toBe(1);

        select("#l").selectAll("*").interrupt("line-enter");
        select("#l").selectAll("*").interrupt("line-points-enter");
    });

    test("renders points at their values immediately under prefers-reduced-motion", () => {
        stubReducedMotion();
        makeTarget();
        new LineChart("#l", { animateOnReveal: true }).draw(SINGLE_SAMPLE);

        // Reduced motion jumps to the FINAL geometry, not a baseline hold:
        // rising values [12, 18, 22] map to strictly descending cy (SVG y grows
        // downward). Pins the final positions, not mere distinctness.
        const cys = pointCys();
        expect(cys.length).toBe(SINGLE_SAMPLE.series[0].values.length);
        expect(cys[0]).toBeGreaterThan(cys[1]);
        expect(cys[1]).toBeGreaterThan(cys[2]);
    });
});

describe("LineChart — native get/set accessors", () => {
    test("xLabelEvery setter floors fractions to a positive integer and rejects non-positive input", () => {
        makeTarget();
        const widget = new LineChart("#l", {});
        widget.xLabelEvery = /** @type {any} */ (2.9);
        expect(widget.xLabelEvery).toBe(2);
        widget.xLabelEvery = /** @type {any} */ (0);
        expect(widget.xLabelEvery).toBe(1);
        widget.xLabelEvery = /** @type {any} */ (-4);
        expect(widget.xLabelEvery).toBe(1);
        widget.xLabelEvery = /** @type {any} */ ("nope");
        expect(widget.xLabelEvery).toBe(1);
    });

    test("emptyMessage accessor drives the rendered placeholder after a post-construction change", () => {
        // The old _emptyMessage() method folded into the accessor; a
        // setter change must surface in the next draw's empty-state.
        makeTarget();
        const widget = new LineChart("#l", {});
        widget.emptyMessage = "still nothing";
        widget.draw(null);
        expect(document.querySelector("#l > .chart-empty-state").textContent).toBe("still nothing");
    });
});

describe("LineChart — suppressed (null) points render as gaps", () => {
    const GAPPED = {
        categories: ["1900s", "1910s", "1920s"],
        series: [{ name: "Mothers", values: [24, null, 26] }],
    };

    test("a null value gets no point marker (only the two real points)", () => {
        makeTarget();
        new LineChart("#l", {}).draw(GAPPED);
        expect(document.querySelectorAll("#l svg circle.msc-line-chart-point")).toHaveLength(2);
    });

    test("a null value breaks the line into a gap rather than dropping to zero", () => {
        makeTarget();
        new LineChart("#l", {}).draw(GAPPED);
        // A d3 line with a `.defined()` gap emits a second move ("M") command,
        // so the path is split into two subpaths instead of one continuous run
        // that would dip to a false age-0 point at the suppressed category.
        const d = document.querySelector("#l svg path.msc-line-chart-line").getAttribute("d");
        expect((d.match(/M/g) ?? []).length).toBeGreaterThanOrEqual(2);
    });

    test("no marker is labelled with the suppressed category at value zero", () => {
        makeTarget();
        new LineChart("#l", {}).draw(GAPPED);
        const labels = [...document.querySelectorAll("#l svg circle.msc-line-chart-point")].map(
            (circle) => circle.getAttribute("aria-label"),
        );
        expect(labels).not.toContain("1910s: 0");
    });

    test("a trailing explicit null is a gap, while a missing trailing value is zero", () => {
        // The two code paths diverge only at the trailing position: an explicit
        // null must stay a gap (no marker), whereas a missing entry zero-fills.
        makeTarget();
        new LineChart("#l", {}).draw({
            categories: ["1900s", "1910s", "1920s"],
            series: [{ name: "Mothers", values: [24, 26, null] }],
        });
        const labels = [...document.querySelectorAll("#l svg circle.msc-line-chart-point")].map(
            (circle) => circle.getAttribute("aria-label"),
        );
        expect(labels).toEqual(["1900s: 24", "1910s: 26"]);
        expect(labels).not.toContain("1920s: 0");
    });

    test("a series of only null values falls through to the empty state", () => {
        makeTarget();
        new LineChart("#l", {}).draw({
            categories: ["1900s", "1910s"],
            series: [{ name: "Mothers", values: [null, null] }],
        });
        expect(document.querySelector("#l > .chart-empty-state")).not.toBeNull();
        expect(document.querySelector("#l svg.msc-line-chart")).toBeNull();
    });

    test("in a multi-series payload a null suppresses only that series' marker", () => {
        makeTarget();
        new LineChart("#l", {}).draw({
            categories: ["1900s", "1910s", "1920s"],
            series: [
                { name: "Fathers", values: [28, 29, 30] },
                { name: "Mothers", values: [24, null, 26] },
            ],
        });
        // Fathers: 3 markers; Mothers: 2 (the null suppressed) → 5 total.
        expect(document.querySelectorAll("#l svg circle.msc-line-chart-point")).toHaveLength(5);
    });
});

describe("LineChart — axis chrome", () => {
    test("both axes drop the baseline and keep their tick stubs", () => {
        // The y-axis' tick lines ARE its gridlines (tickSize(-innerWidth)
        // spans the plot), so stripping them here would erase the grid.
        makeTarget();
        new LineChart("#l", {}).draw(SINGLE_SAMPLE);

        for (const cls of ["msc-line-chart-x-axis", "msc-line-chart-y-axis"]) {
            const axis = document.querySelector(`#l svg g.${cls}`);
            expect(axis.querySelector("path.domain")).toBeNull();
            expect(axis.querySelectorAll(".tick line").length).toBeGreaterThan(0);
        }
    });
});
