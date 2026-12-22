/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import React from 'react';

import { screen } from '@testing-library/react';

import { setupTest } from '@test-setup';
import { FallbackOnError } from 'commons/fallback-on-error';

const Throwing = (): React.JSX.Element => {
	throw new Error('render failed');
};

describe('FallbackOnError', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('should render the children when they render without errors', () => {
		setupTest(
			<FallbackOnError fallback={<span>fallback</span>}>
				<span>content</span>
			</FallbackOnError>
		);

		expect(screen.getByText('content')).toBeVisible();
		expect(screen.queryByText('fallback')).not.toBeInTheDocument();
	});

	it('should render the fallback when the children throw while rendering', () => {
		vi.spyOn(console, 'error').mockImplementation(() => undefined);

		setupTest(
			<FallbackOnError fallback={<span>fallback</span>}>
				<Throwing />
			</FallbackOnError>
		);

		expect(screen.getByText('fallback')).toBeVisible();
	});
});
