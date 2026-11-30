import { afterEach, describe, expect, jest, test } from "@jest/globals";
import ChartExport from "src/chart/svg/chart-export";

describe("ChartExport", () => {
    // Runs after a test that timed out as well, which a `finally` in the test does not.
    afterEach(() => {
        jest.restoreAllMocks();
    });

    test("triggerDownload sends a click to a real anchor that points at the file", () => {
        // jsdom cannot navigate, so the click is intercepted on the anchor itself.
        const clicked = [];
        jest.spyOn(HTMLAnchorElement.prototype, "dispatchEvent").mockImplementation(
            function (event) {
                clicked.push({ anchor: this, event });

                return true;
            },
        );

        new ChartExport().triggerDownload("data:image/png", "chart.png");

        expect(clicked).toHaveLength(1);
        expect(clicked[0].event.type).toBe("click");
        expect(clicked[0].anchor.getAttribute("download")).toBe("chart.png");
        expect(clicked[0].anchor.getAttribute("href")).toBe("data:image/png");
        expect(clicked[0].anchor.getAttribute("target")).toBe("_blank");
    });

    describe("inlineImages", () => {
        const SVG_NS = "http://www.w3.org/2000/svg";
        const XLINK_NS = "http://www.w3.org/1999/xlink";

        const originalFetch = globalThis.fetch;

        afterEach(() => {
            globalThis.fetch = originalFetch;
        });

        /**
         * Builds an SVG root holding one <image> per given attribute set.
         *
         * @param {Array<Record<string, string>>} attributeSets
         */
        const buildSvg = (attributeSets) => {
            const svg = document.createElementNS(SVG_NS, "svg");

            for (const attributes of attributeSets) {
                const image = document.createElementNS(SVG_NS, "image");

                for (const [name, value] of Object.entries(attributes)) {
                    image.setAttribute(name, value);
                }

                svg.appendChild(image);
            }

            return svg;
        };

        const okResponse = () => ({
            ok: true,
            blob: () => Promise.resolve(new Blob(["pixel"], { type: "image/png" })),
        });

        test("replaces a reachable image href by a base64 data URI", async () => {
            globalThis.fetch = jest.fn(() => Promise.resolve(okResponse()));
            const svg = buildSvg([{ href: "https://example.test/a.png" }]);

            const result = await new ChartExport().inlineImages(svg);

            expect(result).toBe(svg);
            expect(globalThis.fetch).toHaveBeenCalledWith("https://example.test/a.png");
            expect(svg.querySelector("image").getAttribute("href")).toBe(
                `data:image/png;base64,${btoa("pixel")}`,
            );
        });

        test("removes the href of an image whose fetch fails", async () => {
            globalThis.fetch = jest.fn(() => Promise.reject(new Error("network")));
            const svg = buildSvg([{ href: "https://example.test/a.png" }]);

            await new ChartExport().inlineImages(svg);

            expect(svg.querySelector("image").hasAttribute("href")).toBe(false);
        });

        test("removes the href of an image answered with an error status", async () => {
            globalThis.fetch = jest.fn(() =>
                Promise.resolve({ ...okResponse(), ok: false, status: 404 }),
            );
            const svg = buildSvg([{ href: "https://example.test/missing.png" }]);

            await new ChartExport().inlineImages(svg);

            expect(svg.querySelector("image").hasAttribute("href")).toBe(false);
        });

        // A browser reports a failed read through `error` and then through `loadend`.
        test("removes the href of an image whose file cannot be read", async () => {
            globalThis.fetch = jest.fn(() => Promise.resolve(okResponse()));
            jest.spyOn(FileReader.prototype, "readAsDataURL").mockImplementation(function () {
                this.onerror?.(new ProgressEvent("error"));
                this.onloadend?.(new ProgressEvent("loadend"));
            });
            const svg = buildSvg([{ href: "https://example.test/a.png" }]);

            await new ChartExport().inlineImages(svg);

            expect(svg.querySelector("image").hasAttribute("href")).toBe(false);
        });

        // An image may name its file in the legacy XLink attribute, alone or beside `href`.
        test.each([
            [
                "cannot be fetched",
                () => {
                    globalThis.fetch = jest.fn(() => Promise.reject(new Error("network")));
                },
            ],
            [
                "cannot be read",
                () => {
                    globalThis.fetch = jest.fn(() => Promise.resolve(okResponse()));
                    jest.spyOn(FileReader.prototype, "readAsDataURL").mockImplementation(
                        function () {
                            this.onerror?.(new ProgressEvent("error"));
                        },
                    );
                },
            ],
        ])("leaves no reference on an image whose file %s", async (_name, arrange) => {
            arrange();
            const svg = buildSvg([{}, { href: "https://example.test/b.png" }]);

            for (const image of svg.querySelectorAll("image")) {
                image.setAttributeNS(XLINK_NS, "xlink:href", "https://example.test/legacy.png");
            }

            await new ChartExport().inlineImages(svg);

            for (const image of svg.querySelectorAll("image")) {
                expect(image.hasAttribute("href")).toBe(false);
                expect(image.hasAttributeNS(XLINK_NS, "href")).toBe(false);
            }
        });

        test("keeps the other images when one of them fails", async () => {
            globalThis.fetch = jest.fn((url) =>
                url.endsWith("bad.png")
                    ? Promise.reject(new Error("network"))
                    : Promise.resolve(okResponse()),
            );
            const svg = buildSvg([
                { href: "https://example.test/bad.png" },
                { href: "https://example.test/good.png" },
            ]);

            await new ChartExport().inlineImages(svg);

            const [bad, good] = svg.querySelectorAll("image");

            expect(bad.hasAttribute("href")).toBe(false);
            expect(good.getAttribute("href")).toMatch(/^data:image\/png;base64,/);
        });

        test("leaves an image that already holds a data URI untouched", async () => {
            globalThis.fetch = jest.fn();
            const svg = buildSvg([{ href: "data:image/png;base64,AAAA" }]);

            await new ChartExport().inlineImages(svg);

            expect(globalThis.fetch).not.toHaveBeenCalled();
            expect(svg.querySelector("image").getAttribute("href")).toBe(
                "data:image/png;base64,AAAA",
            );
        });

        test("skips an image without any href", async () => {
            globalThis.fetch = jest.fn();
            const svg = buildSvg([{}]);

            await new ChartExport().inlineImages(svg);

            expect(globalThis.fetch).not.toHaveBeenCalled();
            expect(svg.querySelector("image").hasAttribute("href")).toBe(false);
        });

        test("reads the legacy xlink href when no plain href is set", async () => {
            globalThis.fetch = jest.fn(() => Promise.resolve(okResponse()));
            const svg = buildSvg([{}]);
            svg.querySelector("image").setAttributeNS(
                XLINK_NS,
                "xlink:href",
                "https://example.test/legacy.png",
            );

            await new ChartExport().inlineImages(svg);

            expect(globalThis.fetch).toHaveBeenCalledWith("https://example.test/legacy.png");
            expect(svg.querySelector("image").getAttribute("href")).toMatch(
                /^data:image\/png;base64,/,
            );
            expect(svg.querySelector("image").hasAttributeNS(XLINK_NS, "href")).toBe(false);
        });
    });
});
