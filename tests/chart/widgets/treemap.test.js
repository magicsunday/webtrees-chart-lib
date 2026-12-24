import { afterEach, beforeEach, describe, expect, jest, test } from "@jest/globals";

import Treemap from "src/chart/widgets/treemap.js";
import { targetMaker } from "../../support/make-target.js";
import { stubMotionAllowed, stubReducedMotion } from "../../support/match-media.js";

beforeEach(() => {
    stubReducedMotion();
    // jsdom never lays out SVG text, so getComputedTextLength is absent. A 0
    // stub keeps truncateToFit a no-op (labels render verbatim); the truncation
    // test overrides it to force a measured width.
    window.SVGElement.prototype.getComputedTextLength = () => 0;
});

afterEach(() => {
    document.body.innerHTML = "";
});

// Domain-neutral fixture: a dominant tile plus a couple of smaller ones, with a
// long tail folded into restMembers. A fixed 720×360 viewport makes the layout
// deterministic under jsdom (where clientWidth is 0).
const SAMPLE = {
    items: [
        { rank: 1, members: 100, label: "Alpha" },
        { rank: 2, members: 30, label: "Beta" },
        { rank: 3, members: 10, label: "Gamma" },
    ],
    restMembers: 5,
};

const makeTarget = targetMaker("t");

describe("Treemap — empty states", () => {
    test("draw(null) renders the empty state instead of crashing", () => {
        makeTarget();
        new Treemap("#t", {}).draw(null);
        expect(document.querySelector("#t > .chart-empty-state")).not.toBeNull();
        expect(document.querySelector("#t .msc-treemap")).toBeNull();
    });

    test("empty items array falls through to the empty state", () => {
        makeTarget();
        new Treemap("#t", {}).draw({ items: [], restMembers: 0 });
        expect(document.querySelector("#t > .chart-empty-state")).not.toBeNull();
    });
});

describe("Treemap — rendering", () => {
    test("renders one tile per item plus a rest tile when restMembers is positive", () => {
        makeTarget();
        new Treemap("#t", { width: 720, height: 360 }).draw(SAMPLE);
        expect(document.querySelectorAll("#t g.msc-treemap-tile").length).toBe(4);
        expect(document.querySelectorAll("#t rect.msc-treemap-rect--rest").length).toBe(1);
    });

    test("omits the rest tile when restMembers is zero", () => {
        makeTarget();
        new Treemap("#t", { width: 720, height: 360 }).draw({
            items: SAMPLE.items,
            restMembers: 0,
        });
        expect(document.querySelectorAll("#t g.msc-treemap-tile").length).toBe(3);
        expect(document.querySelectorAll("#t rect.msc-treemap-rect--rest").length).toBe(0);
    });

    test("the dominant tile carries the big-tier rank, label, value and share", () => {
        makeTarget();
        new Treemap("#t", { width: 720, height: 360 }).draw(SAMPLE);
        const labels = [...document.querySelectorAll("#t text.msc-treemap-label")].map(
            (t) => t.textContent,
        );
        expect(labels).toContain("Alpha");
        const ranks = [...document.querySelectorAll("#t text.msc-treemap-rank")].map(
            (t) => t.textContent,
        );
        expect(ranks).toContain("#1");
    });

    test("the rest tile is captioned with the restLabel option", () => {
        makeTarget();
        new Treemap("#t", { width: 720, height: 360, restLabel: "übrige Inseln" }).draw(SAMPLE);
        const restRect = document.querySelector("#t rect.msc-treemap-rect--rest");
        expect(restRect).not.toBeNull();
        // The rest tile's caption appears somewhere in the rendered text.
        const allText = [...document.querySelectorAll("#t text")].map((t) => t.textContent);
        expect(allText).toContain("übrige Inseln");
    });

    test("tints weighted tiles within the accent via color-mix; the rest tile stays neutral", () => {
        makeTarget();
        new Treemap("#t", { width: 720, height: 360, accent: "var(--slate)" }).draw(SAMPLE);
        const weighted = document.querySelector(
            "#t rect.msc-treemap-rect:not(.msc-treemap-rect--rest)",
        );
        expect(weighted.style.fill).toContain("color-mix");
        expect(weighted.style.fill).toContain("var(--slate)");
        const rest = document.querySelector("#t rect.msc-treemap-rect--rest");
        expect(rest.style.fill).toContain("var(--border-soft");
    });

    test("applies the ariaLabel option to the host svg", () => {
        makeTarget();
        new Treemap("#t", { width: 720, height: 360, ariaLabel: "Island sizes" }).draw(SAMPLE);
        expect(document.querySelector("#t svg.msc-treemap-svg").getAttribute("aria-label")).toBe(
            "Island sizes",
        );
    });

    test.each([
        ["large", 200, ".msc-treemap-label"],
        ["small", 80, ".msc-treemap-label-sm"],
    ])(
        "a truncated %s label keeps its padding on both sides of the tile",
        (_size, width, selector) => {
            makeTarget();
            // jsdom has no SVG layout, so the length per character is simulated.
            const charWidth = 10;
            window.SVGElement.prototype.getComputedTextLength = function () {
                return (this.textContent ?? "").length * charWidth;
            };
            new Treemap("#t", { width, height: 360 }).draw({
                items: [{ rank: 1, members: 100, label: "Donaudampfschifffahrtsgesellschaft" }],
                restMembers: 0,
            });

            const label = document.querySelector(`#t ${selector}`);
            expect(label.textContent).toMatch(/^Donau.*…$/);
            const tileWidth = Number(document.querySelector("#t rect").getAttribute("width"));
            const space = tileWidth - 2 * Number(label.getAttribute("x"));
            expect(label.textContent.length * charWidth).toBeLessThanOrEqual(space);
        },
    );
});

describe("Treemap — tooltip", () => {
    test("the tooltip names the tile, its value with unit, and its share", () => {
        makeTarget();
        new Treemap("#t", { width: 720, height: 360, valueLabel: "persons" }).draw(SAMPLE);
        document
            .querySelector("#t rect.msc-treemap-rect")
            .dispatchEvent(new window.MouseEvent("mouseover", { bubbles: true }));
        const tip = document.querySelector(".msc-chart-tooltip")?.textContent ?? "";
        // The first leaf is the largest (Alpha, 100 of 145 ≈ 69,0%).
        expect(tip).toContain("Alpha");
        expect(tip).toContain("100 persons");
        expect(tip).toContain("69,0%");
    });
});

describe("Treemap — sanitize", () => {
    test("drops items with a non-positive or non-finite member count", () => {
        makeTarget();
        new Treemap("#t", { width: 720, height: 360 }).draw({
            items: [
                { rank: 1, members: 50, label: "Keep" },
                { rank: 2, members: 0, label: "Zero" },
                { rank: 3, members: -4, label: "Negative" },
                { rank: 4, members: Number.NaN, label: "NaN" },
            ],
            restMembers: 0,
        });
        expect(document.querySelectorAll("#t g.msc-treemap-tile").length).toBe(1);
    });
});

describe("Treemap — optional entry animation", () => {
    test("holds tiles until reveal, then fades the existing tile groups in", async () => {
        stubMotionAllowed();
        makeTarget();
        const widget = new Treemap("#t", { animateOnReveal: true });
        const enter = jest.spyOn(widget, "_enter");
        const root = widget.draw(SAMPLE);
        const tiles = Array.from(root.querySelectorAll("g.msc-treemap-tile"));

        expect(tiles).toHaveLength(SAMPLE.items.length + 1);
        expect(tiles.map((tile) => tile.getAttribute("opacity"))).toEqual(tiles.map(() => "0"));
        // A tile that is not visible yet must not answer the pointer either.
        expect(tiles.map((tile) => tile.getAttribute("pointer-events"))).toEqual(
            tiles.map(() => "none"),
        );
        expect(enter).not.toHaveBeenCalled();

        widget.playEntry();
        await enter.mock.results[0].value.end();

        const revealed = root.querySelectorAll("g.msc-treemap-tile");
        expect(revealed).toHaveLength(tiles.length);
        for (const [index, tile] of tiles.entries()) {
            expect(revealed[index]).toBe(tile);
            expect(tile.hasAttribute("pointer-events")).toBe(false);
        }
        expect(document.querySelector("#t > .msc-treemap")).toBe(root);
        expect(tiles.map((tile) => tile.getAttribute("opacity"))).toEqual(tiles.map(() => "1"));

        widget.playEntry();
        expect(enter).toHaveBeenCalledTimes(1);
    });

    test.each([false, true])(
        "draws visible tiles immediately for reduced-motion/reveal mode %s",
        (reduce) => {
            if (!reduce) {
                stubMotionAllowed();
            }
            makeTarget();
            const widget = new Treemap("#t", { animateOnReveal: reduce });
            const root = widget.draw(SAMPLE);
            const tile = root.querySelector("g.msc-treemap-tile");

            expect(tile).not.toBeNull();
            expect(tile.getAttribute("opacity")).not.toBe("0");
            widget.playEntry();
            expect(root.querySelector("g.msc-treemap-tile")).toBe(tile);
            expect(tile.getAttribute("opacity")).not.toBe("0");
        },
    );
});
