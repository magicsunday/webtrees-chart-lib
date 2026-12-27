/**
 * Give jsdom a text measure derived from the measured node's text.
 *
 * @param {(text: string) => number} measure
 * @returns {() => void} Restores the previous state.
 */
export function stubTextLength(measure) {
    const previous = Object.getOwnPropertyDescriptor(SVGElement.prototype, "getComputedTextLength");
    Object.defineProperty(SVGElement.prototype, "getComputedTextLength", {
        configurable: true,
        value() {
            return measure(this.textContent ?? "");
        },
    });

    return () => {
        if (previous === undefined) {
            Reflect.deleteProperty(SVGElement.prototype, "getComputedTextLength");
        } else {
            Object.defineProperty(SVGElement.prototype, "getComputedTextLength", previous);
        }
    };
}
