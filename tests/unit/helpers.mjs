// Builders for synthetic pdf.js output, used by the unit tests.

/** A positioned text item as extract.mjs produces it. */
export function item(str, x, y, opts = {}) {
    return { str, x, y, w: str.length * 6, size: 10, font: 'Courier', bold: false, italic: false, color: null, ...opts };
}

/** A page of extracted text. */
export function page(items, number = 1, boxes = []) {
    return { number, width: 612, height: 792, items, boxes };
}
