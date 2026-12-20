import { afterEach, describe, expect, jest, test } from "@jest/globals";
import { select } from "d3-selection";
import { transition } from "d3-transition";

import BarChart from "src/chart/widgets/bar-chart.js";
import { targetMaker } from "../../support/make-target.js";
import { stubReducedMotion } from "../../support/match-media.js";

afterEach(() => {
    // Kill any pending entry transition so a d3 timer never outlives the test.
    const host = document.querySelector("#b");
    if (host !== null) {
        select(host)
            .selectAll("path.msc-bar-chart-bar, text.msc-bar-chart-bar-value")
            .interrupt("bar-enter")
            .interrupt("bar-value-enter");
    }
    document.body.innerHTML = "";
    // Drop any reduced-motion override so it cannot leak into other tests.
    window.matchMedia = undefined;
});

const SAMPLE = [
    { label: "0-9", value: 4 },
    { label: "10-19", value: 8 },
    { label: "20-29", value: 12 },
    { label: "30-39", value: 7 },
];

const makeTarget = targetMaker("b");

/**
 * Give jsdom a text measure derived from the measured node's text.
 *
 * @param {(text: string) => number} measure
 * @returns {() => void} Restores the previous state.
 */
function stubTextLength(measure) {
    const previous = Object.getOwnPropertyDescriptor(SVGElement.prototype, "getComputedTextLength");
    Object.defineProperty(SVGElement.prototype, "getComputedTextLength", {
        configurable: true,
        value() {
            return measure(this.textContent ?? "");
        },
    });

    return () => {
        if (previous === undefined) {
            Reflect.deleteProperty(SVGElement.prototype, "getComputedTextLength");
        } else {
            Object.defineProperty(SVGElement.prototype, "getComputedTextLength", previous);
        }
    };
}

/** @returns {SVGPathElement[]} every rendered bar <path> under #b */
const barPaths = () => [...document.querySelectorAll("#b svg path.msc-bar-chart-bar")];

/**
 * Vertical extent (max y − min y) a bar `<path>`'s `d` describes. The path is
 * read command by command, an `M` or `L` ends in its `x,y` pair and an arc `A`
 * ends in its last two numbers (after radii, rotation and the two flags). A
 * collapsed (height-0) bar spans ~1 px; a grown bar spans tens of pixels.
 *
 * @param {SVGPathElement} pathEl
 * @returns {number}
 */
const barYSpan = (pathEl) => {
    const ys = [...pathEl.getAttribute("d").matchAll(/([MLA])([^MLAZ]*)/g)].map((match) => {
        const nums = (match[2].match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
        return nums[nums.length - 1];
    });
    return Math.max(...ys) - Math.min(...ys);
};

describe("BarChart — empty states", () => {
    test("draw([]) renders empty-state", () => {
        makeTarget();
        new BarChart("#b", {}).draw([]);
        expect(document.querySelector("#b > .chart-empty-state")).not.toBeNull();
        expect(document.querySelector("#b svg.msc-bar-chart")).toBeNull();
    });

    test("all-empty-labels rows fall through to empty-state", () => {
        makeTarget();
        new BarChart("#b", {}).draw([
            { label: "", value: 5 },
            { label: "", value: 7 },
        ]);
        expect(document.querySelector("#b > .chart-empty-state")).not.toBeNull();
    });
});

describe("BarChart — corner radius", () => {
    test("a tall bar rounds its top corners with the shared radius", () => {
        // Reduced motion draws the final heights at once, an entrance would
        // start from the collapsed one-pixel stub.
        stubReducedMotion();
        makeTarget();
        new BarChart("#b", {}).draw([
            { label: "A", value: 100 },
            { label: "B", value: 10 },
        ]);
        const d = barPaths()[0].getAttribute("d");

        // Both top corners are arcs of the shared radius, the bar chart no longer
        // draws its own quadratic curve.
        expect(d.match(/A5,5,/g)).toHaveLength(2);
        expect(d).not.toContain("Q");
    });
});

describe("BarChart — bar geometry", () => {
    /**
     * Every coordinate a bar path visits, command by command (an `M` or `L`
     * ends in its `x,y` pair and an arc `A` in its last two numbers).
     *
     * @param {SVGPathElement} pathEl
     * @returns {{x: number, y: number}[]}
     */
    const points = (pathEl) =>
        [...pathEl.getAttribute("d").matchAll(/([MLA])([^MLAZ]*)/g)].map((match) => {
            const nums = (match[2].match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
            return { x: nums[nums.length - 2], y: nums[nums.length - 1] };
        });

    test("a bar grows up off the axis line and is as wide as its capped band", () => {
        stubReducedMotion();
        makeTarget();
        new BarChart("#b", {}).draw([
            { label: "A", value: 100 },
            { label: "B", value: 40 },
        ]);
        const axis = document.querySelector("#b g.msc-bar-chart-x-axis").getAttribute("transform");
        const baseline = Number(axis.match(/translate\(0,\s*([\d.]+)\)/)[1]);

        for (const bar of barPaths()) {
            const visited = points(bar);
            const ys = visited.map((point) => point.y);
            const xs = visited.map((point) => point.x);

            // Flush on the axis line, nothing below it, the top above it.
            expect(Math.max(...ys)).toBe(baseline);
            expect(Math.min(...ys)).toBeLessThan(baseline);
            // Two categories on a wide card hit the 56 px cap.
            expect(Math.max(...xs) - Math.min(...xs)).toBe(56);
        }
    });
});

describe("BarChart — row sanitising", () => {
    test("rows without a usable value or with a negative value are dropped", () => {
        makeTarget();
        new BarChart("#b", {}).draw([
            { label: "ok", value: 4 },
            { label: "no value" },
            { label: "NaN", value: Number.NaN },
            { label: "negative", value: -1 },
            { label: "string", value: "7" },
        ]);
        expect(barPaths().map((path) => path.getAttribute("aria-label"))).toEqual([
            "ok: 4",
            "string: 7",
        ]);
    });

    test("a zero value keeps its row", () => {
        makeTarget();
        new BarChart("#b", {}).draw([
            { label: "zero", value: 0 },
            { label: "one", value: 1 },
        ]);
        expect(barPaths()).toHaveLength(2);
    });

    test("tooltip and tooltipLabel overrides survive the sanitising", () => {
        makeTarget();
        new BarChart("#b", {}).draw([{ label: "A", value: 3, tooltip: "T", tooltipLabel: "H" }]);
        barPaths()[0].dispatchEvent(new window.MouseEvent("mouseover", { bubbles: true }));
        const tooltip = document.querySelector(".msc-chart-tooltip");

        expect(tooltip.querySelector("strong").textContent).toBe("H");
        expect(tooltip.querySelector(".msc-chart-tooltip__stat").textContent).toBe("T");
    });

    test("a row without class, tooltip and tooltipLabel gets no class and the label and value as tooltip", () => {
        makeTarget();
        new BarChart("#b", {}).draw([{ label: "A", value: 3 }]);
        const path = barPaths()[0];
        path.dispatchEvent(new window.MouseEvent("mouseover", { bubbles: true }));
        const tooltip = document.querySelector(".msc-chart-tooltip");

        expect(path.getAttribute("class")).toBe("msc-bar-chart-bar");
        expect(tooltip.querySelector("strong").textContent).toBe("A");
        expect(tooltip.querySelector(".msc-chart-tooltip__stat").textContent).toBe("3");
    });
});

describe("BarChart — rendering", () => {
    test("renders one <path> per row", () => {
        makeTarget();
        new BarChart("#b", {}).draw(SAMPLE);
        expect(
            document.querySelectorAll("#b svg.msc-bar-chart path.msc-bar-chart-bar"),
        ).toHaveLength(SAMPLE.length);
    });

    test("per-row class lands on the <path> element so CSS can colour it", () => {
        makeTarget();
        new BarChart("#b", {}).draw([
            { label: "M", value: 4, class: "male" },
            { label: "F", value: 3, class: "female" },
        ]);
        const paths = document.querySelectorAll("#b svg path.msc-bar-chart-bar");
        expect(paths[0].getAttribute("class")).toContain("male");
        expect(paths[1].getAttribute("class")).toContain("female");
    });

    test("aria-label combines label + value per bar for screen readers", () => {
        makeTarget();
        new BarChart("#b", {}).draw(SAMPLE);
        const labels = Array.from(document.querySelectorAll("#b svg path.msc-bar-chart-bar")).map(
            (r) => r.getAttribute("aria-label"),
        );
        expect(labels[0]).toBe("0-9: 4");
        expect(labels[2]).toBe("20-29: 12");
    });

    test("ariaLabel option renders on the host <svg>", () => {
        makeTarget();
        new BarChart("#b", { ariaLabel: "Marriage duration distribution" }).draw(SAMPLE);
        expect(document.querySelector("#b svg.msc-bar-chart").getAttribute("aria-label")).toBe(
            "Marriage duration distribution",
        );
    });

    test("horizontal orientation swaps the axis layout but keeps row count", () => {
        makeTarget();
        new BarChart("#b", { orientation: "horizontal" }).draw(SAMPLE);
        expect(document.querySelectorAll("#b svg path.msc-bar-chart-bar")).toHaveLength(
            SAMPLE.length,
        );
    });

    test("redraw replaces prior bars rather than stacking", () => {
        makeTarget();
        const chart = new BarChart("#b", {});
        chart.draw(SAMPLE);
        chart.draw([{ label: "only", value: 1 }]);
        expect(document.querySelectorAll("#b svg.msc-bar-chart")).toHaveLength(1);
        expect(document.querySelectorAll("#b svg path.msc-bar-chart-bar")).toHaveLength(1);
    });

    test("redraw from empty array drops the previous bars", () => {
        makeTarget();
        const chart = new BarChart("#b", {});
        chart.draw(SAMPLE);
        chart.draw([]);
        expect(document.querySelector("#b svg.msc-bar-chart")).toBeNull();
        expect(document.querySelector("#b > .chart-empty-state")).not.toBeNull();
    });
});

describe("BarChart — band layout", () => {
    test("the bands keep the fixed padding between the bars", () => {
        makeTarget();
        new BarChart("#b", { width: 600, height: 300 }).draw([
            { label: "A", value: 3 },
            { label: "B", value: 5 },
            { label: "C", value: 4 },
        ]);

        // A band scale with equal inner and outer padding p centres its first band
        // at step * (0.5 + p / 2). Bars are capped in width, so their centres, not
        // their widths, carry the padding.
        const centres = [...document.querySelectorAll("#b path.msc-bar-chart-bar")].map((bar) => {
            const xs = [...(bar.getAttribute("d") ?? "").matchAll(/[ML](-?[\d.]+),/g)].map(
                (match) => Number(match[1]),
            );

            return (Math.min(...xs) + Math.max(...xs)) / 2;
        });
        const [first, second] = /** @type {[number, number]} */ (centres);

        expect(centres).toHaveLength(3);
        expect(first / (second - first)).toBeCloseTo(0.5 + 0.2 / 2, 3);
    });
});

describe("BarChart — entry animation", () => {
    test("holds every bar collapsed at the baseline under animateOnReveal", () => {
        makeTarget();
        new BarChart("#b", { animateOnReveal: true }).draw(SAMPLE);

        // Drawn, but held at the initial keyframe (the 2 px min-height rounded
        // bar on the baseline) until a later playEntry; nothing has grown yet.
        const spans = barPaths().map(barYSpan);
        expect(spans).toHaveLength(SAMPLE.length);
        // ≈ 1: the held bar is the rounded 1 px stub (never a flat straight-line
        // stub — that mis-composites in Firefox); far below a grown bar's px.
        expect(spans.every((span) => span >= 1 && span < 2)).toBe(true);
    });

    test("applies the collapsed initial keyframe on a plain draw (animates inline)", () => {
        makeTarget();
        new BarChart("#b", {}).draw(SAMPLE);

        // playEntry runs inline, so the initial keyframe (the 2 px min-height
        // rounded bar) is applied synchronously before the async grow tween —
        // jsdom never advances the d3 timer, so the bars stay at it.
        const spans = barPaths().map(barYSpan);
        expect(spans).toHaveLength(SAMPLE.length);
        // ≈ 1: the held bar is the rounded 1 px stub (never a flat straight-line
        // stub — that mis-composites in Firefox); far below a grown bar's px.
        expect(spans.every((span) => span >= 1 && span < 2)).toBe(true);
    });

    test("the entrance grows each bar through the same arc path and ends on the final one", () => {
        const data = [
            { label: "A", value: 100 },
            { label: "B", value: 40 },
        ];

        // The final state, drawn at once under reduced motion.
        stubReducedMotion();
        makeTarget();
        new BarChart("#b", {}).draw(data);
        const finalPaths = barPaths().map((bar) => bar.getAttribute("d"));

        // jsdom never advances the d3 timer, so the d tween is captured as it is
        // registered and evaluated by hand at chosen points of the entrance.
        window.matchMedia = undefined;
        const tweens = [];
        const original = transition.prototype.attrTween;
        const spy = jest
            .spyOn(transition.prototype, "attrTween")
            .mockImplementation(function (name, factory) {
                tweens.push({ name, factory });

                return original.call(this, name, factory);
            });

        try {
            makeTarget();
            new BarChart("#b", {}).draw(data);
        } finally {
            spy.mockRestore();
        }

        const bars = barPaths();
        const grow = tweens.find((entry) => entry.name === "d");
        expect(grow).toBeDefined();
        const at = (index, t) =>
            grow.factory.call(bars[index], select(bars[index]).datum(), index, bars)(t);

        // Collapsed at the start, the final path at the end.
        expect(barYSpan({ getAttribute: () => at(0, 0) })).toBeLessThan(2);
        expect(at(0, 1)).toBe(finalPaths[0]);
        expect(at(1, 1)).toBe(finalPaths[1]);

        // Part way up it is still the shared outline: arcs, no quadratic curve.
        const middle = at(0, 0.5);
        expect(middle).toContain("A");
        expect(middle).not.toContain("Q");
        expect(barYSpan({ getAttribute: () => middle })).toBeGreaterThan(2);
        expect(barYSpan({ getAttribute: () => middle })).toBeLessThan(
            barYSpan({ getAttribute: () => finalPaths[0] }),
        );
    });

    test("reduced motion jumps straight to the final bar heights (no held keyframe)", () => {
        stubReducedMotion();
        makeTarget();
        new BarChart("#b", {}).draw(SAMPLE);

        // No entrance to hold or animate — every bar renders at its full height
        // at once, so each spans well beyond the collapsed 1 px stub.
        const spans = barPaths().map(barYSpan);
        expect(spans).toHaveLength(SAMPLE.length);
        expect(spans.every((span) => span > 20)).toBe(true);
    });

    test("renders zero / tiny / full bars as distinct rounded heights, never a flat stub", () => {
        stubReducedMotion();
        makeTarget();
        new BarChart("#b", {}).draw([
            { label: "none", value: 0 },
            { label: "one", value: 1 },
            { label: "many", value: 1000 },
        ]);

        const paths = barPaths();
        const spans = paths.map(barYSpan);
        // Every bar, the one-pixel stub of an empty band included, goes through
        // the shared rounded outline (arcs), never a flat straight-line path.
        expect(paths.every((p) => p.getAttribute("d").includes("A"))).toBe(true);
        expect(paths.some((p) => p.getAttribute("d").includes("Q"))).toBe(false);
        // Three distinct, visible heights: a zero band is a 1 px stub, a single
        // occurrence a 2 px mini-bar, a dominant value the full height — so an
        // empty bucket stays distinguishable from a one-count bucket.
        expect(spans[0]).toBeGreaterThanOrEqual(1);
        expect(spans[0]).toBeLessThan(2);
        expect(spans[1]).toBeGreaterThanOrEqual(2);
        expect(spans[1]).toBeLessThan(4);
        expect(spans[2]).toBeGreaterThan(20);
        expect(spans[1]).toBeGreaterThan(spans[0]);
    });

    test("playEntry replays on the existing bars without re-drawing", () => {
        makeTarget();
        const widget = new BarChart("#b", { animateOnReveal: true });
        widget.draw(SAMPLE);

        const svgBefore = document.querySelectorAll("#b svg.msc-bar-chart");
        const barsBefore = document.querySelectorAll("#b path.msc-bar-chart-bar");

        widget.playEntry();

        const svgAfter = document.querySelectorAll("#b svg.msc-bar-chart");
        const barsAfter = document.querySelectorAll("#b path.msc-bar-chart-bar");

        // Same single svg, same path nodes — playEntry animates, never redraws.
        expect(svgAfter).toHaveLength(1);
        expect(svgBefore[0]).toBe(svgAfter[0]);
        expect(barsAfter).toHaveLength(barsBefore.length);
        for (let index = 0; index < barsBefore.length; index++) {
            expect(barsBefore[index]).toBe(barsAfter[index]);
        }

        // Idempotent: a second playEntry is a no-op (entrance already consumed).
        widget.playEntry();
        expect(document.querySelectorAll("#b svg.msc-bar-chart")).toHaveLength(1);
    });
});

test("relayout moves the axis rule, the caption and the value labels like a fresh draw", () => {
    stubReducedMotion();
    const host = makeTarget("b", { width: 300 });
    const options = { thinCategoryLabels: true, xLabel: "Century" };
    const chart = new BarChart(host, options);
    chart.draw(SAMPLE);
    const geometry = () => [
        host.querySelector(".msc-bar-chart-x-axis-rule").getAttribute("x2"),
        host.querySelector(".msc-bar-chart-x-label").getAttribute("x"),
        ...[...host.querySelectorAll(".msc-bar-chart-bar-value")].map((value) =>
            value.getAttribute("x"),
        ),
    ];

    Object.defineProperty(host, "clientWidth", { value: 600 });
    expect(chart.relayout()).toBe(true);
    const relaidOut = geometry();
    chart.draw(SAMPLE);

    expect(relaidOut).toEqual(geometry());
});

test("relayout leaves a chart that was removed from its host alone", () => {
    stubReducedMotion();
    const host = makeTarget("b", { width: 300 });
    const chart = new BarChart(host, { thinCategoryLabels: true });
    const svg = chart.draw(SAMPLE);
    svg.remove();
    Object.defineProperty(host, "clientWidth", { value: 600 });

    expect(chart.relayout()).toBe(false);
    expect(svg.getAttribute("viewBox")).toMatch(/^0 0 300 /);
});

test.each([
    ["a vertical chart without the opt-in", {}],
    ["an opted-in horizontal chart", { orientation: "horizontal", thinCategoryLabels: true }],
])("relayout does nothing for %s", (_, options) => {
    stubReducedMotion();
    const host = makeTarget("b", { width: 300 });
    const chart = new BarChart(host, options);
    const svg = chart.draw(SAMPLE);
    Object.defineProperty(host, "clientWidth", { value: 600 });

    expect(chart.relayout()).toBe(false);
    expect(svg.getAttribute("viewBox")).toMatch(/^0 0 300 /);
});

test("relayout keeps a held entrance and its existing tween, without replaying it", () => {
    const host = makeTarget("b", { width: 300 });
    const chart = new BarChart(host, { animateOnReveal: true, thinCategoryLabels: true });
    const svg = chart.draw(SAMPLE);
    const tweens = jest.spyOn(transition.prototype, "attrTween");

    try {
        Object.defineProperty(host, "clientWidth", { value: 600 });
        expect(chart.relayout()).toBe(true);
        expect(tweens).not.toHaveBeenCalled();
        expect(barYSpan(barPaths()[0])).toBeLessThan(2);

        chart.playEntry();
        expect(tweens).toHaveBeenCalledTimes(2);
        Object.defineProperty(host, "clientWidth", { value: 900 });
        expect(chart.relayout()).toBe(true);
        expect(tweens).toHaveBeenCalledTimes(2);
        expect(host.querySelector("svg")).toBe(svg);
        chart.playEntry();
        expect(tweens).toHaveBeenCalledTimes(2);
    } finally {
        tweens.mockRestore();
    }
});

describe("BarChart — brush", () => {
    test("brush:false (default) does NOT add a brush layer", () => {
        makeTarget();
        new BarChart("#b", {}).draw(SAMPLE);
        expect(document.querySelector("#b svg .msc-bar-chart-bar-brush")).toBeNull();
    });

    test("brush:true installs the brush group on the inner stage", () => {
        makeTarget();
        new BarChart("#b", { brush: true }).draw(SAMPLE);
        expect(document.querySelector("#b svg .msc-bar-chart-bar-brush")).not.toBeNull();
    });

    test("drops a deferred resize when the selection handler draws again", async () => {
        stubReducedMotion();
        const host = makeTarget("b", { width: 300 });
        const chart = new BarChart(host, { brush: true, thinCategoryLabels: true });
        chart.draw(SAMPLE);
        const overlay = host.querySelector(".msc-bar-chart-bar-brush .overlay");
        host.addEventListener("selectionChanged", () => {
            chart.draw(SAMPLE);
            Object.defineProperty(host, "clientWidth", { value: 700 });
        });
        const mouse = (target, type, x) => {
            target.dispatchEvent(
                new MouseEvent(type, { bubbles: true, clientX: x, clientY: 10, view: window }),
            );
        };

        mouse(overlay, "mousedown", 20);
        mouse(window, "mousemove", 130);
        Object.defineProperty(host, "clientWidth", { value: 592 });
        expect(chart.relayout()).toBe(false);
        mouse(window, "mouseup", 130);
        await Promise.resolve();

        // The new drawing keeps the width it was drawn at until the caller asks.
        expect(host.querySelector("svg").getAttribute("viewBox")).toMatch(/^0 0 592 /);
    });

    test("defers a resize during brushing and silently scales the completed selection", async () => {
        stubReducedMotion();
        const host = makeTarget("b", { width: 300 });
        const chart = new BarChart(host, { brush: true, thinCategoryLabels: true });
        const svg = chart.draw(SAMPLE);
        const overlay = host.querySelector(".msc-bar-chart-bar-brush .overlay");
        const selection = host.querySelector(".msc-bar-chart-bar-brush .selection");
        const changed = jest.fn();
        host.addEventListener("selectionChanged", changed);
        const mouse = (target, type, x) => {
            target.dispatchEvent(
                new MouseEvent(type, { bubbles: true, clientX: x, clientY: 10, view: window }),
            );
        };

        mouse(overlay, "mousedown", 20);
        mouse(window, "mousemove", 130);
        Object.defineProperty(host, "clientWidth", { value: 592 });
        expect(chart.relayout()).toBe(false);
        expect(svg.getAttribute("viewBox")).toMatch(/^0 0 300 /);
        mouse(window, "mouseup", 130);
        expect(changed).toHaveBeenCalledTimes(1);
        expect(changed.mock.calls[0][0].detail.labels).toEqual(["0-9", "10-19"]);

        await Promise.resolve();
        expect(host.querySelector("svg")).toBe(svg);
        expect(svg.getAttribute("viewBox")).toMatch(/^0 0 592 /);
        expect(overlay.getAttribute("width")).toBe("584");
        expect(selection.getAttribute("x")).toBe("40");
        expect(selection.getAttribute("width")).toBe("220");
        expect(changed).toHaveBeenCalledTimes(1);

        chart.draw([]);
        expect(chart.relayout()).toBe(false);
    });
});

describe("BarChart — responsive sizing", () => {
    test("an explicit height overrides the host element's clientHeight", () => {
        const el = makeTarget();
        Object.defineProperty(el, "clientHeight", { value: 321, configurable: true });
        new BarChart(el, { height: 480 }).draw(SAMPLE);
        const viewBox = document.querySelector("#b svg.msc-bar-chart").getAttribute("viewBox");
        expect(viewBox.split(" ")[3]).toBe("480");
    });
});

describe("BarChart — axis chrome", () => {
    test("the category axis drops the baseline AND the tick stubs, keeping the labels", () => {
        makeTarget();
        new BarChart("#b", {}).draw(SAMPLE);

        const axis = document.querySelector("#b svg g.msc-bar-chart-x-axis");
        expect(axis.querySelector("path.domain")).toBeNull();
        expect(axis.querySelectorAll(".tick line")).toHaveLength(0);
        expect(axis.querySelectorAll(".tick text").length).toBeGreaterThan(0);
    });
});

describe("BarChart — category label thinning", () => {
    test("thins vertical ticks on a narrow draw without dropping bars or labels from interactions", () => {
        stubReducedMotion();
        const host = makeTarget("b", { width: 280 });
        const rows = Array.from({ length: 12 }, (_, index) => ({
            label: `Century ${index + 1} BCE`,
            value: index + 1,
        }));
        const tickLabels = () =>
            [...host.querySelectorAll("g.msc-bar-chart-x-axis .tick text")].map(
                (tick) => tick.textContent,
            );
        const restore = stubTextLength(() => (host.clientWidth === 0 ? 0 : 75));

        try {
            new BarChart(host).draw(rows);
            expect(tickLabels()).toEqual(rows.map((row) => row.label));

            const chart = new BarChart(host, { thinCategoryLabels: true });
            chart.draw(rows);
            expect(tickLabels()).toEqual(["Century 2 BCE", "Century 6 BCE", "Century 10 BCE"]);
            expect(barPaths().map((bar) => bar.getAttribute("aria-label"))).toEqual(
                rows.map((row) => `${row.label}: ${row.value}`),
            );

            const svg = host.querySelector("svg");
            const bars = barPaths();
            const firstPath = bars[0].getAttribute("d");
            bars[0].focus();

            Object.defineProperty(host, "clientWidth", { value: 1200 });
            expect(chart.relayout()).toBe(true);
            expect(chart.relayout()).toBe(false);
            expect(host.querySelector("svg")).toBe(svg);
            expect(svg.getAttribute("viewBox")).toMatch(/^0 0 1200 /);
            expect(barPaths()).toEqual(bars);
            expect(document.activeElement).toBe(bars[0]);
            expect(bars[0].getAttribute("d")).not.toBe(firstPath);
            expect(tickLabels()).toEqual(rows.map((row) => row.label));

            Object.defineProperty(host, "clientWidth", { value: 280 });
            expect(chart.relayout()).toBe(true);
            expect(bars[0].getAttribute("d")).toBe(firstPath);
            expect(tickLabels()).toEqual(["Century 2 BCE", "Century 6 BCE", "Century 10 BCE"]);

            chart.draw(
                rows.map((row) => ({ ...row, axisLabel: row.label.replace(" BCE", "\nBCE") })),
            );
            const firstTick = host.querySelector(".msc-bar-chart-x-axis .tick text");
            expect(
                [...firstTick.querySelectorAll("tspan")].map((line) => line.textContent),
            ).toEqual(["Century 2", "BCE"]);
            expect(firstTick.getAttribute("aria-label")).toBe("Century 2 BCE");
            expect(tickLabels()).toHaveLength(3);

            // A hidden draw has no measurement. Recheck on reveal even if
            // the now-measurable width equals the previous fallback.
            Object.defineProperty(host, "clientWidth", { value: 0 });
            chart.draw(rows);
            expect(chart.relayout()).toBe(false);
            expect(tickLabels()).toHaveLength(12);
            Object.defineProperty(host, "clientWidth", { value: 600 });
            expect(chart.relayout()).toBe(true);
            // The twelfth label would stick out on the right.
            expect(tickLabels()).toHaveLength(5);
        } finally {
            restore();
        }
    });

    test.each([
        ["left", "Jahrhundert v. Chr.", 12],
        ["right", "Jh.", 11],
    ])("prints no label sticking out of the svg on the %s", (_side, suffix, count) => {
        stubReducedMotion();
        const host = makeTarget("b", { width: 375 });
        const restore = stubTextLength((text) => text.length * 7);
        const rows = Array.from({ length: count }, (_, index) => ({
            label: `${index + 1}. ${suffix}`,
            value: index + 1,
        }));

        try {
            new BarChart(host, { thinCategoryLabels: true }).draw(rows);

            const spans = [...host.querySelectorAll("g.msc-bar-chart-x-axis .tick")].map((tick) => {
                const x = Number(/translate\(([^,]+),/.exec(tick.getAttribute("transform"))?.[1]);
                const half = (tick.textContent.length * 7) / 2;

                // The axis group sits at the left margin of 4.
                return { left: 4 + x - half, right: 4 + x + half };
            });

            expect(spans.length).toBeGreaterThan(1);
            for (const [index, span] of spans.entries()) {
                expect(span.left).toBeGreaterThanOrEqual(0);
                expect(span.right).toBeLessThanOrEqual(375);
                expect(span.left - (spans[index - 1]?.right ?? -8)).toBeGreaterThanOrEqual(8);
            }
        } finally {
            restore();
        }
    });

    test("thins labels that would fit a band only without the tick gap", () => {
        stubReducedMotion();
        const host = makeTarget("b", { width: 300 });
        // The band step is about 69.5 and each label is 65 wide.
        const restore = stubTextLength((text) => text.length * 5);
        const rows = Array.from({ length: 4 }, (_, index) => ({
            label: `Category no ${index}`,
            value: index + 1,
        }));

        try {
            new BarChart(host, { thinCategoryLabels: true }).draw(rows);
            expect(host.querySelectorAll("g.msc-bar-chart-x-axis .tick")).toHaveLength(2);
        } finally {
            restore();
        }
    });
});

describe("BarChart — display-only axis labels", () => {
    test("thins by the widest line of a caption, not by all lines joined", () => {
        stubReducedMotion();
        const host = makeTarget("b", { width: 300 });
        // Each line is 60 wide and fits the band step of about 69.5, the joined text does not.
        const restore = stubTextLength((text) => text.length * 6);
        const rows = Array.from({ length: 4 }, (_, index) => ({
            label: `Category ${index}`,
            axisLabel: `Century ${index}a\nBefore era`,
            value: index + 1,
        }));

        try {
            new BarChart(host, { thinCategoryLabels: true }).draw(rows);
            expect(host.querySelectorAll("g.msc-bar-chart-x-axis .tick")).toHaveLength(4);
        } finally {
            restore();
        }
    });

    test("moves the axis rule below the second label line", () => {
        stubReducedMotion();
        const host = makeTarget();
        const chart = new BarChart(host);
        const ruleY = () =>
            Number(host.querySelector(".msc-bar-chart-x-axis-rule").getAttribute("y1"));
        chart.draw([{ label: "10th century BCE", value: 3 }]);
        const singleLine = ruleY();

        chart.draw([{ label: "10th century BCE", axisLabel: "10th century\nBCE", value: 3 }]);

        // One extra line of 16.
        expect(ruleY()).toBe(singleLine + 16);
    });

    test("grows the viewBox by the extra line so the caption stays inside it", () => {
        stubReducedMotion();
        const host = makeTarget();
        const chart = new BarChart(host, { height: 240 });
        const viewBoxHeight = () =>
            Number(host.querySelector("svg").getAttribute("viewBox").split(" ")[3]);
        chart.draw([{ label: "10th century BCE", value: 3 }]);
        const singleLine = viewBoxHeight();

        chart.draw([{ label: "10th century BCE", axisLabel: "10th century\nBCE", value: 3 }]);
        const twoLines = viewBoxHeight();
        chart.draw([{ label: "10th century BCE", axisLabel: "10th century\nBCE\n2nd", value: 3 }]);

        expect(twoLines).toBeGreaterThan(singleLine);
        expect(viewBoxHeight() - twoLines).toBe(twoLines - singleLine);
    });

    test("renders an explicit second line without changing the bar label or other ticks", () => {
        stubReducedMotion();
        const host = makeTarget();
        const chart = new BarChart(host, { height: 84 });
        const rows = [
            { label: "10th century BCE", axisLabel: "10th century\nBCE", value: 3 },
            { label: "1st century", value: 2 },
        ];
        chart.draw(rows.map(({ label, value }) => ({ label, value })));
        const basePosition = host.querySelector(".msc-bar-chart-x-axis").getAttribute("transform");

        chart.draw(rows);
        expect(host.querySelector(".msc-bar-chart-x-axis").getAttribute("transform")).toBe(
            basePosition,
        );

        const labels = host.querySelectorAll(".msc-bar-chart-x-axis .tick text");
        expect([...labels[0].querySelectorAll("tspan")].map((line) => line.textContent)).toEqual([
            "10th century",
            "BCE",
        ]);
        const lines = [...labels[0].querySelectorAll("tspan")];
        expect(lines.map((line) => line.getAttribute("x"))).toEqual(["0", "0"]);
        expect(lines[0].hasAttribute("dy")).toBe(false);
        expect(Number(lines[1].getAttribute("dy"))).toBeGreaterThan(0);
        expect(labels[0].getAttribute("aria-label")).toBe("10th century BCE");
        expect(labels[1].textContent).toBe("1st century");
        expect(labels[1].querySelectorAll("tspan")).toHaveLength(0);
        expect(barPaths().map((bar) => bar.getAttribute("aria-label"))).toEqual([
            "10th century BCE: 3",
            "1st century: 2",
        ]);
    });

    test("keeps the canonical labels and the original tick shape on horizontal charts", () => {
        stubReducedMotion();
        const host = makeTarget();
        new BarChart(host, { orientation: "horizontal" }).draw([
            { label: "10th century BCE", axisLabel: "10th century\nBCE", value: 3 },
        ]);

        const tick = host.querySelector(".msc-bar-chart-y-axis .tick text");
        expect(tick.textContent).toBe("10th century BCE");
        expect(tick.querySelectorAll("tspan")).toHaveLength(0);
    });
});
