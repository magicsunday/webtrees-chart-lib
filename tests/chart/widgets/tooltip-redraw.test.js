import { beforeEach, describe, expect, test } from "@jest/globals";

import BarChart from "src/chart/widgets/bar-chart.js";
import { targetMaker } from "../../support/make-target.js";
import { stubReducedMotion } from "../../support/match-media.js";

const ROWS = [
    { label: "0-9", value: 4 },
    { label: "10-19", value: 8 },
];
const isOpen = () => document.querySelector(".msc-chart-tooltip").classList.contains("is-visible");

// jsdom sends no blur event for a removed element, as some browsers do not.
describe("the tooltip of a chart that is drawn again", () => {
    let host;
    let chart;
    beforeEach(() => {
        stubReducedMotion();
        document.body.innerHTML = "";
        host = targetMaker("one")();
        chart = new BarChart(host, {});
        chart.draw(ROWS);
        host.querySelector('[tabindex="0"]').focus();
        expect(isOpen()).toBe(true);
    });

    test.each([
        ["data", ROWS],
        ["no data", []],
    ])("closes with the mark that a draw with %s removes", (_, rows) => {
        chart.draw(rows);

        expect(isOpen()).toBe(false);
    });

    test("stays when another chart is drawn again", () => {
        const other = document.createElement("div");
        document.body.append(other);
        const neighbour = new BarChart(other, {});
        neighbour.draw(ROWS);
        neighbour.draw(ROWS);

        expect(isOpen()).toBe(true);
    });

    test("opens for a mark of the new drawing", () => {
        chart.draw(ROWS);
        host.querySelector('[tabindex="0"]').focus();

        expect(isOpen()).toBe(true);
    });
});
