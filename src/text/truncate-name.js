/**
 * This file is part of the package magicsunday/webtrees-chart-lib.
 *
 * For the full copyright and license information, please read the
 * LICENSE file distributed with this source code.
 */

/**
 * @typedef {object} NamePart
 * @property {string}  label        Display text for this name part.
 * @property {boolean} isPreferred  Whether this is the preferred given name.
 * @property {boolean} isLastName   Whether this is a last/family name.
 * @property {boolean} [isNickname] Whether this is a quoted nickname (e.g. `"Chalky"`)
 *                                  inserted between the given names and surname.
 *                                  Nicknames are dropped entirely before any other
 *                                  category is abbreviated, since `"C."` reads
 *                                  meaninglessly.
 * @property {boolean} [isNameRtl]  Whether this name part is right-to-left.
 */

/**
 * Abbreviation strategy: shrink given (first) names first when the line is too
 * narrow, leaving the surname intact as long as possible. Western default —
 * names are addressed by surname so that part stays readable.
 *
 * @type {string}
 */
export const ABBREV_GIVEN = "GIVEN";

/**
 * Abbreviation strategy: shrink surnames first, leaving given names intact.
 * Used in cultures where the given name carries the primary identity (e.g.
 * Iceland, where surnames are typically patronymics and people are addressed by
 * their given name).
 *
 * @type {string}
 */
export const ABBREV_SURNAME = "SURNAME";

const ELLIPSIS = "…";

/** @type {(name: NamePart) => boolean} */
const isGivenNameNonPreferred = (name) => name.isPreferred === false && name.isLastName === false;
/** @type {(name: NamePart) => boolean} */
const isGivenNamePreferred = (name) => name.isPreferred === true;
/** @type {(name: NamePart) => boolean} */
const isSurname = (name) => name.isLastName === true;

/**
 * Pass order per strategy. Each pass walks the name list right-to-left and
 * abbreviates one category to its first letter (e.g. "Maria" -> "M.") until the
 * joined string fits the available width or the pass exhausts.
 *
 * @type {Record<string, Array<(name: NamePart) => boolean>>}
 */
const PASS_ORDER = {
    [ABBREV_GIVEN]: [isGivenNameNonPreferred, isGivenNamePreferred, isSurname],
    [ABBREV_SURNAME]: [isSurname, isGivenNameNonPreferred, isGivenNamePreferred],
};

/**
 * Reduces name parts to initial-letter abbreviations until the joined string
 * fits within `availableWidth`. Strategy controls which category shrinks first.
 *
 * Optional `dropEmptyBracketed` skips first-letter truncation for entries
 * wrapped in parentheses (e.g. a married-name suffix `"(Müller)"`) and removes
 * them entirely instead — `"(."` would render meaningless. Use when
 * parenthesised name parts are supplementary metadata, not primary identifiers.
 *
 * @param {NamePart[]} names                       Name parts to truncate (caller-owned, not mutated)
 * @param {number}             availableWidth              Maximum pixel width for the joined string
 * @param {(text: string) => number} measureFn             Returns rendered width of a text string
 * @param {object}             [options]
 * @param {string}             [options.strategy]          {@link ABBREV_GIVEN} (default) or {@link ABBREV_SURNAME}
 * @param {boolean}            [options.dropEmptyBracketed] If true, parenthesised entries are dropped entirely instead of shrunk to "(."
 *
 * @returns {NamePart[]} Possibly-shrunk copies; entries with empty
 *                               labels are filtered out so the renderer
 *                               does not emit empty tspans.
 */
export function truncateNames(names, availableWidth, measureFn, options = {}) {
    const strategy = options.strategy ?? ABBREV_GIVEN;
    const dropEmptyBracketed = options.dropEmptyBracketed === true;

    // ABBREV_GIVEN is always a key of PASS_ORDER.
    const passes = /** @type {Array<(name: NamePart) => boolean>} */ (
        PASS_ORDER[strategy] ?? PASS_ORDER[ABBREV_GIVEN]
    );

    // Shallow clone — all NamePart fields are primitives, so a spread
    // copy is safe and avoids mutating the caller's data.
    const workNames = names.map((name) => ({ ...name }));

    // Helper rebuilds the string we measure against. Empty labels (left
    // behind by dropEmptyBracketed) are filtered out so they do not
    // contribute spurious spaces to the width measurement.
    const joinedText = () =>
        workNames
            .map((item) => item.label)
            .filter((label) => label !== "")
            .join(" ");

    let text = joinedText();

    if (measureFn(text) <= availableWidth) {
        return workNames;
    }

    // Nickname pre-pass: drop quoted nicknames (e.g. `"Chalky"`) entirely
    // before abbreviating anything else. They are supplementary metadata; an
    // abbreviated `"C."` would read meaninglessly, so dropping is the correct
    // shrink behaviour. Iterate the K nicknames only — typically 0 or 1 — and
    // re-measure after each drop so we can stop early once the text fits.
    const nicknameEntries = workNames.filter(
        (name) => name.isNickname === true && name.label !== "",
    );

    for (const name of nicknameEntries) {
        name.label = "";
        text = joinedText();

        if (measureFn(text) <= availableWidth) {
            return workNames.filter((n) => n.label !== "");
        }
    }

    /** @param {(name: NamePart) => boolean} predicate */
    const abbreviate = (predicate) => {
        for (let i = workNames.length - 1; i >= 0; i--) {
            const name = /** @type {NamePart} */ (workNames[i]);

            if (name.label === "" || !predicate(name) || measureFn(text) <= availableWidth) {
                continue;
            }

            if (dropEmptyBracketed && name.label.startsWith("(") && name.label.endsWith(")")) {
                name.label = "";
            } else {
                name.label = `${[...name.label][0]}.`;
            }

            text = joinedText();
        }
    };

    for (const predicate of passes) {
        abbreviate(predicate);
    }

    return workNames.filter((name) => name.label !== "");
}

/**
 * Removes trailing characters from a text until the text including an appended
 * ellipsis fits within `maxWidth`. A text that already fits is returned unchanged.
 * When not even one character fits next to the ellipsis, only the ellipsis is left.
 * A character of two code units is removed as a whole.
 *
 * @param {string} text
 * @param {number} maxWidth                    Maximum allowed rendered width in pixels
 * @param {(text: string) => number} measureFn Returns the rendered width of a text
 *
 * @returns {string} The final (possibly truncated) text
 */
export function truncateText(text, maxWidth, measureFn) {
    if (measureFn(text) <= maxWidth) {
        return text;
    }

    const characters = [...text];

    do {
        characters.pop();
    } while (characters.length > 0 && measureFn(characters.join("") + ELLIPSIS) > maxWidth);

    // A dot left at the end would read as a typo in front of the ellipsis.
    return characters.join("").replace(/[\s.]+$/, "") + ELLIPSIS;
}

/**
 * Shortens the text content of a text element to the given width, see
 * {@link truncateText}.
 *
 * @template {SVGTextContentElement} TElement
 * @param {import("d3-selection").Selection<TElement, any, any, any>} tspan D3 selection of a text-content element (`<tspan>`, `<text>` or `<textPath>`)
 * @param {number} maxWidth Maximum allowed rendered width in pixels
 *
 * @returns {string} The final (possibly truncated) text
 */
export function truncateToFit(tspan, maxWidth) {
    const node = /** @type {SVGTextContentElement} */ (tspan.node());
    const text = truncateText(tspan.text(), maxWidth, (candidate) => {
        tspan.text(candidate);

        return node.getComputedTextLength();
    });

    tspan.text(text);

    return text;
}
