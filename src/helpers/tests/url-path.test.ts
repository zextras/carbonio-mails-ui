/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { encodePathSegment } from 'helpers/url-path';

describe('encodePathSegment', () => {
	it.each([
		['john@example.com', 'john%40example.com'],
		['john+news@example.com', 'john%2Bnews%40example.com'],
		['a/b?c=d#e;f@example.com', 'a%2Fb%3Fc%3Dd%23e%3Bf%40example.com'],
		['100%@example.com', '100%25%40example.com'],
		['first last@example.com', 'first%20last%40example.com'],
		['dot..dots@example.com', 'dot..dots%40example.com'],
		['%2e%2e', '%252e%252e']
	])('should encode %s as a single segment', (value, expected) => {
		expect(encodePathSegment(value)).toBe(expected);
	});

	it.each(['', '.', '..'])('should refuse "%s", which cannot be a path segment', (value) => {
		expect(() => encodePathSegment(value)).toThrow(TypeError);
	});
});
