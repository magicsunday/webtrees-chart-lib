/**
 * This file is part of the package magicsunday/webtrees-chart-lib.
 *
 * For the full copyright and license information, please read the
 * LICENSE file distributed with this source code.
 */

/**
 * Escape a string for safe interpolation into a tooltip's innerHTML. Tooltip
 * bodies built from user-data strings (place names, given names, surname
 * tokens) must never trust the input — a hand-edited GEDCOM or marketplace
 * catalog can contain `<script>` or stray quotes that would break the DOM or
 * open an XSS surface.
 *
 * @param {string} value Raw text from a data source.
 *
 * @returns {string} HTML-safe representation, ready to drop into innerHTML.
 */
export function escapeHtml(value) {
    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

/**
 * Bold tooltip header. Escapes the whole string, so a caller that composes a
 * header from several fields (`source ↔ target`, `row · column`) passes the
 * joined RAW string — the arrow/middot separators are not HTML-special, so
 * whole-string escaping is equivalent to escaping each field individually.
 *
 * @param {string} text Raw header text.
 *
 * @returns {string} `<strong>…</strong>`, escaped.
 */
export function tooltipHeader(text) {
    return `<strong>${escapeHtml(text)}</strong>`;
}

/**
 * Primary stat line (`.msc-chart-tooltip__stat`) — the dominant tooltip body.
 *
 * @param {string} text Raw stat text; the helper escapes it, so callers pass
 *   the unescaped value (a number's `toLocaleString()` string, a localised
 *   label) rather than pre-escaping.
 *
 * @returns {string} `<span class="msc-chart-tooltip__stat">…</span>`, escaped.
 */
export function tooltipStat(text) {
    return `<span class="msc-chart-tooltip__stat">${escapeHtml(text)}</span>`;
}

/**
 * Secondary sub line (`.msc-chart-tooltip__sub`) — a fainter detail row under
 * the stat (P25/P75 spread, category total, a supplied sub-caption).
 *
 * @param {string} text Raw sub text; escaped by the helper.
 *
 * @returns {string} `<span class="msc-chart-tooltip__sub">…</span>`, escaped.
 */
export function tooltipSub(text) {
    return `<span class="msc-chart-tooltip__sub">${escapeHtml(text)}</span>`;
}

/**
 * Per-series row line (`.msc-chart-tooltip__row`), rendered as `name: value`.
 * Both fields are escaped independently.
 *
 * @param {string} name  Raw series/row name.
 * @param {string} value Raw value text.
 *
 * @returns {string} `<span class="msc-chart-tooltip__row">name: value</span>`, escaped.
 */
export function tooltipRow(name, value) {
    return `<span class="msc-chart-tooltip__row">${escapeHtml(name)}: ${escapeHtml(value)}</span>`;
}

/**
 * Join tooltip line fragments with `<br>`, dropping empty (`""`) and
 * `null`/`undefined` parts so a conditional sub-line or a suppressed row
 * contributes nothing (and a header-only tooltip carries no trailing `<br>`).
 * The caller controls the order, preserving each widget's own layout (e.g. sub
 * before stat, or stat before sub).
 *
 * @param {...(string|null|undefined)} parts Pre-built, already-escaped line
 *   fragments from the helpers above (or an inline fragment).
 *
 * @returns {string} The parts joined by `<br>`.
 */
export function tooltipLines(...parts) {
    return parts.filter((part) => part !== "" && part !== null && part !== undefined).join("<br>");
}

/** Marks an element whose dismissal listeners are bound already. */
const DISMISS_BOUND = "mscTooltipDismissBound";

/** Set while the tooltip was opened by keyboard focus; blur closes it then. */
const KEYBOARD = "mscTooltipKeyboard";

/** Set while the tooltip is closed by a scroll or a press and not by its mark. */
const DISMISSED = "mscTooltipDismissed";

/**
 * Close the shared tooltip when the page moves away under it. A touch tap opens
 * the tooltip through the emulated `mouseover`, but no `mouseleave` follows when
 * the reader scrolls on, so the fixed element would stay on screen.
 *
 * @param {HTMLDivElement} element The shared tooltip element.
 */
function bindDismissal(element) {
    if (element.dataset[DISMISS_BOUND] === "true") {
        return;
    }
    element.dataset[DISMISS_BOUND] = "true";

    const dismiss = () => {
        if (element.classList.contains("is-visible")) {
            element.classList.remove("is-visible");
            element.dataset[DISMISSED] = "true";
        }
    };

    window.addEventListener(
        "scroll",
        () => {
            // Focusing an off-screen mark scrolls it into view. Closing here
            // would take the tooltip from a keyboard reader at once.
            if (element.dataset[KEYBOARD] !== "true") {
                dismiss();
            }
        },
        { capture: true, passive: true },
    );
    document.addEventListener(
        "pointerdown",
        (event) => {
            if (event.pointerType !== "mouse") {
                dismiss();
            }
        },
        { capture: true, passive: true },
    );
}

/**
 * Build a follow-cursor chart tooltip that lives on `document.body` and uses
 * `position: fixed`. Every chart on the page shares this one element, which keeps
 * the DOM lean. The mark that was hovered or focused last fills it, and leaving
 * any mark closes it.
 *
 * The CSS for `.msc-chart-tooltip` (base styling) and the `__stat`/`__meta`
 * modifier classes is the consumer's responsibility — chart-lib ships markup
 * hooks but no opinionated stylesheet here.
 *
 * Show/move/hide clamp the tooltip to the viewport edges and flip above-cursor
 * / left-of-cursor when the preferred placement would overflow.
 *
 * The tooltip closes when a touch or pen goes down and when anything on the
 * page scrolls, and `move` shows it again. Scrolling keeps a tooltip opened from
 * keyboard focus (coordinates instead of an event, while the focus is
 * `:focus-visible`).
 *
 * @returns {{
 *   element: HTMLDivElement,
 *   show:    (event: MouseEvent | {clientX: number, clientY: number}, html: string) => void,
 *   move:    (event: MouseEvent | {clientX: number, clientY: number}) => void,
 *   hide:    () => void
 * }}
 */
export function createChartTooltip() {
    let element = /** @type {HTMLDivElement | null} */ (
        document.body.querySelector(":scope > .msc-chart-tooltip")
    );

    if (element === null) {
        element = document.createElement("div");
        element.className = "msc-chart-tooltip";
        document.body.appendChild(element);
    }
    bindDismissal(element);

    /** @param {boolean} isVisible */
    const setVisible = (isVisible) => {
        element.classList.toggle("is-visible", isVisible);
        element.dataset[DISMISSED] = "false";
    };

    /** @param {MouseEvent | {clientX: number, clientY: number}} event */
    const move = (event) => {
        // A dismissed tooltip has to come back while the pointer is still on
        // the same mark: neither a second tap nor the first mouse move after a
        // wheel scroll fires another `mouseover`. One closed by `hide` stays
        // closed, because its content may belong to another mark.
        if (element.dataset[DISMISSED] === "true") {
            setVisible(true);
        }
        const tooltipRect = element.getBoundingClientRect();
        const margin = 8;
        const viewportW = window.innerWidth;
        const viewportH = window.innerHeight;

        // Horizontal: prefer right of the cursor, flip left when the
        // tooltip would overflow the viewport's right edge.
        let left = event.clientX + 14;
        if (left + tooltipRect.width + margin > viewportW) {
            left = event.clientX - tooltipRect.width - 14;
        }
        if (left < margin) {
            left = margin;
        }

        // Vertical: prefer below the cursor, flip above when the
        // tooltip would overflow the viewport's bottom edge.
        let top = event.clientY + 14;
        if (top + tooltipRect.height + margin > viewportH) {
            top = event.clientY - tooltipRect.height - 14;
        }
        if (top < margin) {
            top = margin;
        }

        element.style.left = `${left}px`;
        element.style.top = `${top}px`;
    };

    /**
     * @param {MouseEvent | {clientX: number, clientY: number}} event
     * @param {string}                                          html
     */
    const show = (event, html) => {
        element.innerHTML = html;
        // A tap focuses the mark as well, and its focus handler passes coordinates
        // too, so only a focus the browser shows as one counts as the keyboard.
        const isKeyboard =
            !(event instanceof Event) && document.activeElement?.matches(":focus-visible") === true;
        element.dataset[KEYBOARD] = String(isKeyboard);
        setVisible(true);
        move(event);
    };

    const hide = () => setVisible(false);

    return { element, show, move, hide };
}
