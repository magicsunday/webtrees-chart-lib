import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";

import Heatmap from "src/chart/widgets/heatmap.js";
import { targetMaker } from "../../support/make-target.js";
import { stubMotionAllowed, stubReducedMotion } from "../../support/match-media.js";

// Reduced motion makes _runEntry jump to the final keyframe synchronously, so
// cell opacity is asserted without waiting on a d3 transition (which throws
// under jsdom).
beforeEach(() => {
    stubReducedMotion();
});

afterEach(() => {
    document.body.innerHTML = "";
});

// Generic two-dimensional tally — the widget is domain-neutral, so the fixture
// uses abstract row/column labels rather than any particular subject.
const SAMPLE = {
    rows: ["R1", "R2"],
    cols: ["C1", "C2", "C3"],
    values: [
        [4, 0, 7],
        [2, 9, 1],
    ],
};

const makeTarget = targetMaker("h");

describe("Heatmap — empty states", () => {
    test("draw(null) renders empty-state instead of crashing", () => {
        makeTarget();
        new Heatmap("#h", {}).draw(null);
        expect(document.querySelector("#h > .chart-empty-state")).not.toBeNull();
        expect(document.querySelector("#h .msc-heatmap")).toBeNull();
    });

    test("missing rows or cols falls through to empty-state", () => {
        makeTarget();
        new Heatmap("#h", {}).draw({ rows: [], cols: ["Jan"], values: [] });
        expect(document.querySelector("#h > .chart-empty-state")).not.toBeNull();
    });
});

describe("Heatmap — rendering", () => {
    test("renders one cell rect per row × column", () => {
        makeTarget();
        new Heatmap("#h", {}).draw(SAMPLE);
        expect(document.querySelectorAll("#h rect.msc-heatmap-cell").length).toBe(6);
    });

    test("renders a label per row and per column", () => {
        makeTarget();
        new Heatmap("#h", {}).draw(SAMPLE);
        expect(document.querySelectorAll("#h text.msc-heatmap-row").length).toBe(2);
        expect(document.querySelectorAll("#h text.msc-heatmap-col").length).toBe(3);
        expect(
            [...document.querySelectorAll("#h text.msc-heatmap-col")].map((t) => t.textContent),
        ).toEqual(["C1", "C2", "C3"]);
    });

    test("zero cells carry the empty modifier class, counted cells do not", () => {
        makeTarget();
        new Heatmap("#h", {}).draw(SAMPLE);
        const empties = document.querySelectorAll("#h rect.msc-heatmap-cell--empty");
        // Exactly one zero in the sample matrix.
        expect(empties.length).toBe(1);
    });

    test("uses the accent option as the cell fill colour", () => {
        makeTarget();
        new Heatmap("#h", { accent: "var(--wine)" }).draw(SAMPLE);
        const cell = document.querySelector("#h rect.msc-heatmap-cell");
        expect(cell.style.fill).toBe("var(--wine)");
    });

    test("defaults the cell fill to currentColor when no accent option is supplied", () => {
        makeTarget();
        new Heatmap("#h", {}).draw(SAMPLE);
        const cell = document.querySelector("#h rect.msc-heatmap-cell");
        expect(cell.style.fill).toBe("currentColor");
    });

    test("applies the ariaLabel option to the host svg", () => {
        makeTarget();
        new Heatmap("#h", { ariaLabel: "Counts by row and column" }).draw(SAMPLE);
        expect(document.querySelector("#h svg.msc-heatmap-svg").getAttribute("aria-label")).toBe(
            "Counts by row and column",
        );
    });

    test("omits aria-label when no ariaLabel option is supplied", () => {
        makeTarget();
        new Heatmap("#h", {}).draw(SAMPLE);
        expect(document.querySelector("#h svg.msc-heatmap-svg").hasAttribute("aria-label")).toBe(
            false,
        );
    });

    test("counted cells reach a non-zero fill-opacity once revealed", () => {
        makeTarget();
        new Heatmap("#h", {}).draw(SAMPLE);
        // Under reduced motion the entry resolves to the final opacity directly.
        const counted = [...document.querySelectorAll("#h rect.msc-heatmap-cell")].filter(
            (r) => !r.classList.contains("msc-heatmap-cell--empty"),
        );
        for (const rect of counted) {
            expect(Number(rect.style.fillOpacity)).toBeGreaterThan(0);
        }
    });

    test("the hottest cell is tinted at least as strongly as a cooler one", () => {
        makeTarget();
        new Heatmap("#h", {}).draw(SAMPLE);
        const byOpacity = [...document.querySelectorAll("#h rect.msc-heatmap-cell")]
            .filter((r) => !r.classList.contains("msc-heatmap-cell--empty"))
            .map((r) => Number(r.style.fillOpacity));
        expect(Math.max(...byOpacity)).toBe(1);
    });

    test("prints the count inside each non-empty cell, empty for a zero", () => {
        makeTarget();
        new Heatmap("#h", {}).draw(SAMPLE);
        // SAMPLE values [[4,0,7],[2,9,1]] → row-major cell order.
        const vals = [...document.querySelectorAll("#h text.msc-heatmap-value")].map(
            (t) => t.textContent,
        );
        expect(vals).toEqual(["4", "", "7", "2", "9", "1"]);
    });

    test("flags strongly-tinted cell values with the on-dark modifier", () => {
        makeTarget();
        new Heatmap("#h", {}).draw(SAMPLE);
        const onDark = [...document.querySelectorAll("#h text.msc-heatmap-value--on-dark")].map(
            (t) => t.textContent,
        );
        // The hottest cells (9, 7) cross the contrast threshold; small ones don't.
        expect(onDark).toEqual(expect.arrayContaining(["9", "7"]));
        expect(onDark).not.toContain("2");
    });
});

describe("Heatmap — native get/set accessors", () => {
    test("the margin option merges over the defaults and feeds the column band", () => {
        makeTarget();
        // A partial margin keeps the unnamed sides at their defaults.
        const widget = new Heatmap("#h", { margin: { left: 160 } });
        expect(widget.margin).toEqual({ top: 28, right: 12, bottom: 14, left: 160 });
        // The left gutter is the column band's start, so the leftmost cell sits
        // at or past it (the default left=64 would place it far earlier).
        widget.draw(SAMPLE);
        const firstCell = document.querySelector("#h rect.msc-heatmap-cell");
        expect(Number(firstCell.getAttribute("x"))).toBeGreaterThanOrEqual(160);
    });
});

describe("Heatmap — reveal entry lifecycle", () => {
    test("playEntry on a revealed widget lands counted cells on their final opacity", () => {
        // Under the default reduced-motion stub _runEntry resolves to the final
        // state synchronously at draw time, so playEntry is a safe no-op and the
        // counted cells already carry their final (non-zero) opacity — the
        // positive half of the reveal contract.
        makeTarget();
        const widget = new Heatmap("#h", { animateOnReveal: true });
        widget.draw(SAMPLE);

        expect(() => widget.playEntry()).not.toThrow();
        const counted = [...document.querySelectorAll("#h rect.msc-heatmap-cell")].filter(
            (r) => !r.classList.contains("msc-heatmap-cell--empty"),
        );
        for (const rect of counted) {
            expect(Number(rect.style.fillOpacity)).toBeGreaterThan(0);
        }
    });
});

describe("Heatmap — duplicate labels", () => {
    test("repeated column labels render as distinct columns (bands keyed by index)", () => {
        makeTarget();
        // A 3-letter month cut collides in some locales (fr juin/juillet → "jui");
        // keying the band on the label would collapse the two onto one column.
        new Heatmap("#h", {}).draw({
            rows: ["R1"],
            cols: ["jui", "jui", "aug"],
            values: [[3, 5, 2]],
        });

        const xs = [...document.querySelectorAll("#h rect.msc-heatmap-cell")].map((r) =>
            Number(r.getAttribute("x")),
        );

        expect(xs).toHaveLength(3);
        expect(new Set(xs).size).toBe(3);
    });
});

describe("Heatmap — column titles", () => {
    const hoverFirstCell = () => {
        document
            .querySelector("#h rect.msc-heatmap-cell")
            .dispatchEvent(new window.MouseEvent("mouseover", { bubbles: true }));
        return document.querySelector(".msc-chart-tooltip")?.textContent ?? "";
    };

    test("the tooltip shows the verbose colTitle, while the axis keeps the compact col", () => {
        makeTarget();
        new Heatmap("#h", {}).draw({
            rows: ["R1", "R2"],
            cols: ["C1", "C2", "C3"],
            colTitles: ["Column One", "Column Two", "Column Three"],
            values: [
                [4, 0, 7],
                [2, 9, 1],
            ],
        });

        // Axis keeps the compact label …
        expect(
            [...document.querySelectorAll("#h text.msc-heatmap-col")].map((t) => t.textContent),
        ).toEqual(["C1", "C2", "C3"]);

        // … but the first cell's tooltip names the verbose column title.
        expect(hoverFirstCell()).toContain("R1 · Column One");
    });

    test("the tooltip falls back to the compact col when colTitles is absent", () => {
        makeTarget();
        new Heatmap("#h", {}).draw(SAMPLE);

        expect(hoverFirstCell()).toContain("R1 · C1");
    });
});

describe("Heatmap — sanitize", () => {
    test("negative / non-finite counts are clamped to zero (no crash)", () => {
        makeTarget();
        new Heatmap("#h", {}).draw({
            rows: ["1900s"],
            cols: ["Jan", "Feb"],
            values: [[-5, Number.NaN]],
        });
        // Both cells are clamped to zero, so both carry the empty modifier.
        expect(document.querySelectorAll("#h rect.msc-heatmap-cell--empty").length).toBe(2);
    });

    test("a short value row is padded with zeros to the column count", () => {
        makeTarget();
        new Heatmap("#h", {}).draw({
            rows: ["1900s"],
            cols: ["Jan", "Feb", "Mar"],
            values: [[3]],
        });
        expect(document.querySelectorAll("#h rect.msc-heatmap-cell").length).toBe(3);
        expect(document.querySelectorAll("#h rect.msc-heatmap-cell--empty").length).toBe(2);
    });
});

describe("Heatmap — responsive sizing", () => {
    test("an unmeasured option adopts the host element's measurement", () => {
        // An unmeasured host must adopt the host measurement, not collapse to the bare fallback. Full seam: base-widget.test.js.
        const el = makeTarget();
        Object.defineProperty(el, "clientWidth", { value: 333, configurable: true });
        new Heatmap(el, {}).draw(SAMPLE);
        const viewBox = document.querySelector("#h svg").getAttribute("viewBox");
        expect(viewBox.split(" ")[2]).toBe("333");
    });
});

describe("Heatmap — detached host fallback", () => {
    test("a host that measures zero renders at the widget's own default size", () => {
        // With nothing measured, the site-specific fallback constant is what remains.
        const el = makeTarget();
        new Heatmap(el, {}).draw(SAMPLE);
        // The height is content-driven, so only the width is the fallback constant.
        expect(el.querySelector("svg").getAttribute("viewBox").split(" ")[2]).toBe("720");
    });
});

describe("Heatmap — explicit relayout", () => {
    test("resizes the existing cells and labels without changing their opacity or accessible chart name", () => {
        const host = makeTarget("h", { width: 820 });
        const widget = new Heatmap(host, { ariaLabel: "Counts by period and month" });
        const grid = widget.draw(SAMPLE);
        const svg = grid.querySelector("svg");
        const cell = grid.querySelector("rect");
        const label = grid.querySelector(".msc-heatmap-col");
        const value = grid.querySelector(".msc-heatmap-value");
        const opacity = cell.style.fillOpacity;
        const oldWidth = Number(cell.getAttribute("width"));

        Object.defineProperty(host, "clientWidth", { configurable: true, value: 375 });
        expect(widget.relayout()).toBe(true);
        expect(svg.getAttribute("viewBox").startsWith("0 0 375 ")).toBe(true);
        expect(svg.getAttribute("aria-label")).toBe("Counts by period and month");
        expect(host.querySelector("svg")).toBe(svg);
        expect(grid.querySelector("rect")).toBe(cell);
        expect(grid.querySelector(".msc-heatmap-col")).toBe(label);
        expect(grid.querySelector(".msc-heatmap-value")).toBe(value);
        expect(cell.style.fillOpacity).toBe(opacity);
        expect(Number(cell.getAttribute("width"))).toBeLessThan(oldWidth);
        expect(Number(label.getAttribute("x"))).toBeCloseTo(
            Number(cell.getAttribute("x")) + Number(cell.getAttribute("width")) / 2,
        );
        expect(value.getAttribute("x")).toBe(label.getAttribute("x"));

        expect(widget.relayout()).toBe(false);
    });

    test("respects explicit width, ignores a hidden host and forgets the grid on an empty draw", () => {
        const host = makeTarget("h", { width: 720 });
        const widget = new Heatmap(host, { width: 640 });
        const grid = widget.draw(SAMPLE);
        const svg = grid.querySelector("svg");

        Object.defineProperty(host, "clientWidth", { configurable: true, value: 375 });
        expect(widget.relayout()).toBe(false);
        Object.defineProperty(host, "clientWidth", { configurable: true, value: 0 });
        widget.width = 480;
        expect(widget.relayout()).toBe(false);
        expect(svg.getAttribute("viewBox").startsWith("0 0 640 ")).toBe(true);

        Object.defineProperty(host, "clientWidth", { configurable: true, value: 375 });
        expect(widget.relayout()).toBe(true);
        expect(svg.getAttribute("viewBox").startsWith("0 0 480 ")).toBe(true);

        widget.draw(null);
        widget.width = 640;
        expect(widget.relayout()).toBe(false);
        expect(host.querySelector(".chart-empty-state")).not.toBeNull();
    });
});

describe("Heatmap — relayout guards and geometry", () => {
    /**
     * @param {Element} element
     * @param {number}  width
     */
    const resize = (element, width) => {
        Object.defineProperty(element, "clientWidth", { configurable: true, value: width });
    };

    /**
     * @param {Element} mark
     * @param {string}  name
     *
     * @returns {number}
     */
    const read = (mark, name) => Number(mark.getAttribute(name));

    test("keeps the cell aspect, fits the viewBox to the grid and moves every label with it", () => {
        const host = makeTarget("h", { width: 820 });
        const widget = new Heatmap(host, {});
        const grid = widget.draw(SAMPLE);

        resize(host, 375);
        expect(widget.relayout()).toBe(true);

        const cells = [...grid.querySelectorAll("rect")];
        const [first, last] = [cells[0], cells[cells.length - 1]];
        const cellWidth = read(first, "width");
        const cellHeight = read(first, "height");
        const viewBox = grid.querySelector("svg").getAttribute("viewBox").split(" ").map(Number);

        expect(cellWidth / cellHeight).toBeCloseTo(1.4);
        expect(read(last, "x") + cellWidth).toBeCloseTo(375 - widget.margin.right);
        expect(viewBox[3]).toBeCloseTo(read(last, "y") + cellHeight + widget.margin.bottom);

        const rowLabels = [...grid.querySelectorAll(".msc-heatmap-row")];
        expect(rowLabels.map((label) => read(label, "y"))).toEqual(
            [cells[0], cells[SAMPLE.cols.length]].map((cell) => read(cell, "y") + cellHeight / 2),
        );
        const values = [...grid.querySelectorAll(".msc-heatmap-value")];
        values.forEach((value, index) => {
            expect(read(value, "x")).toBeCloseTo(read(cells[index], "x") + cellWidth / 2);
            expect(read(value, "y")).toBeCloseTo(read(cells[index], "y") + cellHeight / 2);
        });
    });

    test("collapses the grid instead of mirroring it on a host narrower than the gutters", () => {
        const host = makeTarget("h", { width: 820 });
        const widget = new Heatmap(host, {});
        const grid = widget.draw(SAMPLE);

        resize(host, 40);
        expect(widget.relayout()).toBe(true);

        for (const cell of grid.querySelectorAll("rect")) {
            expect(read(cell, "x")).toBe(widget.margin.left);
            expect(read(cell, "width")).toBe(0);
            expect(read(cell, "height")).toBe(0);
        }
    });

    test("leaves a detached grid untouched", () => {
        const host = makeTarget("h", { width: 820 });
        const widget = new Heatmap(host, {});
        const svg = widget.draw(SAMPLE).querySelector("svg");
        const viewBox = svg.getAttribute("viewBox");

        host.remove();
        resize(host, 375);

        expect(widget.relayout()).toBe(false);
        expect(svg.getAttribute("viewBox")).toBe(viewBox);
    });

    test("keeps a pending entrance held", () => {
        stubMotionAllowed();
        const host = makeTarget("h", { width: 820 });
        const widget = new Heatmap(host, { animateOnReveal: true });
        const grid = widget.draw(SAMPLE);

        resize(host, 375);
        expect(widget.relayout()).toBe(true);

        for (const cell of grid.querySelectorAll("rect")) {
            expect(cell.style.fillOpacity).toBe("0");
        }
    });
});
