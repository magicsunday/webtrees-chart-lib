import { beforeEach, describe, expect, jest, test } from "@jest/globals";
import StreamGraph from "src/chart/widgets/stream-graph.js";

describe("StreamGraph tooltip", () => {
    beforeEach(() => {
        document.body.innerHTML = '<div id="t" style="width: 600px"></div>';
    });

    const draw = () => {
        new StreamGraph("#t", {}).draw({
            steps: [1900, 1910, 1920],
            names: ["Alpha", "Beta"],
            series: {
                Alpha: { 1900: 5, 1910: 8, 1920: 6 },
                Beta: { 1900: 3, 1910: 4, 1920: 9 },
            },
        });
        return document.querySelector(".msc-stream-graph-band");
    };
    const isVisible = () =>
        document.querySelector(".msc-chart-tooltip").classList.contains("is-visible");

    test("scrolling closes the tooltip of a tapped band, which also took the focus", () => {
        const band = draw();
        // In jsdom every scripted focus matches :focus-visible, in a browser the
        // focus that a tap gives does not.
        jest.spyOn(band, "matches").mockImplementation(
            (selector) =>
                selector !== ":focus-visible" && Element.prototype.matches.call(band, selector),
        );
        band.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, clientX: 5, clientY: 5 }));
        band.focus();
        expect(document.activeElement).toBe(band);
        expect(isVisible()).toBe(true);
        window.dispatchEvent(new Event("scroll"));
        expect(isVisible()).toBe(false);
    });

    test("a band focused from the keyboard keeps its tooltip while it scrolls into view", () => {
        draw().focus();
        expect(document.activeElement.matches(":focus-visible")).toBe(true);
        window.dispatchEvent(new Event("scroll"));
        expect(isVisible()).toBe(true);
    });

    test("moving on a band shows its own tooltip after another band had the focus", () => {
        draw();
        const [hovered, focused] = document.querySelectorAll(".msc-stream-graph-band");
        hovered.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
        focused.focus();
        focused.blur();
        expect(isVisible()).toBe(false);
        hovered.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
        expect(isVisible()).toBe(true);
        const name = hovered.getAttribute("data-name");
        expect(document.querySelector(".msc-chart-tooltip strong").textContent).toBe(name);
    });

    test("tapping a second band after the first shows its tooltip", () => {
        draw();
        const [first, second] = document.querySelectorAll(".msc-stream-graph-band");
        first.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
        first.dispatchEvent(new FocusEvent("focus"));
        second.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
        first.dispatchEvent(new FocusEvent("blur"));
        second.dispatchEvent(new FocusEvent("focus"));
        expect(isVisible()).toBe(true);
        expect(document.querySelector(".msc-chart-tooltip").textContent).toContain(
            second.getAttribute("data-name"),
        );
    });
});
