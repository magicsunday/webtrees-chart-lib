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
    const legendSteps = (target) =>
        Array.from(target.querySelectorAll(".msc-world-map-legend-step"), (step) => [
            step.textContent,
            step.firstElementChild.style.backgroundColor,
        ]);
    const fill = (target, iso) => target.querySelector(`path[data-iso='${iso}']`).style.fill;

    test("names each step up to the highest count with the color of its regions", () => {
        const target = makeTarget();
        const widget = new WorldMap(target, {
            geojson: FAKE_GEO,
            accent: "#336699",
            legendLabel: "Records",
        });
        // Monaco has no region on this map, its count still decides on the last step.
        widget.draw([
            { code: "DE", count: 2 },
            { code: "FR", count: 60 },
            { code: "MC", count: 100 },
        ]);

        const steps = legendSteps(target);
        expect(target.querySelector(".msc-world-map-legend").firstElementChild.textContent).toBe(
            "Records",
        );
        expect(steps.map(([text]) => text)).toEqual(["1–9", "10–99", "100–999"]);
        expect(steps.map(([, color]) => color)).toEqual([
            fill(target, "DE"),
            fill(target, "FR"),
            "rgb(109, 145, 182)",
        ]);

        widget.draw([
            { code: "DE", count: 1000 },
            { code: "FR", count: 9 },
        ]);
        expect(target.querySelectorAll(".msc-world-map-legend")).toHaveLength(1);
        expect(legendSteps(target).map(([text]) => text)).toEqual([
            "1–9",
            "10–99",
            "100–999",
            `≥ ${(1000).toLocaleString("en")}`,
        ]);
        expect(legendSteps(target)[3][1]).toBe(fill(target, "DE"));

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

    test.each([
        ["not a number", Number.NaN],
        ["infinite", Number.POSITIVE_INFINITY],
        ["zero", 0],
        ["negative", -3],
    ])("a row whose count is %s is treated like a missing row", (_, count) => {
        makeTarget();
        new WorldMap("#m", { geojson: FAKE_GEO, legendLabel: "Records" }).draw([
            { code: "DE", label: "Germany", count },
        ]);
        const de = document.querySelector("#m path[data-iso='DE']");

        expect(de.getAttribute("data-count")).toBe("0");
        expect(de.style.fill).toBe("var(--chart-empty-fill, #eee)");
        expect(document.querySelector("#m .msc-world-map-legend")).toBeNull();
        expect(document.querySelector('#m [tabindex="0"]')).toBeNull();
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

    test.each([
        [0.5, 0],
        [1, 0],
        [9, 0],
        [10, 1],
        [99, 1],
        [100, 2],
        [999, 2],
        [1000, 3],
        [250000, 3],
    ])("a count of %s takes the color of step %s", (count, step) => {
        // From a pale tint of the accent (15 % accent over white) to the accent.
        const colors = [
            "rgb(224, 232, 240)",
            "rgb(166, 189, 211)",
            "rgb(109, 145, 182)",
            "rgb(51, 102, 153)",
        ];
        makeTarget();
        new WorldMap("#m", { geojson: FAKE_GEO, accent: "#336699" }).draw([{ code: "DE", count }]);

        expect(regionFill("DE")).toBe(colors[step]);
    });

    test("without an accent the steps take the blues palette", () => {
        makeTarget();
        new WorldMap("#m", { geojson: FAKE_GEO }).draw([
            { code: "DE", count: 1000 },
            { code: "FR", count: 1 },
        ]);

        expect(regionFill("FR")).toBe("rgb(207, 225, 242)");
        expect(regionFill("DE")).toBe("rgb(10, 74, 144)");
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

describe("WorldMap — countries too small for the map", () => {
    const geojson = {
        type: "FeatureCollection",
        features: [
            ...FAKE_GEO.features,
            {
                type: "Feature",
                properties: { iso_a2: "MC", name: "Monaco" },
                geometry: { type: "Point", coordinates: [2, 1] },
            },
            {
                type: "Feature",
                properties: { iso_a2: "VA", name: "Vatican City" },
                geometry: { type: "Point", coordinates: [1, 2] },
            },
        ],
    };

    test("a point with a row is a small circle in the color of its step, one without a row is left out", () => {
        const target = makeTarget();
        new WorldMap(target, { geojson, legendLabel: "Records" }).draw([
            { code: "MC", count: 20 },
            { code: "FR", count: 30 },
        ]);
        const monaco = target.querySelector("path[data-iso='MC']");

        expect(monaco.getAttribute("d")).toMatch(/m0,3a3,3 0 1,1 0,-6a3,3 0 1,1 0,6z$/);
        expect(monaco.style.fill).toBe(target.querySelector("path[data-iso='FR']").style.fill);
        expect(monaco.getAttribute("aria-label")).toBe("Monaco: 20");
        expect(target.querySelector("path[data-iso='VA']")).toBeNull();
        expect(target.querySelector("path[data-iso='DE']")).not.toBeNull();
    });

    test("a feature without a geometry does not stop the map", () => {
        const target = makeTarget();
        const withoutPlace = { ...FAKE_GEO.features[0], geometry: null };
        new WorldMap(target, {
            geojson: { type: "FeatureCollection", features: [withoutPlace, FAKE_GEO.features[1]] },
        }).draw([{ code: "FR", count: 1 }]);

        expect(target.querySelector("path[data-iso='FR']").getAttribute("d")).not.toBeNull();
    });

    test("a point alone brings the legend", () => {
        const target = makeTarget();
        new WorldMap(target, { geojson, legendLabel: "Records" }).draw([{ code: "MC", count: 1 }]);

        expect(target.querySelector(".msc-world-map-legend").textContent).toBe("Records1–9");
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

    test("the tooltip text of a row replaces its number", () => {
        makeTarget("m");
        new WorldMap("#m", { geojson: FAKE_GEO }).draw([
            { code: "DE", count: 5, tooltip: "5 people (12.5 %)" },
        ]);
        const mark = document.querySelector('#m [tabindex="0"]');
        mark.focus();

        expect(mark.getAttribute("aria-label")).toBe("Germany: 5 people (12.5 %)");
        expect(document.querySelector(".msc-chart-tooltip").textContent).toBe(
            "Germany5 people (12.5 %)",
        );
    });
});
