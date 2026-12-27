import { afterEach, describe, expect, test } from "@jest/globals";

import WorldMap from "src/chart/widgets/world-map.js";
import { targetMaker } from "../../support/make-target.js";

afterEach(() => {
    document.body.innerHTML = "";
});

const FAKE_GEO = {
    type: "FeatureCollection",
    features: [
        {
            type: "Feature",
            properties: { iso_a2: "DE", name: "Germany" },
            geometry: {
                type: "Polygon",
                coordinates: [
                    [
                        [0, 0],
                        [1, 0],
                        [1, 1],
                        [0, 0],
                    ],
                ],
            },
        },
        {
            type: "Feature",
            properties: { iso_a2: "FR", name: "France" },
            geometry: {
                type: "Polygon",
                coordinates: [
                    [
                        [2, 2],
                        [3, 2],
                        [3, 3],
                        [2, 2],
                    ],
                ],
            },
        },
    ],
};

const makeTarget = targetMaker("m", { width: 640, height: 320 });

describe("WorldMap — construction", () => {
    test("throws when options.geojson is missing", () => {
        makeTarget();
        expect(() => new WorldMap("#m", {})).toThrow(/geojson/i);
    });

    test("throws when options.geojson is null", () => {
        makeTarget();
        expect(() => new WorldMap("#m", { geojson: null })).toThrow(/geojson/i);
    });

    test("throws when options.geojson is not a FeatureCollection", () => {
        makeTarget();
        expect(() => new WorldMap("#m", { geojson: { type: "Bogus" } })).toThrow(
            /FeatureCollection/,
        );
    });
});

describe("WorldMap — empty + null states", () => {
    // For the map widget the geometry IS the primary signal — readers
    // expect to see the world even when no records landed on it. So
    // draw([]) / draw(null) keep rendering the full geojson, every
    // feature falling back to `emptyFill` (data-count='0') the same
    // way an unmatched feature in a non-empty dataset does.
    test("draw([]) renders the full geojson with zero counts", () => {
        makeTarget();
        new WorldMap("#m", { geojson: FAKE_GEO }).draw([]);
        const paths = document.querySelectorAll("#m svg path.msc-world-map-region");
        expect(paths).toHaveLength(2);
        for (const p of paths) {
            expect(p.getAttribute("data-count")).toBe("0");
        }
        expect(document.querySelector("#m > .chart-empty-state")).toBeNull();
    });

    test("draw(null) renders the full geojson without crashing", () => {
        makeTarget();
        new WorldMap("#m", { geojson: FAKE_GEO }).draw(null);
        const paths = document.querySelectorAll("#m svg path.msc-world-map-region");
        expect(paths).toHaveLength(2);
        for (const p of paths) {
            expect(p.getAttribute("data-count")).toBe("0");
        }
    });

    test("custom emptyMessage is accepted but unused (geometry renders instead)", () => {
        makeTarget();
        new WorldMap("#m", { geojson: FAKE_GEO, emptyMessage: "kein Wert" }).draw([]);
        // No placeholder is emitted — geometry renders with zero counts.
        expect(document.querySelector("#m > .chart-empty-state")).toBeNull();
        expect(document.querySelector("#m svg")).not.toBeNull();
    });
});

describe("WorldMap — scale legend", () => {
    test("samples the actual scale, including a domain endpoint without a rendered polygon", () => {
        const target = makeTarget();
        const widget = new WorldMap(target, {
            geojson: FAKE_GEO,
            accent: "#214c90",
            legendLabel: "Records",
        });
        widget.draw([
            { code: "DE", count: 2 },
            { code: "FR", count: 6 },
            { code: "MC", count: 10 },
        ]);

        const legend = target.querySelector(".msc-world-map-legend");
        const swatches = legend.querySelectorAll("span");
        const [de, fr] = target.querySelectorAll("path");
        const fills = [de.style.fill, fr.style.fill];

        expect(legend.textContent).toBe("Records: 2–10");
        expect(swatches[0].style.backgroundColor).toBe(fills[0]);
        expect(swatches[2].style.backgroundColor).toBe(fills[1]);
        expect(fills[0]).not.toBe(fills[1]);

        widget.draw([
            { code: "DE", count: 2 },
            { code: "FR", count: 10 },
        ]);
        expect(target.querySelectorAll(".msc-world-map-legend")).toHaveLength(1);
        expect(target.querySelector("path[data-iso='FR']").style.fill).toBe(
            swatches[4].style.backgroundColor,
        );

        widget.draw([{ code: "MC", count: 10 }]);
        expect(target.querySelector(".msc-world-map-legend")).toBeNull();
    });

    test("stacks map and legend in one root of its own, within the configured height", () => {
        const target = makeTarget();
        const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight");
        Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
            configurable: true,
            get() {
                return this.classList.contains("msc-world-map-legend") ? 40 : 0;
            },
        });

        try {
            const widget = new WorldMap(target, {
                geojson: FAKE_GEO,
                legendLabel: "Records",
                height: 300,
            });
            widget.draw([{ code: "DE", count: 5 }]);
            widget.draw([{ code: "DE", count: 5 }]);
        } finally {
            if (original === undefined) {
                Reflect.deleteProperty(HTMLElement.prototype, "offsetHeight");
            } else {
                Object.defineProperty(HTMLElement.prototype, "offsetHeight", original);
            }
        }

        expect(target.children).toHaveLength(1);
        const frame = target.firstElementChild;
        expect(frame.classList.contains("msc-world-map-frame")).toBe(true);
        expect(Array.from(frame.children, (child) => child.getAttribute("class"))).toEqual([
            "msc-world-map",
            "msc-world-map-legend",
        ]);
        expect(frame.firstElementChild.getAttribute("height")).toBe("260");
    });

    test("removes the legend root when the next draw colours no country", () => {
        const target = makeTarget();
        const widget = new WorldMap(target, { geojson: FAKE_GEO, legendLabel: "Records" });
        widget.draw([{ code: "DE", count: 5 }]);
        widget.draw([]);

        expect(Array.from(target.children, (child) => child.getAttribute("class"))).toEqual([
            "msc-world-map",
        ]);
    });

    test("trims the caption, formats the endpoints and places the swatches on the scale", () => {
        const target = makeTarget();
        const widget = new WorldMap(target, {
            geojson: FAKE_GEO,
            legendLabel: "  Records  ",
        });
        widget.draw([
            { code: "DE", count: 2000 },
            { code: "FR", count: 4000 },
            { code: "MC", count: 10000 },
            { code: "AD", count: 8000 },
        ]);

        const legend = target.querySelector(".msc-world-map-legend");
        expect(legend.firstElementChild.textContent).toBe(
            `Records: ${(2000).toLocaleString()}–${(10000).toLocaleString()}`,
        );

        const bar = legend.lastElementChild;
        expect(bar.getAttribute("aria-hidden")).toBe("true");
        const swatches = Array.from(bar.children, (swatch) => swatch.style.backgroundColor);
        const fill = (iso) => target.querySelector(`path[data-iso='${iso}']`).style.fill;
        // 4000 lies a quarter of the way from 2000 to 10000.
        expect(swatches[1]).toBe(fill("FR"));

        widget.draw([
            { code: "DE", count: 6000 },
            { code: "FR", count: 8000 },
            { code: "MC", count: 2000 },
            { code: "AD", count: 10000 },
        ]);
        const redrawn = Array.from(
            target.querySelectorAll(".msc-world-map-legend span"),
            (swatch) => swatch.style.backgroundColor,
        );
        expect(redrawn[2]).toBe(fill("DE"));
        expect(redrawn[3]).toBe(fill("FR"));
    });

    test.each([
        ["blank", "   "],
        ["not a string", 7],
    ])("renders no legend when legendLabel is %s", (_, legendLabel) => {
        const target = makeTarget();
        const widget = new WorldMap(target, { geojson: FAKE_GEO, legendLabel });
        widget.draw([{ code: "DE", count: 5 }]);

        expect(widget.legendLabel).toBe("");
        expect(target.querySelector(".msc-world-map-legend")).toBeNull();
    });

    test("legendLabel assigned after construction applies on the next draw", () => {
        const target = makeTarget();
        const widget = new WorldMap(target, { geojson: FAKE_GEO });
        widget.legendLabel = " Records ";
        widget.draw([{ code: "DE", count: 5 }]);

        expect(widget.legendLabel).toBe("Records");
        expect(target.querySelector(".msc-world-map-legend")).not.toBeNull();
    });

    test("keeps the existing rendering unchanged unless a legend is requested", () => {
        const target = makeTarget();
        const sibling = document.createElement("div");
        target.append(sibling);
        new WorldMap(target, { geojson: FAKE_GEO }).draw([{ code: "DE", count: 5 }]);

        expect(target.querySelector(".msc-world-map-legend")).toBeNull();
        expect(target.querySelector(".msc-world-map-frame")).toBeNull();
        expect(target.lastElementChild).toBe(target.querySelector(":scope > svg.msc-world-map"));
        expect(target.firstElementChild).toBe(sibling);
        expect(target.lastElementChild.getAttribute("style")).toBe(
            "max-width: 100%; height: auto;",
        );
    });

    test("states the scale endpoints of a draw with equal counts", () => {
        const target = makeTarget();
        const widget = new WorldMap(target, { geojson: FAKE_GEO, legendLabel: "Records" });
        widget.draw([{ code: "DE", count: 5 }]);

        const legend = target.querySelector(".msc-world-map-legend");
        const swatches = Array.from(
            legend.querySelectorAll("span"),
            (swatch) => swatch.style.backgroundColor,
        );
        expect(legend.firstElementChild.textContent).toBe("Records: 0–5");
        expect(swatches[0]).not.toBe(swatches[4]);
        expect(swatches[4]).toBe(target.querySelector("path[data-iso='DE']").style.fill);
    });
});

describe("WorldMap — choropleth rendering", () => {
    test("renders one <path.msc-world-map-region> per geojson feature", () => {
        makeTarget();
        new WorldMap("#m", { geojson: FAKE_GEO }).draw([
            { code: "DE", label: "Germany", count: 5 },
        ]);
        expect(document.querySelectorAll("#m svg path.msc-world-map-region")).toHaveLength(2);
    });

    test("matches rows to features by iso_a2 case-insensitively", () => {
        makeTarget();
        new WorldMap("#m", { geojson: FAKE_GEO }).draw([
            { code: "de", label: "Germany", count: 5 },
            { code: "FR", label: "France", count: 2 },
        ]);
        const counts = Array.from(
            document.querySelectorAll("#m svg path.msc-world-map-region"),
        ).map((p) => p.getAttribute("data-count"));
        expect(counts).toEqual(["5", "2"]);
    });

    test("feature without data carries data-count='0'", () => {
        makeTarget();
        new WorldMap("#m", { geojson: FAKE_GEO }).draw([
            { code: "DE", label: "Germany", count: 5 },
        ]);
        const fr = Array.from(document.querySelectorAll("#m svg path.msc-world-map-region")).find(
            (p) => p.getAttribute("data-iso") === "FR",
        );
        expect(fr.getAttribute("data-count")).toBe("0");
    });

    test("each feature carries data-iso with uppercase iso_a2", () => {
        makeTarget();
        new WorldMap("#m", { geojson: FAKE_GEO }).draw([
            { code: "de", label: "Germany", count: 5 },
        ]);
        const isos = Array.from(document.querySelectorAll("#m svg path.msc-world-map-region")).map(
            (p) => p.getAttribute("data-iso"),
        );
        expect(isos.sort()).toEqual(["DE", "FR"]);
    });

    test("no native <title> child on region paths (tooltip handled by chart-lib overlay)", () => {
        makeTarget();
        new WorldMap("#m", { geojson: FAKE_GEO }).draw([
            { code: "DE", label: "Germany", count: 5 },
        ]);
        expect(document.querySelectorAll("#m svg path.msc-world-map-region title")).toHaveLength(0);
    });

    test("svg has viewBox sized to target", () => {
        makeTarget("m", { width: 800, height: 400 });
        new WorldMap("#m", { geojson: FAKE_GEO }).draw([
            { code: "DE", label: "Germany", count: 1 },
        ]);
        const svg = document.querySelector("#m svg");
        expect(svg.getAttribute("viewBox")).toBe("0 0 800 400");
    });

    test("redraw replaces prior svg, does not stack", () => {
        makeTarget();
        const w = new WorldMap("#m", { geojson: FAKE_GEO });
        w.draw([{ code: "DE", label: "Germany", count: 5 }]);
        w.draw([{ code: "FR", label: "France", count: 9 }]);
        expect(document.querySelectorAll("#m svg")).toHaveLength(1);
    });

    test("redraw from data → empty keeps the svg and resets every data-count to 0", () => {
        makeTarget();
        const w = new WorldMap("#m", { geojson: FAKE_GEO });
        w.draw([{ code: "DE", label: "Germany", count: 5 }]);
        w.draw([]);
        expect(document.querySelector("#m svg")).not.toBeNull();
        expect(document.querySelector("#m > .chart-empty-state")).toBeNull();
        const paths = document.querySelectorAll("#m svg path.msc-world-map-region");
        for (const p of paths) {
            expect(p.getAttribute("data-count")).toBe("0");
        }
    });

    test("redraw from empty → data replaces zero-count svg with the data-bound svg", () => {
        makeTarget();
        const w = new WorldMap("#m", { geojson: FAKE_GEO });
        w.draw([]);
        w.draw([{ code: "DE", label: "Germany", count: 5 }]);
        expect(document.querySelectorAll("#m > .chart-empty-state")).toHaveLength(0);
        expect(document.querySelectorAll("#m svg")).toHaveLength(1);
        const de = Array.from(document.querySelectorAll("#m svg path.msc-world-map-region")).find(
            (p) => p.getAttribute("data-iso") === "DE",
        );
        expect(de.getAttribute("data-count")).toBe("5");
    });
});

describe("WorldMap — data sanitization", () => {
    test("rows with non-string code are skipped", () => {
        makeTarget();
        new WorldMap("#m", { geojson: FAKE_GEO }).draw([
            { code: 42, label: "X", count: 1 },
            { code: "DE", label: "Germany", count: 5 },
        ]);
        const byIso = Array.from(
            document.querySelectorAll("#m svg path.msc-world-map-region"),
        ).reduce((acc, p) => {
            acc[p.getAttribute("data-iso")] = p.getAttribute("data-count");
            return acc;
        }, {});
        expect(byIso.DE).toBe("5");
        // The non-string-code row carried count 1 but must be dropped entirely,
        // so no feature picks it up — every other feature stays at 0.
        expect(byIso.FR).toBe("0");
    });

    test("rows with non-finite count are coerced to 0", () => {
        makeTarget();
        new WorldMap("#m", { geojson: FAKE_GEO }).draw([
            { code: "DE", label: "Germany", count: Number.NaN },
        ]);
        const de = Array.from(document.querySelectorAll("#m svg path.msc-world-map-region")).find(
            (p) => p.getAttribute("data-iso") === "DE",
        );
        expect(de.getAttribute("data-count")).toBe("0");
    });

    test("null entries in data array are skipped (no crash)", () => {
        makeTarget();
        new WorldMap("#m", { geojson: FAKE_GEO }).draw([
            null,
            { code: "DE", label: "Germany", count: 5 },
        ]);
        expect(document.querySelectorAll("#m svg path.msc-world-map-region")).toHaveLength(2);
    });

    test("code with surrounding whitespace still matches feature", () => {
        makeTarget();
        new WorldMap("#m", { geojson: FAKE_GEO }).draw([
            { code: "  DE  ", label: "Germany", count: 42 },
        ]);
        const de = Array.from(document.querySelectorAll("#m svg path.msc-world-map-region")).find(
            (p) => p.getAttribute("data-iso") === "DE",
        );
        expect(de.getAttribute("data-count")).toBe("42");
    });
});

describe("WorldMap — defensive against malformed geojson", () => {
    test("null features in geojson.features are filtered, draw does not crash", () => {
        makeTarget();
        const geo = {
            type: "FeatureCollection",
            features: [null, FAKE_GEO.features[0], undefined, FAKE_GEO.features[1]],
        };
        new WorldMap("#m", { geojson: geo }).draw([{ code: "DE", label: "Germany", count: 5 }]);
        expect(document.querySelectorAll("#m svg path.msc-world-map-region")).toHaveLength(2);
    });

    test("feature with non-string iso_a2 (numeric -99) does not crash", () => {
        makeTarget();
        const geo = {
            type: "FeatureCollection",
            features: [
                {
                    type: "Feature",
                    properties: { iso_a2: -99, name: "Disputed" },
                    geometry: {
                        type: "Polygon",
                        coordinates: [
                            [
                                [0, 0],
                                [1, 0],
                                [1, 1],
                                [0, 0],
                            ],
                        ],
                    },
                },
            ],
        };
        new WorldMap("#m", { geojson: geo }).draw([{ code: "DE", label: "Germany", count: 5 }]);
        const path = document.querySelector("#m svg path.msc-world-map-region");
        expect(path).not.toBeNull();
        expect(path.getAttribute("data-iso")).toBe("-99");
    });

    test("feature with null properties does not crash", () => {
        makeTarget();
        const geo = {
            type: "FeatureCollection",
            features: [
                {
                    type: "Feature",
                    properties: null,
                    geometry: {
                        type: "Polygon",
                        coordinates: [
                            [
                                [0, 0],
                                [1, 0],
                                [1, 1],
                                [0, 0],
                            ],
                        ],
                    },
                },
            ],
        };
        new WorldMap("#m", { geojson: geo }).draw([{ code: "DE", label: "Germany", count: 5 }]);
        expect(
            document.querySelector("#m svg path.msc-world-map-region").getAttribute("data-iso"),
        ).toBe("");
    });
});

describe("WorldMap — projection validation", () => {
    test("throws on projection without fitSize", () => {
        makeTarget();
        expect(() => new WorldMap("#m", { geojson: FAKE_GEO, projection: {} })).toThrow(/fitSize/);
    });

    test("throws on projection as plain function (no fitSize)", () => {
        makeTarget();
        expect(() => new WorldMap("#m", { geojson: FAKE_GEO, projection: () => {} })).toThrow(
            /fitSize/,
        );
    });

    test("accepts a valid d3-geo-style projection", () => {
        makeTarget();
        const fakeProjection = { fitSize: () => fakeProjection };
        expect(
            () => new WorldMap("#m", { geojson: FAKE_GEO, projection: fakeProjection }),
        ).not.toThrow();
    });
});

describe("WorldMap — region colours", () => {
    const regionFill = (iso) =>
        /** @type {HTMLElement} */ (
            document.querySelector(`#m path.msc-world-map-region[data-iso="${iso}"]`)
        ).style.fill;

    test("without an accent the regions with data take the blues palette", () => {
        makeTarget();
        new WorldMap("#m", { geojson: FAKE_GEO }).draw([
            { code: "DE", count: 4 },
            { code: "FR", count: 1 },
        ]);

        // The lowest count sits at the pale end, the highest at the dark end.
        expect(regionFill("FR")).toBe("rgb(247, 251, 255)");
        expect(regionFill("DE")).toBe("rgb(8, 48, 107)");
    });

    test("with an accent the highest count takes the accent itself", () => {
        makeTarget();
        new WorldMap("#m", { geojson: FAKE_GEO, accent: "#336699" }).draw([
            { code: "DE", count: 4 },
            { code: "FR", count: 1 },
        ]);

        // The lowest count starts at a pale tint of the accent (15 % accent over white).
        expect(regionFill("DE")).toBe("rgb(51, 102, 153)");
        expect(regionFill("FR")).toBe("rgb(224, 232, 240)");
    });

    test("a single region with data spans the scale from zero to its own count", () => {
        // One count leaves the extent collapsed, so the scale is widened down to
        // zero and the lone region takes the dark end rather than the pale one.
        makeTarget();
        new WorldMap("#m", { geojson: FAKE_GEO }).draw([{ code: "DE", count: 4 }]);

        expect(regionFill("DE")).toBe("rgb(8, 48, 107)");
    });

    test("regions that all carry a zero count stay on the pale end of the scale", () => {
        // An all-zero extent collapses at zero, and the scale needs a nonzero
        // upper end to stay defined.
        makeTarget();
        new WorldMap("#m", { geojson: FAKE_GEO }).draw([
            { code: "DE", count: 0 },
            { code: "FR", count: 0 },
        ]);

        expect(regionFill("DE")).toBe("rgb(247, 251, 255)");
        expect(regionFill("FR")).toBe("rgb(247, 251, 255)");
    });

    test("a region without data keeps the neutral empty fill", () => {
        makeTarget();
        new WorldMap("#m", { geojson: FAKE_GEO }).draw([{ code: "DE", count: 2 }]);

        expect(regionFill("FR")).toBe("var(--chart-empty-fill, #eee)");
    });
});

describe("WorldMap — native get/set accessors", () => {
    test("getters read back the values passed via options", () => {
        makeTarget();
        const fakeProjection = { fitSize: () => fakeProjection };
        const w = new WorldMap("#m", {
            geojson: FAKE_GEO,
            projection: fakeProjection,
            accent: "#336699",
        });
        expect(w.geojson.type).toBe("FeatureCollection");
        expect(w.projection).toBe(fakeProjection);
        expect(w.accent).toBe("#336699");
    });

    test("optional options default to undefined / built-ins when omitted", () => {
        makeTarget();
        const w = new WorldMap("#m", { geojson: FAKE_GEO });
        expect(w.projection).toBeUndefined();
        expect(w.accent).toBeUndefined();
        expect(w.width).toBeUndefined();
        expect(w.height).toBeUndefined();
        expect(w.emptyMessage).toBe("No data available");
    });

    test("geojson getter exposes the filtered FeatureCollection", () => {
        makeTarget();
        const geo = {
            type: "FeatureCollection",
            features: [null, FAKE_GEO.features[0], undefined, FAKE_GEO.features[1]],
        };
        const w = new WorldMap("#m", { geojson: geo });
        expect(w.geojson.features).toHaveLength(2);
    });

    test("accent setter clears the override on an empty or non-string value", () => {
        makeTarget();
        const w = new WorldMap("#m", { geojson: FAKE_GEO, accent: "#abcdef" });
        w.accent = "";
        expect(w.accent).toBeUndefined();
        w.accent = /** @type {any} */ (123);
        expect(w.accent).toBeUndefined();
    });

    test("projection setter throws on a present value without fitSize", () => {
        makeTarget();
        const w = new WorldMap("#m", { geojson: FAKE_GEO });
        expect(() => {
            w.projection = /** @type {any} */ ({});
        }).toThrow(/fitSize/);
    });

    test("projection setter accepts undefined to clear the override", () => {
        makeTarget();
        const fakeProjection = { fitSize: () => fakeProjection };
        const w = new WorldMap("#m", { geojson: FAKE_GEO, projection: fakeProjection });
        w.projection = undefined;
        expect(w.projection).toBeUndefined();
    });

    test("geojson setter throws on an invalid FeatureCollection", () => {
        makeTarget();
        const w = new WorldMap("#m", { geojson: FAKE_GEO });
        expect(() => {
            w.geojson = /** @type {any} */ ({ type: "Bogus" });
        }).toThrow(/FeatureCollection/);
    });

    test("explicit width/height override the container size in the rendered svg", () => {
        makeTarget("m", { width: 640, height: 320 });
        new WorldMap("#m", { geojson: FAKE_GEO, width: 900, height: 450 }).draw([
            { code: "DE", label: "Germany", count: 1 },
        ]);
        const svg = document.querySelector("#m svg");
        expect(svg.getAttribute("viewBox")).toBe("0 0 900 450");
        expect(svg.getAttribute("width")).toBe("900");
        expect(svg.getAttribute("height")).toBe("450");
    });

    test("draw falls back to the container size when width/height are unset", () => {
        makeTarget("m", { width: 700, height: 360 });
        new WorldMap("#m", { geojson: FAKE_GEO }).draw([
            { code: "DE", label: "Germany", count: 1 },
        ]);
        const svg = document.querySelector("#m svg");
        expect(svg.getAttribute("viewBox")).toBe("0 0 700 360");
    });
});

describe("WorldMap — detached host fallback", () => {
    test("a host that measures zero renders at the widget's own default size", () => {
        // With nothing measured, the site-specific fallback constant is what remains.
        const el = makeTarget("m", { width: 0, height: 0 });
        new WorldMap(el, { geojson: FAKE_GEO }).draw([]);
        expect(el.querySelector("svg").getAttribute("viewBox")).toBe("0 0 640 320");
    });
});

describe("WorldMap — the name of a country", () => {
    const NAMED = { iso_a2: "DE", name: "Germany" };

    test.each([
        [{ code: "DE", count: 5 }, NAMED, "Germany"],
        [{ code: "DE", count: 5, label: "Deutschland" }, NAMED, "Deutschland"],
        [{ code: "DE", count: 5 }, { iso_a2: "DE" }, "DE"],
    ])("the label for screen readers and the tooltip agree, case %#", (row, properties, name) => {
        makeTarget("m");
        const geojson = {
            type: "FeatureCollection",
            features: [{ ...FAKE_GEO.features[0], properties }],
        };
        new WorldMap("#m", { geojson }).draw([row]);
        const mark = document.querySelector('#m [tabindex="0"]');
        mark.focus();

        expect(mark.getAttribute("aria-label")).toBe(`${name}: 5`);
        expect(document.querySelector(".msc-chart-tooltip").textContent).toBe(`${name}5`);
    });
});
