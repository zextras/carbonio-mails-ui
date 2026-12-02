/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import styled from '@emotion/styled';

/** The style of what screen readers read and the page doesn't show. */
export const visuallyHiddenStyle = {
	position: 'absolute',
	width: '1px',
	height: '1px',
	margin: '-1px',
	padding: '0',
	overflow: 'hidden',
	clip: 'rect(0, 0, 0, 0)',
	whiteSpace: 'nowrap',
	border: '0'
} as const;

/** Read by screen readers, not shown. */
export const VisuallyHidden = styled.span(visuallyHiddenStyle);
