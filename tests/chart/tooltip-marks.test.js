import { beforeEach, describe, expect, jest, test } from "@jest/globals";
import { select } from "d3-selection";

import { bindTooltipMarks } from "src/chart/tooltip-marks.js";

/** Draws marks into a fresh root and binds them. */
function draw(groups, label) {
    document.body.innerHTML = '<button id="before"></button><div id="root"></div>';
    const root = document.getElementById("root");
    const tooltip = { element: null, show: jest.fn(), move: jest.fn(), hide: jest.fn() };
    const show = jest.fn();
    const hide = jest.fn();
    for (const data of groups) {
        const marks = select(root)
            .append("div")
            .selectAll("span")
            .data(data)
            .join("span")
            .text((d) => d);
        bindTooltipMarks(marks, { root: select(root), tooltip, show, hide, label });
    }
    return { root, tooltip, show, hide, marks: Array.from(root.querySelectorAll("span")) };
}

/** Draws rects of width 40 and height 0 at the height 40 and binds them. */
function drawRects(rows) {
    document.body.innerHTML = '<svg id="chart"></svg>';
    const root = select("#chart");
    const show = jest.fn();
    const marks = root
        .selectAll("rect")
        .data(rows)
        .join("rect")
        .attr("x", (row) => row.x)
        .attr("y", 40)
        .attr("width", 40)
        .attr("height", 0);
    bindTooltipMarks(marks, { root, tooltip: { move: jest.fn(), hide: jest.fn() }, show });
    return { marks: marks.nodes(), show };
}

const press = (mark, key, modifiers = {}) => {
    const event = new KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
        ...modifiers,
    });
    mark.dispatchEvent(event);
    return event;
};

const stops = (marks) => marks.map((mark) => mark.getAttribute("tabindex"));

describe("bindTooltipMarks", () => {
    let chart;
    beforeEach(() => {
        chart = draw([["a", "b"], ["c"]]);
    });

    test("a chart takes one tab stop over all its selections", () => {
        expect(stops(chart.marks)).toEqual(["0", "-1", "-1"]);
    });

    test("the arrow keys walk through all selections and carry the tab stop along", () => {
        chart.marks[0].focus();
        for (const [key, index] of [
            ["ArrowRight", 1],
            ["ArrowDown", 2],
            ["ArrowLeft", 1],
            ["ArrowUp", 0],
            ["End", 2],
            ["Home", 0],
        ]) {
            expect(press(document.activeElement, key).defaultPrevented).toBe(true);
            expect(document.activeElement).toBe(chart.marks[index]);
        }
        chart.marks[1].focus();
        expect(stops(chart.marks)).toEqual(["-1", "0", "-1"]);
    });

    test("the left and the right arrow key follow the direction of an HTML chart", () => {
        for (const mark of chart.marks) {
            mark.style.direction = "rtl";
        }
        chart.marks[1].focus();
        for (const [key, index] of [
            ["ArrowLeft", 2],
            ["ArrowRight", 1],
            ["ArrowDown", 2],
            ["ArrowUp", 1],
        ]) {
            press(document.activeElement, key);
            expect(document.activeElement).toBe(chart.marks[index]);
        }
    });

    test("the arrow keys of an SVG chart ignore the direction", () => {
        const { marks } = drawRects([{ x: 0 }, { x: 50 }]);
        for (const mark of marks) {
            mark.style.direction = "rtl";
        }
        marks[0].focus();
        press(marks[0], "ArrowRight");
        expect(document.activeElement).toBe(marks[1]);
    });

    test("the ends and other keys leave the focus and the key alone", () => {
        for (const [index, key] of [
            [0, "ArrowLeft"],
            [2, "ArrowRight"],
            [1, "Tab"],
            [1, "a"],
        ]) {
            chart.marks[index].focus();
            expect(press(chart.marks[index], key).defaultPrevented).toBe(false);
            expect(document.activeElement).toBe(chart.marks[index]);
        }
    });

    test.each(["altKey", "ctrlKey", "metaKey"])(
        "an arrow key with %s stays with the browser",
        (modifier) => {
            chart.marks[0].focus();
            expect(press(chart.marks[0], "ArrowRight", { [modifier]: true }).defaultPrevented).toBe(
                false,
            );
            expect(document.activeElement).toBe(chart.marks[0]);
        },
    );

    test("the focus opens the tooltip at the upper middle of the mark and the blur closes it", () => {
        const mark = chart.marks[1];
        mark.getBoundingClientRect = () => ({ left: 100, top: 40, width: 20, height: 10 });
        mark.focus();
        expect(chart.show).toHaveBeenCalledWith({ clientX: 110, clientY: 40 }, "b", mark);
        expect(chart.tooltip.hide).not.toHaveBeenCalled();
        mark.blur();
        expect(chart.tooltip.hide).toHaveBeenCalledTimes(1);
        expect(chart.hide).toHaveBeenCalledWith("b", mark);
    });

    describe("with the pointer on a mark below the visible part of the page", () => {
        let mark;
        let isKeyboard;

        beforeEach(() => {
            mark = chart.marks[1];
            isKeyboard = false;
            let top = 900;
            mark.getBoundingClientRect = () => ({ left: 100, top, width: 20, height: 10 });
            mark.matches = (selector) => selector === ":focus-visible" && isKeyboard;
            mark.scrollIntoView = jest.fn(({ behavior }) => {
                if (behavior === "instant") {
                    top = 40;
                }
            });
            mark.dispatchEvent(new MouseEvent("mouseover", { clientX: 5, clientY: 7 }));
            chart.show.mockClear();
        });

        test("a focus from the keyboard opens the tooltip at the mark after the scroll", () => {
            isKeyboard = true;
            mark.focus();
            expect(chart.show).toHaveBeenCalledTimes(1);
            expect(chart.show).toHaveBeenCalledWith({ clientX: 110, clientY: 40 }, "b", mark);
            expect(mark.scrollIntoView).toHaveBeenCalledWith({
                behavior: "instant",
                block: "nearest",
                inline: "nearest",
            });
        });

        test("a press opens the tooltip again where the pointer came in", () => {
            mark.focus();
            expect(chart.show).toHaveBeenCalledTimes(1);
            const [[event, datum, shown]] = chart.show.mock.calls;
            expect([event.clientX, event.clientY, datum, shown]).toEqual([5, 7, "b", mark]);
            expect(mark.scrollIntoView).not.toHaveBeenCalled();
        });

        test("a press opens the tooltip again where the pointer moved to", () => {
            const move = new MouseEvent("mousemove", { clientX: 8, clientY: 9 });
            mark.dispatchEvent(move);
            mark.focus();
            // Jest treats any two mouse events as equal, so compare the object itself.
            expect(chart.show.mock.calls[0][0]).toBe(move);
        });

        test("a move after a press only moves the tooltip that the press has opened again", () => {
            chart.marks[0].focus();
            mark.dispatchEvent(new MouseEvent("mouseover"));
            mark.focus();
            chart.show.mockClear();
            mark.dispatchEvent(new MouseEvent("mousemove"));
            expect(chart.show).not.toHaveBeenCalled();
            expect(chart.tooltip.move).toHaveBeenCalledTimes(1);
        });

        test("a focus after the pointer has left opens the tooltip at the mark", () => {
            mark.dispatchEvent(new MouseEvent("mouseleave"));
            mark.focus();
            expect(chart.show).toHaveBeenCalledWith({ clientX: 110, clientY: 900 }, "b", mark);
        });
    });

    test("the tooltip of a bar without a height opens at the place of the bar", () => {
        const { marks, show } = drawRects([{ x: 10 }]);
        const [mark] = marks;
        mark.getBoundingClientRect = () => ({ left: 7, top: 9, width: 0, height: 0 });
        mark.getScreenCTM = () => ({ a: 2, b: 1, c: 4, d: 3, e: 100, f: 200 });
        mark.focus();
        expect(show).toHaveBeenCalledWith({ clientX: 320, clientY: 350 }, { x: 10 }, mark);
        mark.blur();
        mark.getBoundingClientRect = () => ({ left: 7, top: 9, width: 4, height: 1 });
        mark.focus();
        expect(show).toHaveBeenLastCalledWith({ clientX: 9, clientY: 9 }, { x: 10 }, mark);
    });

    test("a circle without a radius opens the tooltip at its center", () => {
        document.body.innerHTML = '<svg id="chart"><circle cx="10" cy="40" r="0"></circle></svg>';
        const show = jest.fn();
        const circles = select("#chart").selectAll("circle").data(["a"]);
        const mark = circles.node();
        mark.getBoundingClientRect = () => ({ left: 7, top: 9, width: 0, height: 0 });
        mark.getScreenCTM = () => ({ a: 2, b: 1, c: 4, d: 3, e: 100, f: 200 });
        const tooltip = { move: jest.fn(), hide: jest.fn() };
        bindTooltipMarks(circles, { root: select("#chart"), tooltip, show });
        mark.focus();
        expect(show).toHaveBeenCalledWith({ clientX: 280, clientY: 330 }, "a", mark);
    });

    test("a pointer move shows its own mark again after the keyboard went to another one", () => {
        const [first, second] = chart.marks;
        first.dispatchEvent(new MouseEvent("mouseover"));
        first.focus();
        press(first, "ArrowRight");
        expect(chart.show).toHaveBeenLastCalledWith(expect.anything(), "b", second);
        chart.show.mockClear();

        const move = new MouseEvent("mousemove", { clientX: 33 });
        first.dispatchEvent(move);
        expect(chart.show.mock.calls).toEqual([[move, "a", first]]);
        expect(chart.show.mock.calls[0][0]).toBe(move);
        expect(chart.tooltip.move).not.toHaveBeenCalled();

        first.dispatchEvent(new MouseEvent("mousemove", { clientX: 34 }));
        expect(chart.show).toHaveBeenCalledTimes(1);
        expect(chart.tooltip.move).toHaveBeenCalledTimes(1);
    });

    test("a pointer move shows its own mark again after the focus went to another chart", () => {
        const [first] = chart.marks;
        const other = document.createElement("div");
        document.body.append(other);
        const marks = select(other).selectAll("span").data(["x"]).join("span");
        bindTooltipMarks(marks, { root: select(other), tooltip: chart.tooltip, show: jest.fn() });

        first.dispatchEvent(new MouseEvent("mouseover"));
        marks.node().focus();
        chart.show.mockClear();
        first.dispatchEvent(new MouseEvent("mousemove"));
        expect(chart.show).toHaveBeenCalledWith(expect.anything(), "a", first);
    });

    test("a chart that scrolls under a resting mouse keeps the tooltip of the keyboard", () => {
        const [first, second, third] = chart.marks;
        first.dispatchEvent(new MouseEvent("mouseover"));
        second.focus();
        chart.show.mockClear();
        chart.tooltip.hide.mockClear();
        chart.hide.mockClear();

        first.dispatchEvent(new MouseEvent("mouseleave"));
        third.dispatchEvent(new MouseEvent("mouseover"));
        expect(chart.show).not.toHaveBeenCalled();
        expect(chart.tooltip.hide).not.toHaveBeenCalled();
        expect(chart.hide).not.toHaveBeenCalled();

        third.dispatchEvent(new MouseEvent("mousemove"));
        expect(chart.show).toHaveBeenCalledWith(expect.anything(), "c", third);

        third.dispatchEvent(new MouseEvent("mouseleave"));
        first.dispatchEvent(new MouseEvent("mouseover"));
        expect(chart.show).toHaveBeenLastCalledWith(expect.anything(), "a", first);
    });

    test("a focused mark that scrolls away from a resting mouse keeps its tooltip", () => {
        const [first] = chart.marks;
        first.dispatchEvent(new MouseEvent("mouseover"));
        first.focus();
        chart.tooltip.hide.mockClear();
        chart.hide.mockClear();

        first.dispatchEvent(new MouseEvent("mouseleave"));
        expect(chart.tooltip.hide).not.toHaveBeenCalled();
        expect(chart.hide).not.toHaveBeenCalled();
    });

    test.each([
        ["the keyboard", (mark) => mark.focus()],
        ["the mouse", (mark) => mark.dispatchEvent(new MouseEvent("mouseover"))],
    ])("a mark that %s opens takes back the highlight of the mark before it", (_name, openMark) => {
        const [first, second] = chart.marks;
        first.dispatchEvent(new MouseEvent("mouseover"));

        openMark(second);
        expect(chart.hide.mock.calls).toEqual([["a", first]]);
        expect(chart.hide.mock.invocationCallOrder[0]).toBeLessThan(
            chart.show.mock.invocationCallOrder[1],
        );
    });

    test("losing the focus takes back the highlight of the mark under the pointer", () => {
        const [first, second] = chart.marks;
        second.focus();
        first.dispatchEvent(new MouseEvent("mousemove"));
        chart.hide.mockClear();

        second.blur();
        expect(chart.hide.mock.calls).toEqual([["a", first]]);
    });

    test("a window that comes back from the background leaves the page and the tooltip alone", () => {
        const [first, second] = chart.marks;
        first.focus();
        first.scrollIntoView = jest.fn();
        chart.show.mockClear();
        chart.tooltip.hide.mockClear();

        // The browser sends the events to the mark, which stays the active element.
        first.dispatchEvent(new FocusEvent("blur"));
        first.dispatchEvent(new FocusEvent("focus"));
        expect(first.scrollIntoView).not.toHaveBeenCalled();
        expect(chart.show).not.toHaveBeenCalled();
        expect(chart.tooltip.hide).not.toHaveBeenCalled();

        second.focus();
        first.focus();
        expect(chart.show.mock.calls.map(([, datum]) => datum)).toEqual(["b", "a"]);
        expect(first.scrollIntoView).toHaveBeenCalledTimes(1);
    });

    test("a pointer move shows the tooltip again after the focus has left the chart", () => {
        const [first] = chart.marks;
        first.focus();
        first.dispatchEvent(new MouseEvent("mouseover"));
        document.getElementById("before").focus();
        chart.show.mockClear();
        first.dispatchEvent(new MouseEvent("mousemove"));
        expect(chart.show).toHaveBeenCalledWith(expect.anything(), "a", first);
    });

    test.each([
        ["without a fill opens at the middle of its line", "none", [4, 800], [210, 275]],
        ["with a fill opens at its upper middle", "red", [4, 800], [9, 3]],
        ["without a width opens at its upper end", "red", [0, 800], [7, 3]],
        ["without a height opens at its middle", "red", [4, 0], [9, 3]],
        ["with an empty box opens at the middle of its line", "red", [0, 0], [210, 275]],
    ])("the tooltip of a path %s", (_name, fill, [width, height], [clientX, clientY]) => {
        document.body.innerHTML = `<svg id="chart"><path fill="${fill}"></path></svg>`;
        const show = jest.fn();
        const paths = select("#chart").selectAll("path").data(["a"]);
        const mark = paths.node();
        mark.getBoundingClientRect = () => ({ left: 7, top: 3, width, height });
        mark.getScreenCTM = () => ({ a: 2, b: 1, c: 4, d: 3, e: 100, f: 200 });
        mark.getTotalLength = () => 50;
        mark.getPointAtLength = (length) => ({ x: length - 10, y: 20 });
        bindTooltipMarks(paths, {
            root: select("#chart"),
            tooltip: { move: jest.fn(), hide: jest.fn() },
            show,
        });
        mark.focus();
        expect(show).toHaveBeenCalledWith({ clientX, clientY }, "a", mark);
    });

    test("the mouse opens, moves and closes the tooltip", () => {
        const mark = chart.marks[2];
        const over = new MouseEvent("mouseover", { clientX: 5 });
        const move = new MouseEvent("mousemove");
        mark.dispatchEvent(over);
        mark.dispatchEvent(move);
        expect(chart.show).toHaveBeenCalledWith(over, "c", mark);
        expect(chart.tooltip.move).toHaveBeenCalledWith(move);
        mark.dispatchEvent(new MouseEvent("mouseleave"));
        expect(chart.hide).toHaveBeenCalledWith("c", mark);
    });

    test("the first mark is the tab stop, whatever the order of the bindings", () => {
        const { root } = chart;
        const options = { root: select(root), tooltip: chart.tooltip, show: chart.show };
        const early = document.createElement("i");
        root.prepend(early);
        bindTooltipMarks(select(early).datum("z"), options);
        expect(early.getAttribute("tabindex")).toBe("0");
        expect(stops(chart.marks)).toEqual(["-1", "-1", "-1"]);
    });

    test("a label names the mark for screen readers", () => {
        expect(chart.marks[0].hasAttribute("role")).toBe(false);
        const [mark] = draw([["a"]], (datum) => `Mark ${datum}`).marks;
        expect(mark.getAttribute("role")).toBe("img");
        expect(mark.getAttribute("aria-label")).toBe("Mark a");
    });

    test("a chart with marks is a group, one without marks stays an image", () => {
        for (const [data, role] of [
            [["a"], "group"],
            [[], "img"],
        ]) {
            document.body.innerHTML = '<div id="root" role="img"></div>';
            const root = select("#root");
            const marks = root.selectAll("span").data(data).join("span");
            bindTooltipMarks(marks, { root, tooltip: chart.tooltip, show: chart.show });
            expect(root.attr("role")).toBe(role);
        }
    });

    test("a chart without a role stays without one", () => {
        document.body.innerHTML = '<div id="root"></div>';
        const root = select("#root");
        const marks = root.selectAll("span").data(["a"]).join("span");
        bindTooltipMarks(marks, { root, tooltip: chart.tooltip, show: chart.show });
        expect(root.attr("role")).toBeNull();
    });

    test("an empty chart has nothing to bind", () => {
        expect(draw([[]]).marks).toEqual([]);
    });
});
