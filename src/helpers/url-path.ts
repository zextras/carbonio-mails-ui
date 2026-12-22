/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

/**
 * Encodes a value so that it fills exactly one segment of a URL path.
 *
 * An empty value has no segment, and URL parsers resolve "." and ".." (in any encoding) as
 * steps in the path, so these values are refused.
 *
 * @throws TypeError if the value is empty, "." or ".."
 * @throws URIError if the value contains a lone surrogate
 */
export function encodePathSegment(value: string): string {
	const segment = encodeURIComponent(value);
	if (segment === '' || segment === '.' || segment === '..') {
		throw new TypeError(`"${value}" cannot be used as a URL path segment`);
	}
	return segment;
}
