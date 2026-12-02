/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { visuallyHiddenStyle } from 'commons/visually-hidden';

/** Time for screen readers to see the emptied region before the message: otherwise a repeat is not read. */
const ANNOUNCE_DELAY = 100;

/** The message leaves the region once read, so nobody finds it later at the end of the page. */
const CLEAR_AFTER = 5000;

let region: HTMLElement | undefined;
let pending: ReturnType<typeof setTimeout> | undefined;

/** One region for the whole module, always in the page: a region added with its text is often not read. */
const getRegion = (): HTMLElement => {
	if (!region?.isConnected) {
		region = document.createElement('div');
		region.setAttribute('role', 'status');
		region.setAttribute('aria-live', 'polite');
		region.setAttribute('aria-atomic', 'true');
		Object.assign(region.style, visuallyHiddenStyle);
		document.body.appendChild(region);
	}
	return region;
};

/**
 * Has screen readers read `message`, after what they are reading. For what is shown where they can't
 * find it, such as a snackbar: the design system's one is not a live region.
 */
export const announce = (message: string): void => {
	const target = getRegion();
	target.textContent = '';
	clearTimeout(pending);
	pending = setTimeout(() => {
		target.textContent = message;
		pending = setTimeout(() => {
			target.textContent = '';
		}, CLEAR_AFTER);
	}, ANNOUNCE_DELAY);
};
