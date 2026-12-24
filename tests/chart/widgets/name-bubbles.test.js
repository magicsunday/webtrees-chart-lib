/**
 * This file is part of the package magicsunday/webtrees-chart-lib.
 *
 * For the full copyright and license information, please read the
 * LICENSE file distributed with this source code.
 */

import { afterAll, afterEach, beforeAll, describe, expect, test } from "@jest/globals";
import { select } from "d3-selection";

import NameBubbles from "src/chart/widgets/name-bubbles.js";
import { stubBoundingBox } from "../../support/jsdom-gaps.js";
import { stubReducedMotion } from "../../support/match-media.js";

// The test environment has no layout, so the label-recentre step of the widget has no
// bounding box to read. A zero-sized box turns the recentre into a no-op
// via the widget's own guard — exactly what these tests want, since they assert
// on the bubble-group transforms, not on glyph centring.
let removeBoundingBox;

beforeAll(() => {
    removeBoundingBox = stubBoundingBox({ x: 0, y: 0, width: 0, height: 0 });
});

afterAll(() => {
    removeBoundingBox();
});

const SAMPLE = [
    { label: "Alpha", value: 12 },
    { label: "Beta", value: 9 },
    { label: "Gamma", value: 5 },
];

/** @returns {string[]} the `transform` of every rendered bubble group */
const transforms = (host) =>
    [...host.querySelectorAll("g.msc-name-bubbles-bubble")].map(
        (g) => g.getAttribute("transform") ?? "",
    );

describe("NameBubbles entry animation", () => {
    let host = null;

    afterEach(() => {
        if (host !== null) {
            host.remove();
            host = null;
        }
        // Drop any reduced-motion override so it can't leak into other tests.
        window.matchMedia = undefined;
    });

    test("plays the pop inline on a plain draw (scales bubbles up from zero)", () => {
        host = document.createElement("div");
        document.body.appendChild(host);

        new NameBubbles(host, {}).draw(SAMPLE);

        // playEntry runs inline, so the initial keyframe (scale 0) is applied
        // synchronously before the async tween to scale 1.
        const t = transforms(host);
        expect(t.length).toBe(SAMPLE.length);
        expect(t.every((x) => x.includes("scale(0)"))).toBe(true);

        // Cancel the pending transitions so no d3 timer outlives the test.
        select(host).selectAll("g.msc-name-bubbles-bubble").interrupt("bubble-pop");
    });

    test("holds bubbles at the initial keyframe when animateOnReveal is set", () => {
        host = document.createElement("div");
        document.body.appendChild(host);

        new NameBubbles(host, { animateOnReveal: true }).draw(SAMPLE);

        // Drawn, but held hidden (scale 0) until a later playEntry — and NO
        // transition scheduled yet, so they stay at scale 0.
        const t = transforms(host);
        expect(t.length).toBe(SAMPLE.length);
        expect(t.every((x) => x.includes("scale(0)"))).toBe(true);
    });

    test("playEntry re-animates the existing groups without re-drawing", () => {
        host = document.createElement("div");
        document.body.appendChild(host);

        const widget = new NameBubbles(host, { animateOnReveal: true });
        widget.draw(SAMPLE);

        const groupsBefore = host.querySelectorAll("g.msc-name-bubbles-bubble");
        const svgBefore = host.querySelectorAll("svg.msc-name-bubbles");

        widget.playEntry();

        // Same SVG, same group nodes — playEntry transitions, never re-draws.
        expect(host.querySelectorAll("svg.msc-name-bubbles").length).toBe(svgBefore.length);
        expect(host.querySelectorAll("g.msc-name-bubbles-bubble").length).toBe(groupsBefore.length);
        expect(host.querySelector("g.msc-name-bubbles-bubble")).toBe(groupsBefore[0]);

        select(host).selectAll("g.msc-name-bubbles-bubble").interrupt("bubble-pop");
    });

    test("renders final scale and treats playEntry as a no-op under prefers-reduced-motion", () => {
        stubReducedMotion();

        host = document.createElement("div");
        document.body.appendChild(host);

        const widget = new NameBubbles(host, { animateOnReveal: true });
        widget.draw(SAMPLE);
        widget.playEntry();

        const t = transforms(host);
        expect(t.length).toBe(SAMPLE.length);
        expect(t.some((x) => x.includes("scale(0)"))).toBe(false);
    });
});

describe("NameBubbles — neutral DOM contract", () => {
    let host = null;

    afterEach(() => {
        if (host !== null) {
            host.remove();
            host = null;
        }
    });

    test("renders svg.msc-name-bubbles with a labelled group per bubble", () => {
        host = document.createElement("div");
        document.body.appendChild(host);

        new NameBubbles(host, {}).draw(SAMPLE);

        expect(host.querySelector("svg.msc-name-bubbles")).not.toBeNull();
        expect(host.querySelectorAll("g.msc-name-bubbles-bubble")).toHaveLength(SAMPLE.length);
        expect(host.querySelectorAll("g.msc-name-bubbles-bubble > circle")).toHaveLength(
            SAMPLE.length,
        );
        expect(host.querySelectorAll("g.msc-name-bubbles-label")).toHaveLength(SAMPLE.length);

        const names = [...host.querySelectorAll("text.msc-name-bubbles-label-text")].map(
            (t) => t.textContent,
        );
        expect(names).toEqual(expect.arrayContaining(["Alpha", "Beta", "Gamma"]));

        // Every bubble renders its count next to its name.
        const counts = [...host.querySelectorAll("text.msc-name-bubbles-value-text")].map(
            (t) => t.textContent,
        );
        expect(counts).toEqual(expect.arrayContaining(["12", "9", "5"]));

        select(host).selectAll("g.msc-name-bubbles-bubble").interrupt("bubble-pop");
    });

    test("bubble radii span the fixed range between the smallest and the largest bubble", () => {
        host = document.createElement("div");
        document.body.appendChild(host);

        new NameBubbles(host, {}).draw(SAMPLE);

        const max = Math.max(...SAMPLE.map((row) => row.value));
        const radii = [...host.querySelectorAll("g.msc-name-bubbles-bubble > circle")].map(
            (circle) => Number(circle.getAttribute("r")),
        );
        const expected = SAMPLE.map((row) => 50 + Math.sqrt(row.value / max) * (110 - 50));

        expect(radii).toHaveLength(SAMPLE.length);
        radii.forEach((radius, index) => {
            expect(radius).toBeCloseTo(/** @type {number} */ (expected[index]), 6);
        });

        select(host).selectAll("g.msc-name-bubbles-bubble").interrupt("bubble-pop");
    });

    test("packed bubbles keep a gap between each other", () => {
        host = document.createElement("div");
        document.body.appendChild(host);

        new NameBubbles(host, {}).draw(SAMPLE);

        const bubbles = [...host.querySelectorAll("g.msc-name-bubbles-bubble")].map((group) => {
            const match = /translate\(([-\d.e]+),([-\d.e]+)\)/.exec(
                group.getAttribute("transform") ?? "",
            );
            const circle = /** @type {Element} */ (group.querySelector("circle"));

            return {
                x: Number(match?.[1]),
                y: Number(match?.[2]),
                r: Number(circle.getAttribute("r")),
            };
        });

        for (const [index, first] of bubbles.entries()) {
            for (const second of bubbles.slice(index + 1)) {
                expect(Math.hypot(first.x - second.x, first.y - second.y)).toBeGreaterThanOrEqual(
                    first.r + second.r + 8,
                );
            }
        }

        select(host).selectAll("g.msc-name-bubbles-bubble").interrupt("bubble-pop");
    });

    test.each([0.1, 0.5, 0.9])(
        "the spiral packs the sample without overlap into a landscape viewBox that holds every bubble (random %s)",
        (random) => {
            const originalRandom = Math.random;
            Math.random = () => random;
            try {
                host = document.createElement("div");
                document.body.appendChild(host);

                new NameBubbles(host, {}).draw(SAMPLE);

                const [x, y, width, height] = (
                    host.querySelector("svg.msc-name-bubbles")?.getAttribute("viewBox") ?? ""
                )
                    .split(" ")
                    .map(Number);
                const bubbles = [...host.querySelectorAll("g.msc-name-bubbles-bubble")].map((g) => {
                    const [cx, cy] = /translate\(([^,]+),([^)]+)\)/
                        .exec(g.getAttribute("transform") ?? "")
                        .slice(1)
                        .map(Number);

                    return { cx, cy, r: Number(g.querySelector("circle")?.getAttribute("r")) };
                });

                expect(bubbles).toHaveLength(SAMPLE.length);
                expect(width).toBeGreaterThan(height);

                for (const [index, bubble] of bubbles.entries()) {
                    expect(bubble.cx - bubble.r).toBeGreaterThanOrEqual(x);
                    expect(bubble.cx + bubble.r).toBeLessThanOrEqual(x + width);
                    expect(bubble.cy - bubble.r).toBeGreaterThanOrEqual(y);
                    expect(bubble.cy + bubble.r).toBeLessThanOrEqual(y + height);

                    for (const other of bubbles.slice(index + 1)) {
                        expect(
                            Math.hypot(bubble.cx - other.cx, bubble.cy - other.cy),
                        ).toBeGreaterThanOrEqual(bubble.r + other.r);
                    }
                }

                select(host).selectAll("g.msc-name-bubbles-bubble").interrupt("bubble-pop");
            } finally {
                Math.random = originalRandom;
            }
        },
    );

    test("each bubble stacks its name above and its count below the centre", () => {
        host = document.createElement("div");
        document.body.appendChild(host);

        new NameBubbles(host, {}).draw(SAMPLE);

        const names = [...host.querySelectorAll("text.msc-name-bubbles-label-text")];
        const counts = [...host.querySelectorAll("text.msc-name-bubbles-value-text")];

        expect(names).toHaveLength(SAMPLE.length);
        expect(counts).toHaveLength(SAMPLE.length);
        names.forEach((name, index) => {
            expect(Number(name.getAttribute("y"))).toBeLessThan(0);
            expect(Number(counts[index]?.getAttribute("y"))).toBeGreaterThan(0);
        });

        // The largest bubble has the radius 110, so its name is set at 36 px and
        // its count at 28 px. The two lines are centred on the gap of 8 px between
        // them: the name sits half of gap plus count size above the centre, the
        // count half of gap plus name size below it.
        expect(Number(names[0]?.getAttribute("y"))).toBe(-(8 + 28) / 2);
        expect(Number(counts[0]?.getAttribute("y"))).toBe((8 + 36) / 2);

        select(host).selectAll("g.msc-name-bubbles-bubble").interrupt("bubble-pop");
    });

    test("a long name in a wide font stays inside its bubble", () => {
        host = document.createElement("div");
        document.body.appendChild(host);
        const label = "Maximilian-Alexander";

        new NameBubbles(host, {}).draw([{ label, value: 12 }]);

        // A single bubble has the radius 110, and its name may take 85 % of the
        // diameter. The fit counts 0.62 em per letter to leave room for a wide font.
        const fontSize = Number.parseFloat(
            host.querySelector("text.msc-name-bubbles-label-text").style.fontSize,
        );
        expect(label.length * 0.62 * fontSize).toBeCloseTo(2 * 110 * 0.85, 1);

        select(host).selectAll("g.msc-name-bubbles-bubble").interrupt("bubble-pop");
    });

    test("draw([]) renders the empty-state and no svg", () => {
        host = document.createElement("div");
        document.body.appendChild(host);

        new NameBubbles(host, {}).draw([]);

        expect(host.querySelector(".chart-empty-state")).not.toBeNull();
        expect(host.querySelector("svg.msc-name-bubbles")).toBeNull();
    });
});

describe("NameBubbles — native get/set accessors", () => {
    test("accent reads back the constructor-supplied option and defaults to currentColor", () => {
        const host = document.createElement("div");
        document.body.appendChild(host);
        expect(new NameBubbles(host, { accent: "#abc" }).accent).toBe("#abc");
        expect(new NameBubbles(host, {}).accent).toBe("currentColor");
        host.remove();
    });

    test("an unset width / height reports undefined and the layout ignores the host clientHeight", () => {
        // Pin Math.random so the spiral placement — and therefore the
        // content-driven viewBox — is identical across both renders; only the
        // stubbed clientHeight differs between them.
        const originalRandom = Math.random;
        Math.random = () => 0.5;
        try {
            const baseline = document.createElement("div");
            document.body.appendChild(baseline);
            const w = new NameBubbles(baseline, {});
            // Converged sizing: an unset width / height stays inert (undefined),
            // because name-bubbles scales via preserveAspectRatio off a fixed
            // 720x360 reference box rather than the host's pixel size.
            expect(w.width).toBeUndefined();
            expect(w.height).toBeUndefined();
            w.draw(SAMPLE);
            const baselineSvg = baseline.querySelector("svg.msc-name-bubbles");
            expect(baselineSvg.getAttribute("preserveAspectRatio")).toBe("xMidYMid meet");
            expect(baseline.querySelectorAll("g.msc-name-bubbles-bubble")).toHaveLength(
                SAMPLE.length,
            );
            const baselineViewBox = baselineSvg.getAttribute("viewBox");

            // A tall host must NOT change the rendered viewBox the way it does
            // for the clientHeight-adopting layout widgets.
            const tall = document.createElement("div");
            Object.defineProperty(tall, "clientHeight", { value: 999, configurable: true });
            document.body.appendChild(tall);
            new NameBubbles(tall, {}).draw(SAMPLE);
            expect(tall.querySelector("svg.msc-name-bubbles").getAttribute("viewBox")).toBe(
                baselineViewBox,
            );

            baseline.remove();
            tall.remove();
        } finally {
            Math.random = originalRandom;
        }
    });
});

describe("NameBubbles — empty→data redraw", () => {
    test("clears the empty-state placeholder and renders exactly one root", () => {
        const host = document.createElement("div");
        document.body.appendChild(host);
        const w = new NameBubbles(host, {});
        w.draw([]);
        w.draw(SAMPLE);
        expect(host.querySelectorAll(":scope > .chart-empty-state")).toHaveLength(0);
        expect(host.querySelectorAll(":scope > svg.msc-name-bubbles")).toHaveLength(1);
        host.remove();
    });
});

describe("NameBubbles — redraw idempotence", () => {
    test("a second data draw replaces the prior root rather than stacking", () => {
        // Pins the _clearRoot selector argument: a wrong selector would leave
        // the first root in place and stack a second on a data→data redraw.
        const host = document.createElement("div");
        document.body.appendChild(host);
        const w = new NameBubbles(host, {});
        w.draw(SAMPLE);
        w.draw(SAMPLE);
        expect(host.querySelectorAll(":scope > svg.msc-name-bubbles")).toHaveLength(1);
        host.remove();
    });
});
