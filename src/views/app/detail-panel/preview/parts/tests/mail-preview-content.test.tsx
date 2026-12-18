/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import React from 'react';

import { screen } from '@testing-library/react';

import { setupTest } from '@test-setup';
import { generateMessage } from '__test__/generators/generateMessage';
import { MailMessage } from 'types/messages';
import { MailPreviewContent } from 'views/app/detail-panel/preview/parts/mail-preview-content';

const failingCard = vi.hoisted(() => ({ messageId: 'card-fails' }));

vi.mock('integrations/shared-invite-reply/index', async (importOriginal) => {
	const original = await importOriginal<typeof import('integrations/shared-invite-reply/index')>();
	const SharedInviteReply = original.default;
	return {
		...original,
		default: (props: React.ComponentProps<typeof SharedInviteReply>): React.JSX.Element => {
			if (props.mailMsg.id === failingCard.messageId) {
				throw new Error('card failed');
			}
			return <SharedInviteReply {...props} />;
		}
	};
});

const GRANTEE =
	'<grantee name="Grantee" id="48f92217-8022-4a54-a091-3b9ad31afeb7" email="grantee@demo.test"/>';
const GRANTOR =
	'<grantor name="Owner" id="754a3061-910b-4923-a02f-496067c26c87" email="owner@demo.test"/>';

const buildMessage = (shareXml: string, id = '1'): MailMessage => ({
	...generateMessage({ id, body: 'Owner has shared a folder with you', isComplete: true }),
	shr: [{ content: shareXml }]
});

const shareInviteCard = (): HTMLElement | null =>
	screen.queryByRole('button', { name: /label\.show_more_info/i });

describe('MailPreviewContent with a share invitation', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('should show the share invitation card when the share has every field', () => {
		const message = buildMessage(
			`<share action="new" version="0.2" xmlns="urn:zimbraShare">${GRANTEE}${GRANTOR}<link view="message" perm="r" name="Shared folder" id="257"/></share>`
		);

		setupTest(<MailPreviewContent message={message} isMailPreviewOpen />);

		expect(shareInviteCard()).toBeVisible();
	});

	it('should show the message as a normal mail when the share has no link', async () => {
		const message = buildMessage(
			`<share action="new" version="0.2" xmlns="urn:zimbraShare">${GRANTEE}${GRANTOR}</share>`
		);

		setupTest(<MailPreviewContent message={message} isMailPreviewOpen />);

		expect(await screen.findByText(/Owner has shared a folder with you/)).toBeVisible();
		expect(shareInviteCard()).not.toBeInTheDocument();
	});

	it('should show the message as a normal mail when the share link has no permissions', async () => {
		const message = buildMessage(
			`<share action="new" version="0.2" xmlns="urn:zimbraShare">${GRANTEE}${GRANTOR}<link view="message" name="Shared folder" id="257"/></share>`
		);

		setupTest(<MailPreviewContent message={message} isMailPreviewOpen />);

		expect(await screen.findByText(/Owner has shared a folder with you/)).toBeVisible();
		expect(shareInviteCard()).not.toBeInTheDocument();
	});

	it('should show the message as a normal mail when the share link has no id', async () => {
		const message = buildMessage(
			`<share action="new" version="0.2" xmlns="urn:zimbraShare">${GRANTEE}${GRANTOR}<link view="message" perm="r" name="Shared folder"/></share>`
		);

		setupTest(<MailPreviewContent message={message} isMailPreviewOpen />);

		expect(await screen.findByText(/Owner has shared a folder with you/)).toBeVisible();
		expect(shareInviteCard()).not.toBeInTheDocument();
	});

	it('should show the message as a normal mail when the share is a revoke', async () => {
		const message = buildMessage(
			`<revoke version="0.2" xmlns="urn:zimbraShare">${GRANTEE}${GRANTOR}<link view="message" name="Shared folder" id="257"/></revoke>`
		);

		setupTest(<MailPreviewContent message={message} isMailPreviewOpen />);

		expect(await screen.findByText(/Owner has shared a folder with you/)).toBeVisible();
		expect(shareInviteCard()).not.toBeInTheDocument();
	});

	it('should show the message as a normal mail when the share card fails, and the card again for the next message', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const shareXml = `<share action="new" version="0.2" xmlns="urn:zimbraShare">${GRANTEE}${GRANTOR}<link view="message" perm="r" name="Shared folder" id="257"/></share>`;

		const { rerender } = setupTest(
			<MailPreviewContent
				message={buildMessage(shareXml, failingCard.messageId)}
				isMailPreviewOpen
			/>
		);

		expect(await screen.findByText(/Owner has shared a folder with you/)).toBeVisible();
		expect(shareInviteCard()).not.toBeInTheDocument();

		rerender(<MailPreviewContent message={buildMessage(shareXml, '2')} isMailPreviewOpen />);

		expect(await screen.findByRole('button', { name: /label\.show_more_info/i })).toBeVisible();
	});
});
