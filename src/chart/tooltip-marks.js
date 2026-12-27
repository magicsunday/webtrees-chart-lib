/**
 * This file is part of the package magicsunday/webtrees-chart-lib.
 *
 * For the full copyright and license information, please read the
 * LICENSE file distributed with this source code.
 */

import { formatNumber } from "../text/format-number.js";

/** @typedef {import("d3-selection").Selection<any, any, any, any>} Root */

/**
 * Names the marks of one chart, so the arrow keys find them in document order.
 * Stylesheets of the consumers select it for the focus ring.
 */
const MARK_ATTRIBUTE = "data-msc-mark";

/** The step through the marks of a chart per key, in a chart that reads from left to right. */
const STEPS = new Map([
    ["ArrowRight", 1],
    ["ArrowDown", 1],
    ["ArrowLeft", -1],
    ["ArrowUp", -1],
]);

/**
 * Return the marks of a chart in document order.
 *
 * @param {Root} root The root of the chart.
 *
 * @returns {(HTMLElement | SVGElement)[]} The marks.
 */
function marksOf(root) {
    return /** @type {(HTMLElement | SVGElement)[]} */ (
        root.selectAll(`[${MARK_ATTRIBUTE}]`).nodes()
    );
}

/**
 * Make one mark the tab stop of its chart.
 *
 * @param {(HTMLElement | SVGElement)[]} marks  All marks of the chart.
 * @param {Element}                      active The mark that takes the tab stop.
 */
function setTabStop(marks, active) {
    for (const mark of marks) {
        mark.setAttribute("tabindex", mark === active ? "0" : "-1");
    }
}

/**
 * Return the mark that a key leads to, or null when the key does not move. HTML
 * marks lie mirrored in a right-to-left page, so the left and the right arrow key
 * swap there. The coordinates of an SVG chart do not depend on the direction.
 *
 * @param {(HTMLElement | SVGElement)[]} marks   All marks of the chart.
 * @param {HTMLElement | SVGElement}     current The mark that has the focus.
 * @param {string}                       key     The name of the pressed key.
 *
 * @returns {HTMLElement | SVGElement | null} The mark to focus.
 */
function markForKey(marks, current, key) {
    if (key === "Home") {
        return marks[0] ?? null;
    }

    if (key === "End") {
        return marks[marks.length - 1] ?? null;
    }

    const step = STEPS.get(key);

    if (step === undefined) {
        return null;
    }

    const isMirrored =
        (key === "ArrowLeft" || key === "ArrowRight") &&
        current instanceof HTMLElement &&
        getComputedStyle(current).direction === "rtl";

    return marks[marks.indexOf(current) + (isMirrored ? -step : step)] ?? null;
}

/**
 * Convert a point of an SVG element into the coordinates of the window.
 *
 * @param {DOMMatrix}              matrix The matrix from the element to the window.
 * @param {{x: number, y: number}} point  The point in the coordinates of the element.
 *
 * @returns {{clientX: number, clientY: number}} The point in the window.
 */
function toWindow(matrix, { x, y }) {
    return {
        clientX: matrix.a * x + matrix.c * y + matrix.e,
        clientY: matrix.b * x + matrix.d * y + matrix.f,
    };
}

/**
 * Return the point of a mark that its tooltip opens at, in the coordinates of the
 * window. This is the upper middle of its box, unless the box is misleading. A
 * browser can report an empty box in the corner of the chart for a mark without
 * an area, such as a zero segment or a dot that the entrance has not opened yet.
 * The attributes of a `rect` or a `circle` give the place then, and a `path` gives
 * the middle of its line. A `path` without a fill does so as well, because its box
 * can reach far beyond a wide stroke.
 *
 * @param {Element} mark The mark.
 *
 * @returns {{clientX: number, clientY: number}} The point.
 */
function anchorPoint(mark) {
    const box = mark.getBoundingClientRect();
    const isEmpty = box.width === 0 && box.height === 0;

    if (mark.tagName === "path" && (isEmpty || mark.getAttribute("fill") === "none")) {
        const path = /** @type {SVGPathElement} */ (mark);
        // jsdom has no layout and does not offer the methods.
        const matrix = path.getScreenCTM?.();

        if (matrix) {
            return toWindow(matrix, path.getPointAtLength(path.getTotalLength() / 2));
        }
    }

    if ((mark.tagName === "rect" || mark.tagName === "circle") && isEmpty) {
        const matrix = /** @type {SVGGraphicsElement} */ (mark).getScreenCTM?.();
        const number = (/** @type {string} */ name) => Number(mark.getAttribute(name));

        if (matrix) {
            return toWindow(
                matrix,
                mark.tagName === "circle"
                    ? { x: number("cx"), y: number("cy") }
                    : { x: number("x") + number("width") / 2, y: number("y") },
            );
        }
    }

    return { clientX: box.left + box.width / 2, clientY: box.top };
}

/**
 * Name a mark for screen readers. The series tells marks apart that share a place
 * on the axis, such as the two sides of a mirrored chart.
 *
 * @param {string} place  The place on the axis.
 * @param {string} series The name of the series, empty when the chart names none.
 * @param {number} value  The value of the mark.
 *
 * @returns {string} The name.
 */
export function markLabel(place, series, value) {
    return `${series === "" ? place : `${place} / ${series}`}: ${formatNumber(value)}`;
}

/**
 * The mark that the tooltip belongs to, also after a scroll or a press has closed
 * it, and what takes back the highlight of its chart. The charts of a page share
 * one tooltip.
 *
 * @type {{mark: Element, undo: () => void, hide: () => void} | null}
 */
let shown = null;

/**
 * Close the tooltip when it belongs to a mark of a chart that is about to be
 * removed. Not every browser reports that a removed element loses the focus.
 *
 * @param {Element} root The root of the chart.
 */
export function releaseTooltip(root) {
    if (shown !== null && root.contains(shown.mark)) {
        shown.hide();
        shown = null;
    }
}

/**
 * Open the tooltip of a chart for the mouse and for the keyboard. The marks of
 * one chart share a single tab stop, and the arrow keys, Home and End move
 * between them. A chart can bind several selections to the same root, their marks
 * then form one sequence in document order.
 *
 * `show` receives the mouse event, or a point of the mark when the focus did not
 * come from the mouse or a tap. `label` names marks that carry no text for
 * screen readers of their own and gives them the role of an image.
 *
 * @template Datum
 *
 * @param {import("d3-selection").Selection<any, Datum, any, any>} selection The marks to bind.
 * @param {{
 *   root:    Root,
 *   tooltip: ReturnType<typeof import("./tooltip.js").createChartTooltip>,
 *   show:    (event: MouseEvent | {clientX: number, clientY: number}, datum: Datum, mark: Element) => void,
 *   hide?:   (datum: Datum, mark: Element) => void,
 *   label?:  (datum: Datum) => string
 * }} options The root of the chart, its tooltip and what opening and closing does.
 */
export function bindTooltipMarks(selection, { root, tooltip, show, hide, label }) {
    if (label !== undefined) {
        selection.attr("role", "img").attr("aria-label", label);
    }

    /** The last mouse event on the mark under the pointer. @type {MouseEvent | null} */
    let pointer = null;

    /** Set while the window is in the background and the mark in it keeps the focus. */
    let isWindowAway = false;

    /** Close the tooltip, whichever mark it shows. */
    const close = () => {
        shown?.undo();
        shown = null;
        tooltip.hide();
    };

    /**
     * @param {MouseEvent | {clientX: number, clientY: number}} event The place of the tooltip.
     * @param {Datum}                                           datum The datum of the mark.
     * @param {Element}                                         mark  The mark.
     */
    const open = (event, datum, mark) => {
        shown?.undo();
        shown = { mark, undo: () => hide?.(datum, mark), hide: () => tooltip.hide() };
        show(event, datum, mark);
    };

    selection
        .attr(MARK_ATTRIBUTE, "")
        .attr("tabindex", "-1")
        .on("mouseover", function (event, datum) {
            pointer = event;

            // A page that scrolls a chart under a resting mouse sends this event as
            // well, so the tooltip of the keyboard stays until the mouse moves.
            if (!shown?.mark.matches(":focus-visible")) {
                open(event, datum, this);
            }
        })
        .on("mousemove", function (event, datum) {
            pointer = event;

            if (shown?.mark === this) {
                tooltip.move(event);
            } else {
                // The tooltip shows another mark, or losing the focus has closed it.
                open(event, datum, this);
            }
        })
        .on("mouseleave", function () {
            pointer = null;

            // The mark with the keyboard focus can scroll away from a resting mouse.
            if (shown?.mark === this && !this.matches(":focus-visible")) {
                close();
            }
        })
        .on("focus", function (_event, datum) {
            if (isWindowAway) {
                // The reader comes back to the window, maybe to another part of the page.
                return;
            }

            setTabStop(marksOf(root), this);

            if (!this.matches(":focus-visible") && pointer !== null) {
                // A mark that loses the focus closes the shared tooltip, so open it
                // again where the pointer is.
                open(pointer, datum, this);
                return;
            }

            if (this.matches(":focus-visible")) {
                // On a page with smooth scrolling the mark is still on its way when
                // the focus arrives, so end the scroll before measuring the place.
                // jsdom does not offer the method.
                this.scrollIntoView?.({ behavior: "instant", block: "nearest", inline: "nearest" });
            }

            open(anchorPoint(this), datum, this);
        })
        .on("blur", function () {
            // Only a window that goes to the background leaves the focus on the mark.
            isWindowAway = document.activeElement === this;

            if (!isWindowAway) {
                close();
            }
        })
        .on("keydown", function (event) {
            // With a modifier the arrow keys belong to the browser, for example to go back.
            if (event.altKey || event.ctrlKey || event.metaKey) {
                return;
            }

            const target = markForKey(marksOf(root), this, event.key);

            if (target !== null) {
                // The page must not scroll while the arrow keys walk through a chart.
                event.preventDefault();
                target.focus();
            }
        });

    const marks = marksOf(root);
    const [first] = marks;

    if (first !== undefined) {
        setTabStop(marks, first);

        // Screen readers skip everything inside an image.
        root.filter('[role="img"]').attr("role", "group");
    }
}
