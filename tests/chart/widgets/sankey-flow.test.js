import { afterEach, describe, expect, test } from "@jest/globals";

import SankeyFlow from "src/chart/widgets/sankey-flow.js";
import { targetMaker } from "../../support/make-target.js";
import { stubMotionAllowed, stubReducedMotion } from "../../support/match-media.js";
import { until } from "../../support/wait.js";

afterEach(() => {
    document.body.innerHTML = "";
    // Drop any reduced-motion override so it can't leak into other tests.
    window.matchMedia = undefined;
});

// Acyclic flow: Farmer → Smith, Farmer → Clerk, Smith → Clerk. Links reference
// nodes by index (d3-sankey's default nodeId).
const SAMPLE = {
    nodes: [{ name: "Farmer" }, { name: "Smith" }, { name: "Clerk" }],
    links: [
        { source: 0, target: 1, value: 8 },
        { source: 0, target: 2, value: 3 },
        { source: 1, target: 2, value: 2 },
    ],
};

const makeTarget = targetMaker("k");

/**
 * @param {Element} svg
 *
 * @returns {Array<Array<string|null>>} Every width-dependent attribute of the diagram.
 */
const geometry = (svg) => [
    [svg.getAttribute("viewBox")],
    ...[...svg.querySelectorAll("path, rect, text")].map((mark) =>
        ["d", "x", "y", "width", "height", "text-anchor"].map((name) => mark.getAttribute(name)),
    ),
];

/**
 * @param {Element} element
 * @param {number}  width
 */
const resize = (element, width) => {
    Object.defineProperty(element, "clientWidth", { configurable: true, value: width });
};

describe("SankeyFlow — rendering", () => {
    test("renders one path.msc-sankey-flow-link per link", () => {
        makeTarget();
        new SankeyFlow("#k", {}).draw(SAMPLE);
        expect(document.querySelectorAll("#k svg path.msc-sankey-flow-link")).toHaveLength(
            SAMPLE.links.length,
        );
    });
});

describe("SankeyFlow — fixed node geometry", () => {
    test("renders the nodes as rectangles of the fixed node width", () => {
        makeTarget();
        new SankeyFlow("#k", {}).draw(SAMPLE);

        const widths = [...document.querySelectorAll("#k svg g.msc-sankey-flow-node > rect")].map(
            (rect) => Number(rect.getAttribute("width")),
        );
        expect(widths).toHaveLength(SAMPLE.nodes.length);
        expect(widths.every((width) => width === 14)).toBe(true);
    });

    test("keeps the fixed padding between the nodes of one column", () => {
        makeTarget();
        // Both targets sit in the second column, below each other.
        const fork = {
            nodes: [{ name: "Farmer" }, { name: "Smith" }, { name: "Clerk" }],
            links: [
                { source: 0, target: 1, value: 8 },
                { source: 0, target: 2, value: 3 },
            ],
        };
        new SankeyFlow("#k", { height: 320 }).draw(fork);

        const rects = [...document.querySelectorAll("#k svg g.msc-sankey-flow-node > rect")]
            .map((rect) => ({
                x: Number(rect.getAttribute("x")),
                y: Number(rect.getAttribute("y")),
                height: Number(rect.getAttribute("height")),
            }))
            .sort((first, second) => first.y - second.y);
        const rightmost = Math.max(...rects.map((rect) => rect.x));
        const targets = rects.filter((rect) => rect.x === rightmost);
        expect(targets).toHaveLength(2);
        const [upper, lower] = /** @type {[typeof rects[0], typeof rects[0]]} */ (targets);
        expect(lower.y - (upper.y + upper.height)).toBeCloseTo(10, 6);
    });
});

describe("SankeyFlow — plain draw geometry", () => {
    test("keeps the diagram inside the margins of the viewBox", () => {
        makeTarget();
        const margin = { top: 10, right: 30, bottom: 20, left: 40 };
        new SankeyFlow("#k", { width: 640, height: 320, margin }).draw(SAMPLE);

        const svg = /** @type {SVGSVGElement} */ (document.querySelector("#k svg"));
        expect(svg.getAttribute("viewBox")).toBe("0 0 640 320");

        const rects = [...svg.querySelectorAll("g.msc-sankey-flow-node > rect")].map((rect) => ({
            left: Number(rect.getAttribute("x")),
            right: Number(rect.getAttribute("x")) + Number(rect.getAttribute("width")),
            top: Number(rect.getAttribute("y")),
            bottom: Number(rect.getAttribute("y")) + Number(rect.getAttribute("height")),
        }));
        expect(Math.min(...rects.map((rect) => rect.left))).toBe(margin.left);
        expect(Math.max(...rects.map((rect) => rect.right))).toBe(640 - margin.right);
        expect(Math.min(...rects.map((rect) => rect.top))).toBe(margin.top);
        expect(Math.max(...rects.map((rect) => rect.bottom))).toBeCloseTo(320 - margin.bottom, 6);
    });
});

describe("SankeyFlow — reduced-motion entrance parity", () => {
    test("renders links at full stroke-opacity (not the held zero)", () => {
        stubReducedMotion();
        makeTarget();
        new SankeyFlow("#k", { animateOnReveal: true }).draw(SAMPLE);

        // entry(false) sets the final stroke-opacity/width directly; the held
        // keyframe leaves links at stroke-opacity 0.
        const links = [...document.querySelectorAll("#k svg path.msc-sankey-flow-link")];
        expect(links.length).toBeGreaterThan(0);
        expect(links.every((l) => l.getAttribute("stroke-opacity") === "0.45")).toBe(true);
    });
});

describe("SankeyFlow — tooltip composition (union: `→` header + escaped sample meta-div)", () => {
    test("the header reads `source → target` and the __meta div escapes sample names", () => {
        makeTarget();
        new SankeyFlow("#k", {}).draw({
            nodes: [{ name: "A" }, { name: "B" }],
            links: [{ source: 0, target: 1, value: 5, samples: [{ name: "x<b>" }] }],
        });
        document
            .querySelector("#k path.msc-sankey-flow-link")
            ?.dispatchEvent(new Event("mouseover", { bubbles: true }));
        const tip = document.querySelector(".msc-chart-tooltip");
        expect(tip.querySelector("strong").textContent).toBe("A → B");
        const meta = tip.querySelector(".msc-chart-tooltip__meta");
        expect(meta.tagName).toBe("DIV");
        // The sample name is user data — it must render escaped, not as live markup.
        expect(meta.innerHTML).toContain("x&lt;b&gt;");
        expect(meta.querySelector("b")).toBeNull();
    });
});

describe("SankeyFlow keyboard focus", () => {
    test("the tooltip of a ribbon opens at the middle of its line", () => {
        const svg = new SankeyFlow(makeTarget(), {}).draw(SAMPLE);
        const ribbon = svg.querySelector("[data-msc-mark]");
        ribbon.getBoundingClientRect = () => ({ left: 900, top: 900, width: 50, height: 50 });
        ribbon.getScreenCTM = () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
        ribbon.getTotalLength = () => 100;
        ribbon.getPointAtLength = (length) => ({ x: length, y: length + 10 });
        ribbon.focus();
        // The tooltip opens beside the point (50, 60), not beside the box.
        expect(document.querySelector(".msc-chart-tooltip").style.left).toBe("64px");
    });
});

describe("SankeyFlow — explicit relayout", () => {
    test("updates the existing geometry and leaves the deferred entry and link focus intact", () => {
        const host = makeTarget("k", { width: 800, height: 360 });
        const widget = new SankeyFlow(host, { animateOnReveal: true });
        const svg = widget.draw(SAMPLE);
        const link = svg.querySelector("path");
        const originalPath = link.getAttribute("d");
        link.focus();

        Object.defineProperty(host, "clientWidth", { configurable: true, value: 420 });
        expect(widget.relayout()).toBe(true);
        expect(svg.getAttribute("viewBox")).toBe("0 0 420 360");
        expect(host.querySelector("svg")).toBe(svg);
        expect(svg.querySelector("path")).toBe(link);
        expect(link.getAttribute("d")).not.toBe(originalPath);
        expect(document.activeElement).toBe(link);
        expect(link.getAttribute("aria-label")).toBe("Farmer → Smith: 8");
        expect(link.getAttribute("stroke-opacity")).toBe("0");

        Object.defineProperty(host, "clientHeight", { configurable: true, value: 480 });
        expect(widget.relayout()).toBe(false);
        expect(svg.getAttribute("viewBox")).toBe("0 0 420 360");

        host.remove();
        expect(widget.relayout()).toBe(false);
    });

    test("honours explicit width and clears the old geometry after an empty draw", () => {
        stubReducedMotion();
        const host = makeTarget("k", { width: 800, height: 360 });
        const widget = new SankeyFlow(host, { width: 640 });
        const svg = widget.draw(SAMPLE);
        const link = svg.querySelector("path");

        Object.defineProperty(host, "clientWidth", { configurable: true, value: 420 });
        expect(widget.relayout()).toBe(false);
        expect(svg.getAttribute("viewBox")).toBe("0 0 640 360");
        widget.width = 480;
        expect(widget.relayout()).toBe(true);
        expect(link.getAttribute("stroke-opacity")).toBe("0.45");

        widget.draw([]);
        widget.width = 700;
        expect(widget.relayout()).toBe(false);
        expect(host.querySelector(".chart-empty-state")).not.toBeNull();
        expect(svg.getAttribute("viewBox")).toBe("0 0 480 360");
    });
});

describe("SankeyFlow — relayout guards and repaint", () => {
    test("repaints links, nodes and labels as a fresh draw at the new width would", () => {
        stubReducedMotion();
        const expected = geometry(
            new SankeyFlow(makeTarget("k", { width: 420, height: 360 }), {}).draw(SAMPLE),
        );

        const host = makeTarget("k", { width: 800, height: 360 });
        const widget = new SankeyFlow(host, {});
        const svg = widget.draw(SAMPLE);
        const marks = [...svg.querySelectorAll("path, rect, text")];

        resize(host, 420);
        expect(widget.relayout()).toBe(true);

        expect(geometry(svg)).toEqual(expected);
        const after = [...svg.querySelectorAll("path, rect, text")];
        expect(after).toHaveLength(marks.length);
        expect(after.every((mark, index) => mark === marks[index])).toBe(true);
    });

    test("lays a graph with several nodes per column out as a fresh draw does in both directions", () => {
        stubReducedMotion();
        const flow = {
            nodes: [0, 1, 2, 3, 4, 5].map((index) => ({ name: `Node ${index}` })),
            links: [
                [0, 3, 3],
                [0, 4, 9],
                [0, 5, 5],
                [1, 4, 7],
                [1, 5, 19],
                [2, 4, 4],
                [3, 5, 18],
            ].map(([source, target, value]) => ({ source, target, value })),
        };
        const fresh = (width) =>
            geometry(new SankeyFlow(makeTarget("k", { width, height: 360 }), {}).draw(flow));
        const expectedNarrow = fresh(420);
        const expectedWide = fresh(800);

        const host = makeTarget("k", { width: 800, height: 360 });
        const widget = new SankeyFlow(host, {});
        const svg = widget.draw(flow);

        resize(host, 420);
        expect(widget.relayout()).toBe(true);
        expect(geometry(svg)).toEqual(expectedNarrow);

        resize(host, 800);
        expect(widget.relayout()).toBe(true);
        expect(geometry(svg)).toEqual(expectedWide);
    });

    test("keeps a pending entrance held and playable", async () => {
        stubMotionAllowed();
        const host = makeTarget("k", { width: 800, height: 360 });
        const widget = new SankeyFlow(host, { animateOnReveal: true });
        const svg = widget.draw(SAMPLE);
        const link = svg.querySelector("path");
        const rect = svg.querySelector("rect");
        const label = svg.querySelector("text");

        resize(host, 420);
        expect(widget.relayout()).toBe(true);
        expect(link.getAttribute("stroke-width")).toBe("0");
        expect(rect.getAttribute("opacity")).toBe("0");
        expect(label.getAttribute("opacity")).toBe("0");

        widget.playEntry();
        await until(() => label.getAttribute("opacity") === "1");
        expect(link.getAttribute("stroke-opacity")).toBe("0.45");
        expect(rect.getAttribute("opacity")).toBe("0.9");
    });

    test("floors a narrow host at the minimum diagram width", () => {
        const host = makeTarget("k", { width: 800, height: 360 });
        const widget = new SankeyFlow(host, {});
        const svg = widget.draw(SAMPLE);

        resize(host, 200);
        expect(widget.relayout()).toBe(true);
        expect(svg.getAttribute("viewBox")).toBe("0 0 360 360");
    });

    test.each([
        ["detached", (host) => host.remove(), 420],
        ["hidden", () => {}, 0],
    ])("leaves a %s diagram untouched", (_state, hide, width) => {
        const host = makeTarget("k", { width: 800, height: 360 });
        const widget = new SankeyFlow(host, {});
        const svg = widget.draw(SAMPLE);
        const before = geometry(svg);

        hide(host);
        resize(host, width);

        expect(widget.relayout()).toBe(false);
        expect(geometry(svg)).toEqual(before);
    });
});
