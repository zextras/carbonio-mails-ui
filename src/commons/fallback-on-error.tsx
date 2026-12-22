/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { Component, ReactNode } from 'react';

type FallbackOnErrorProps = {
	fallback: ReactNode;
	children: ReactNode;
};

type FallbackOnErrorState = {
	hasError: boolean;
};

/**
 * Renders the fallback instead of the children when they throw while rendering,
 * so that an error in one part of a view does not take down the views around it.
 * Give it a key that changes with the item shown, to try the children again for the next item.
 */
export class FallbackOnError extends Component<
	Readonly<FallbackOnErrorProps>,
	FallbackOnErrorState
> {
	override state: FallbackOnErrorState = { hasError: false };

	static getDerivedStateFromError(): FallbackOnErrorState {
		return { hasError: true };
	}

	override render(): ReactNode {
		const { hasError } = this.state;
		const { fallback, children } = this.props;
		return hasError ? fallback : children;
	}
}
