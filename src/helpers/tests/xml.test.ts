/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { escapeXml } from 'helpers/xml';

describe('escapeXml', () => {
	it('escapes the five XML special characters', () => {
		expect(escapeXml(`a & b < c > d "e" 'f'`)).toBe(
			'a &amp; b &lt; c &gt; d &quot;e&quot; &apos;f&apos;'
		);
	});

	it('escapes an ampersand only once', () => {
		expect(escapeXml('&lt;')).toBe('&amp;lt;');
	});

	it('leaves text without special characters unchanged', () => {
		expect(escapeXml('user@example.com')).toBe('user@example.com');
	});

	it('turns numbers into text', () => {
		expect(escapeXml(5)).toBe('5');
	});
});
