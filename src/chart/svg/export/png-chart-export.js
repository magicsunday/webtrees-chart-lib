/**
 * This file is part of the package magicsunday/webtrees-chart-lib.
 *
 * For the full copyright and license information, please read the
 * LICENSE file distributed with this source code.
 */

import ChartExport from "../chart-export.js";

/**
 * Smallest canvas the PNG export renders, in pixels: A3 at 300 DPI. The floor is
 * a print-quality choice, so even a small chart is exported large enough to be
 * printed. It also makes every export cost the memory and file size of that
 * canvas.
 *
 * @type {readonly [number, number]}
 */
const MINIMUM_SIZE = [4960, 3508];

/**
 * Exports the fan chart as a PNG image. Clones the SVG, inlines all external
 * images as base64, copies computed styles for text/path elements, sizes the
 * canvas to at least the minimum size (A3 at 300 DPI), and triggers a download.
 *
 * @author  Rico Sonntag <mail@ricosonntag.de>
 * @license https://opensource.org/licenses/GPL-3.0 GNU General Public License v3.0
 * @link    https://github.com/magicsunday/webtrees-chart-lib/
 */
export default class PngChartExport extends ChartExport {
    /**
     * Recursively copies computed styles from source to destination for the
     * container element types listed (svg, g, text, textPath). Leaf elements
     * have every computed style property copied individually. Necessary because
     * the cloned SVG rendered to a canvas has no stylesheet access.
     *
     * @param {Element} sourceNode      The original live SVG element
     * @param {Element} destinationNode The corresponding node in the clone
     *
     * @private
     */
    copyStylesInline(sourceNode, destinationNode) {
        const containerElements = ["svg", "g", "text", "textPath"];

        for (let i = 0; i < destinationNode.children.length; ++i) {
            const element = /** @type {SVGElement} */ (destinationNode.children[i]);

            if (containerElements.indexOf(element.tagName) !== -1) {
                this.copyStylesInline(/** @type {Element} */ (sourceNode.children[i]), element);
                continue;
            }

            // The clone mirrors the source, so index i exists on both sides.
            const computedStyle = window.getComputedStyle(
                /** @type {Element} */ (sourceNode.children[i]),
            );

            for (let j = 0; j < computedStyle.length; ++j) {
                const property = /** @type {string} */ (computedStyle[j]);

                element.style.setProperty(property, computedStyle.getPropertyValue(property));
            }
        }
    }

    /**
     * Computes a viewBox that wraps the SVG's bounding box with 50 px padding
     * on each side. Used to set the exported image dimensions.
     *
     * @param {SVGGraphicsElement} svg The live SVG element (not the clone)
     *
     * @return {number[]} [x, y, width, height]
     *
     * @private
     */
    calculateViewBox(svg) {
        const boundingBox = svg.getBBox();
        const padding = 50;

        return [
            boundingBox.x - padding,
            boundingBox.y - padding,
            boundingBox.width + padding * 2,
            boundingBox.height + padding * 2,
        ];
    }

    /**
     * Creates and returns an off-screen canvas element sized to the given
     * dimensions.
     *
     * @param {number} width  Canvas width in pixels
     * @param {number} height Canvas height in pixels
     *
     * @return {HTMLCanvasElement}
     *
     * @private
     */
    createCanvas(width, height) {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;

        return canvas;
    }

    /**
     * Serializes the SVG to a Blob, renders it onto a canvas with a white
     * background, and resolves with the resulting PNG data URL (using the
     * octet-stream MIME type to force a download in all browsers). The image is
     * loaded from an object URL of the blob, and from a data URL when that is
     * refused, because a Content-Security-Policy may allow only one of the two.
     *
     * @param {SVGGraphicsElement} svg    The SVG element to render (typically a clone)
     * @param {number}             width  Canvas width in pixels
     * @param {number}             height Canvas height in pixels
     *
     * @return {Promise<string>} Resolves to a PNG data URL
     *
     * @private
     */
    convertToDataUrl(svg, width, height) {
        const data = new XMLSerializer().serializeToString(svg);
        const svgBlob = new Blob([data], { type: "image/svg+xml;charset=utf-8" });
        const url = URL.createObjectURL(svgBlob);

        return this.loadImage(url)
            .catch(() => this.readAsDataUrl(svgBlob).then((source) => this.loadImage(source)))
            .then((img) => {
                const canvas = this.createCanvas(width, height);
                // A fresh canvas always yields a 2D context.
                const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext("2d"));

                ctx.fillStyle = "rgb(255,255,255)";
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                ctx.drawImage(img, 0, 0);

                return canvas.toDataURL("image/png").replace("image/png", "image/octet-stream");
            })
            .finally(() => URL.revokeObjectURL(url));
    }

    /**
     * Loads an image from the given source.
     *
     * @param {string} source The URL of the image
     *
     * @return {Promise<HTMLImageElement>} Resolves to the loaded image
     *
     * @private
     */
    loadImage(source) {
        return new Promise((resolve, reject) => {
            const img = new Image();

            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error("Failed to load SVG as image for PNG export"));
            img.src = source;
        });
    }

    /**
     * Reads a blob as a data URL.
     *
     * @param {Blob} blob The blob to read
     *
     * @return {Promise<string>} Resolves to the data URL
     *
     * @private
     */
    readAsDataUrl(blob) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();

            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(new Error("Failed to read the SVG for PNG export"));
            reader.readAsDataURL(blob);
        });
    }

    /**
     * Returns a deep-clone of the SVG DOM node as a resolved Promise, so it can
     * be chained in the export promise pipeline.
     *
     * @param {SVGGraphicsElement} svg The live SVG element to clone
     *
     * @return {Promise<SVGGraphicsElement>}
     *
     * @private
     */
    cloneSvg(svg) {
        return Promise.resolve(/** @type {SVGGraphicsElement} */ (svg.cloneNode(true)));
    }

    /**
     * Full export pipeline: clones the SVG, inlines images, copies styles,
     * sizes the canvas to at least the minimum size, converts to a PNG data URL,
     * and triggers a download. Logs a warning on failure but does not throw.
     *
     * @param {{ node: () => (SVGSVGElement | null) }} svg The source SVG, as any object exposing a d3-style `node()` accessor (a D3 selection or a consumer's `Svg` wrapper)
     * @param {string} fileName The suggested download filename
     */
    svgToImage(svg, fileName) {
        this.cloneSvg(/** @type {SVGSVGElement} */ (svg.node()))
            .then((newSvg) => this.inlineImages(newSvg))
            .then((newSvg) => {
                const newSvgGraphics = /** @type {SVGGraphicsElement} */ (newSvg);
                this.copyStylesInline(/** @type {SVGSVGElement} */ (svg.node()), newSvgGraphics);

                const viewBox = this.calculateViewBox(/** @type {SVGSVGElement} */ (svg.node()));
                const width = Math.max(MINIMUM_SIZE[0], /** @type {number} */ (viewBox[2]));
                const height = Math.max(MINIMUM_SIZE[1], /** @type {number} */ (viewBox[3]));

                newSvgGraphics.setAttribute("width", `${width}`);
                newSvgGraphics.setAttribute("height", `${height}`);
                newSvgGraphics.setAttribute("viewBox", `${viewBox}`);

                return this.convertToDataUrl(newSvgGraphics, width, height);
            })
            .then((imgURI) => this.triggerDownload(imgURI, fileName))
            .catch(() => {
                console.log("Failed to save chart as PNG image");
            });
    }
}
