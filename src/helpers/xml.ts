/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

/**
 * Escape a value for a SOAP request built as XML text, so it is safe both as element
 * text and inside a single- or double-quoted attribute.
 * @param value - the value to escape
 * @returns the value as text, with the XML special characters escaped
 */
export function escapeXml(value: string | number): string {
	return String(value)
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&apos;');
}
