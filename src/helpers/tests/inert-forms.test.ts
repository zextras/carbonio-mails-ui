/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { serializeWithInertForms } from 'helpers/inert-forms';

const parse = (html: string): Document => new DOMParser().parseFromString(html, 'text/html');

// As the reading pane and the print window do: parse the message HTML, serialize it, then parse
// the result again
const reparseInert = (html: string): HTMLElement => {
	const tree = document.createElement('div');
	tree.innerHTML = serializeWithInertForms(parse(html).body, 'innerHTML');
	return tree;
};

describe('serializeWithInertForms', () => {
	it('shows a form as a div with the same content and look', () => {
		const tree = reparseInert(
			'<form id="signup" class="box" style="color: red;" title="Newsletter" dir="ltr" lang="en" action="https://example.com/subscribe" method="post" target="_blank" name="signup">' +
				'<p>Stay up to date</p><input type="email" name="email">' +
				'</form>'
		);

		expect(tree.querySelector('form')).toBeNull();
		const replacement = tree.querySelector('#signup');
		expect(replacement).toBeInstanceOf(HTMLDivElement);
		expect(replacement).toHaveClass('box');
		expect(replacement).toHaveStyle({ color: 'red' });
		expect(replacement).toHaveAttribute('title', 'Newsletter');
		expect(replacement).toHaveAttribute('dir', 'ltr');
		expect(replacement).toHaveAttribute('lang', 'en');
		expect(replacement?.innerHTML).toBe(
			'<p>Stay up to date</p><input type="email" name="email" disabled="">'
		);
	});

	it('keeps hidden a form the parser left empty in a table', () => {
		const tree = reparseInert(
			'<table><form style="padding: 12px; border: 2px solid red;"><tr><td>Cell</td></tr></form></table>'
		);

		expect(tree.querySelector('form')).toBeNull();
		expect(tree.querySelector('td')).toHaveTextContent('Cell');
		const replacement = tree.querySelector('table')?.previousElementSibling;
		expect(replacement).toBeInstanceOf(HTMLDivElement);
		expect(replacement).toBeEmptyDOMElement();
		expect(replacement).toHaveStyle({ display: 'none' });
	});

	it('keeps the content of an svg "form" in the drawing', () => {
		const tree = reparseInert(
			'<svg><form><g id="shape"></g></form><rect id="frame"></rect></svg><p>Caption</p>'
		);

		const svg = tree.querySelector('svg');
		expect(svg?.querySelector('#shape')?.parentElement).toBe(svg);
		expect(svg?.querySelector('#frame')?.parentElement).toBe(svg);
		expect(svg?.querySelector('div, form')).toBeNull();
		expect(tree.querySelector('p')).toHaveTextContent('Caption');
	});

	it('drops noscript content, which the page never shows', () => {
		const tree = reparseInert('<p>Hi</p><noscript><p>Turn on JavaScript</p></noscript>');

		expect(tree.querySelector('noscript')).toBeNull();
		expect(tree).toHaveTextContent('Hi');
		expect(tree).not.toHaveTextContent('Turn on JavaScript');
	});

	it('disables the fields that take a typed or chosen value, inside and outside a form', () => {
		const tree = reparseInert(
			'<form><input type="text"><input type="password"><input><textarea></textarea><select><option>a</option></select></form>' +
				'<input type="email"><input type="file"><input type="hidden">' +
				// not valid input types, so the browser treats them as text fields
				'<input type="unknown"><input type=" checkbox">'
		);

		const fields = tree.querySelectorAll('input, textarea, select');
		expect(fields).toHaveLength(10);
		fields.forEach((field) => {
			expect(field).toBeDisabled();
		});
	});

	it('leaves the controls that are only clicked usable, so links wrapping them keep working', () => {
		const tree = reparseInert(
			'<a href="https://example.com/shop"><button>Shop now</button></a>' +
				'<form><input type="submit"><input type="reset"><input type="image" alt="Go"><input type="button" value="b">' +
				'<input type="checkbox" checked><input type="RADIO"></form>'
		);

		const controls = tree.querySelectorAll('button, input');
		expect(controls).toHaveLength(7);
		controls.forEach((control) => {
			expect(control).toBeEnabled();
		});
		expect(tree.querySelector('input[type="checkbox"]')).toBeChecked();
		expect(tree.querySelector('form')).toBeNull();
	});

	it('renames every form tag, also of nested forms, forms in tables and forms in templates', () => {
		const html = serializeWithInertForms(
			parse(
				'<FORM ACTION="https://example.com/a"><input type="email"></FORM>' +
					'<template><template><form action="https://example.com/b"><input type="email"></form></template></template>' +
					'<table><form action="https://example.com/c"><tr><td><input type="email"></td></tr></form></table>' +
					'<form action="https://example.com/d"><div><form action="https://example.com/e"></form></div></form>'
			).documentElement,
			'outerHTML'
		);

		expect(html).not.toMatch(/<\/?form/i);
		const tree = document.createElement('div');
		tree.innerHTML = html;
		expect(tree.querySelector('form')).toBeNull();
		tree.querySelectorAll('input').forEach((input) => {
			expect(input).toBeDisabled();
		});
		const outerTemplate = tree.querySelector('template');
		const innerTemplate = outerTemplate?.content.querySelector('template');
		expect(innerTemplate?.innerHTML).toMatch(
			/^<div [^>]*><input type="email" disabled=""><\/div>$/
		);
	});

	it('renames text that looks like a form tag and keeps it text', () => {
		const tree = reparseInert(
			'<p>&lt;form action="x"&gt; is just text</p><style>p::after { content: "<form>"; }</style><!-- <form> -->'
		);

		expect(tree.querySelector('form')).toBeNull();
		expect(tree.querySelector('style')?.textContent).toBe('p::after { content: "<div>"; }');
		expect(tree.querySelector('p')).toHaveTextContent('<form action="x"> is just text');
	});

	it('leaves content without forms or fields untouched', () => {
		const html =
			'<html><head><style>p { color: blue; }</style></head><body><p class="x">Hi <a href="https://example.com">link</a></p><form-like>custom</form-like></body></html>';
		const doc = parse(html);

		expect(serializeWithInertForms(doc.documentElement, 'outerHTML')).toBe(html);
	});
});
