/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import React from 'react';

import { isInaccessible, screen } from '@testing-library/react';

import { ConversationBadge } from '../conversation-badge';
import { setupTest } from '@test-setup';

describe('ConversationBadge', () => {
	it('shows the number of messages', () => {
		setupTest(<ConversationBadge conversation={{ read: false, unreadCount: 1 }} messages={3} />);

		expect(screen.getByTestId('FolderBadge')).toHaveTextContent('3');
	});

	it('tells screen readers how many messages there are and how many are unread', () => {
		setupTest(<ConversationBadge conversation={{ read: false, unreadCount: 1 }} messages={3} />);

		expect(screen.getByText('3 messages, 1 unread')).toBeInTheDocument();
		expect(isInaccessible(screen.getByTestId('FolderBadge'))).toBe(true);
	});

	it('uses the plural of the unread messages', () => {
		setupTest(<ConversationBadge conversation={{ read: false, unreadCount: 2 }} messages={3} />);

		expect(screen.getByText('3 messages, 2 unread')).toBeInTheDocument();
	});

	it('uses the singular for a conversation of one message', () => {
		setupTest(<ConversationBadge conversation={{ read: false, unreadCount: 1 }} messages={1} />);

		expect(screen.getByText('1 message, 1 unread')).toBeInTheDocument();
	});

	it('never says more unread messages than the messages it shows', () => {
		setupTest(<ConversationBadge conversation={{ read: false, unreadCount: 3 }} messages={2} />);

		expect(screen.getByText('2 messages, 2 unread')).toBeInTheDocument();
	});

	it('says only the number of messages when the conversation is read', () => {
		// read wins over a count not updated yet, as the colour of the badge does
		setupTest(<ConversationBadge conversation={{ read: true, unreadCount: 1 }} messages={3} />);

		expect(screen.getByText('3 messages')).toBeInTheDocument();
	});

	it('says it is unread when the number of unread messages is not known yet', () => {
		setupTest(
			<ConversationBadge conversation={{ read: false, unreadCount: undefined }} messages={3} />
		);

		expect(screen.getByText('3 messages, unread')).toBeInTheDocument();
	});
});
