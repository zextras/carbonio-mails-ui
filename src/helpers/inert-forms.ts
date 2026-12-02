/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

const FILLABLE_CONTROLS_SELECTOR = 'input, select, textarea';

// Input types that are clicked, not filled in: they stay usable, e.g. a link wrapping a button
const CLICKABLE_INPUT_TYPES = new Set(['button', 'submit', 'reset', 'image', 'checkbox', 'radio']);

// Parents in which the parser leaves a form empty. Browsers do not show such a form, but the div
// it becomes would be shown in front of the table.
const TABLE_PARTS = new Set(['table', 'thead', 'tbody', 'tfoot', 'tr']);

// A form start or end tag: the name ends at whitespace, / or >
const FORM_TAG = /<(\/?)form(?=[\t\n\f\r />])/gi;

const isClickableInput = (control: Element): boolean =>
	control instanceof HTMLInputElement && CLICKABLE_INPUT_TYPES.has(control.type);

const unwrap = (element: Element): void => {
	while (element.firstChild) element.before(element.firstChild);
	element.remove();
};

const prepareForm = (form: Element): void => {
	if (!(form instanceof HTMLFormElement)) {
		// An svg or MathML "form" is no form, and a div there would break the drawing or formula
		unwrap(form);
	} else if (TABLE_PARTS.has(form.parentElement?.localName ?? '')) {
		form.setAttribute('style', 'display: none !important');
	}
};

/**
 * Serializes the HTML of a message to display it read-only:
 * - forms are shown as divs with the same content and look (the other attributes of a form mean
 *   nothing on a div, so they are left as they are);
 * - the fields that take a typed or chosen value are disabled;
 * - noscript elements, which the page never shows, are dropped.
 *
 * Form tags are renamed in the serialized string, also where text only looks like one (in a
 * comment or a stylesheet), because in Chromium each form removed from the DOM, or each name
 * removed from a form, costs time that grows with the number of forms: that is quadratic.
 */
export function serializeWithInertForms(element: Element, part: 'outerHTML' | 'innerHTML'): string {
	// Template contents are separate trees; the loop also visits those pushed while it runs
	const trees: ParentNode[] = [element];
	for (let i = 0; i < trees.length; i += 1) {
		const tree = trees[i];
		tree.querySelectorAll('noscript').forEach((noscript) => noscript.remove());
		tree.querySelectorAll('form').forEach(prepareForm);
		tree.querySelectorAll(FILLABLE_CONTROLS_SELECTOR).forEach((control) => {
			if (!isClickableInput(control)) control.setAttribute('disabled', '');
		});
		tree.querySelectorAll('template').forEach((template) => {
			if (template instanceof HTMLTemplateElement) trees.push(template.content);
		});
	}

	return element[part].replace(FORM_TAG, '<$1div');
}
