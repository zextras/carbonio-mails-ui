/*
 * SPDX-FileCopyrightText: 2025 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { waitFor } from '@testing-library/react';
import * as shellHooks from '@zextras/carbonio-shell-ui';
import { FOLDERS, ParticipantRole } from '@zextras/carbonio-ui-commons';

import { getSoapMailMessage } from './test-utils';
import { generateAccount } from '@test-utils/accounts/account-generator';
import { createSoapAPIInterceptor } from '@test-utils/network/msw/create-api-interceptor';
import {
	normalizeCompleteMailMessageFromSoap,
	normalizePartialIncompleteMessageFromSoapNotify
} from 'normalizations/normalize-message';
import { generateEditor } from 'store/editor/editor-generators';
import { saveDraftEmailStoreAction } from 'store/emails/actions/save-draft-action';
import { getMessageById, handleNotifyMessagesModified, updateMessages } from 'store/emails/store';
import { MailsEditorV2 } from 'types/editor';
import { SaveDraftRequest, SaveDraftResponse } from 'types/soap/save-draft';
import { SoapMailParticipant } from 'types/soap/soap-mail-participant';

describe('saveDraftEmailStoreAction', () => {
	describe('Reply-To', () => {
		const replyToAddress = 'replyTo@test.com';

		const identityId = '3b778c1d-529f-45b7-b131-5162c83551f7';
		const defaultIdentity = {
			id: identityId,
			name: 'DEFAULT',
			_attrs: {
				zimbraPrefReplyToEnabled: 'TRUE',
				zimbraPrefReplyToAddress: replyToAddress,
				zimbraPrefIdentityId: '3b778c1d-529f-45b7-b131-5162c83551f7'
			}
		} as shellHooks.Identity;
		const mainAccountAddress = 'default@test.com';
		const mainAccount: shellHooks.Account = {
			...generateAccount(),
			id: defaultIdentity.id,
			name: mainAccountAddress,
			displayName: 'default account',
			identities: { identity: [defaultIdentity] },
			rights: [] as never // cannot import AccountRights from carbonio-shell-ui
		};

		beforeEach(() => {
			vi.spyOn(shellHooks, 'getUserAccount').mockReturnValue(mainAccount);
		});

		it('should add reply-to participant when reply-to is set in Mails settings', async () => {
			const editor = generateEditor({ action: 'new' }) as MailsEditorV2;
			const saveDraftRequestPromise = createSoapAPIInterceptor<SaveDraftRequest>('SaveDraft');

			await saveDraftEmailStoreAction({ editor });

			const sendMsgRequest = await saveDraftRequestPromise;
			const participants = sendMsgRequest.m.e;
			expect(participants).toEqual(
				expect.arrayContaining([
					{
						a: replyToAddress,
						t: ParticipantRole.REPLY_TO
					}
				])
			);
		});
	});

	describe('stored draft saved again', () => {
		const draftId = '1001';
		const savedSubject = 'saved subject';
		const notifiedSubject = 'notified subject';
		const sender: SoapMailParticipant = { t: ParticipantRole.FROM, a: 'me@example.com', p: 'Me' };
		const keptRecipient: SoapMailParticipant = { t: ParticipantRole.TO, a: 'kept@example.com' };
		const keptCc: SoapMailParticipant = { t: ParticipantRole.CARBON_COPY, a: 'cc@example.com' };
		const removedRecipient: SoapMailParticipant = {
			t: ParticipantRole.TO,
			a: 'removed@example.com'
		};

		// the draft opened in the reading pane is complete, as GetMsg returns it
		const storeOpenedDraft = (): void => {
			updateMessages([
				normalizeCompleteMailMessageFromSoap(
					getSoapMailMessage(draftId, {
						l: FOLDERS.DRAFTS,
						e: [sender, keptRecipient, removedRecipient, keptCc]
					}),
					true
				)
			]);
		};

		const saveDraftWithoutRemovedRecipient = async (): Promise<void> => {
			createSoapAPIInterceptor<SaveDraftRequest, SaveDraftResponse>('SaveDraft', {
				m: [
					getSoapMailMessage(draftId, {
						l: FOLDERS.DRAFTS,
						e: [sender, keptRecipient, keptCc],
						su: savedSubject
					})
				]
			});
			const editor = { ...generateEditor({ action: 'new' }), did: draftId } as MailsEditorV2;
			await saveDraftEmailStoreAction({ editor });
		};

		// the server notifies a changed message with its sender only
		const notifyDraftChanged = (): void => {
			handleNotifyMessagesModified([
				normalizePartialIncompleteMessageFromSoapNotify({
					id: draftId,
					e: [sender],
					su: notifiedSubject
				})
			]);
		};

		const getStoredParticipants = (): Array<string> | undefined =>
			getMessageById(draftId)?.participants?.map(({ type, address }) => `${type}:${address}`);

		const savedParticipants = [
			`${ParticipantRole.CARBON_COPY}:cc@example.com`,
			`${ParticipantRole.FROM}:me@example.com`,
			`${ParticipantRole.TO}:kept@example.com`
		];

		it('should replace the participants of the stored draft with the saved ones, removed recipients included', async () => {
			storeOpenedDraft();

			await saveDraftWithoutRemovedRecipient();

			await waitFor(() => expect(getMessageById(draftId)?.subject).toBe(savedSubject));
			expect(getStoredParticipants()).toEqual(savedParticipants);
			expect(getMessageById(draftId)?.isComplete).toBe(true);
		});

		it('should keep the saved recipients when the notification of the change arrives after the response', async () => {
			storeOpenedDraft();
			await saveDraftWithoutRemovedRecipient();
			await waitFor(() => expect(getMessageById(draftId)?.subject).toBe(savedSubject));

			notifyDraftChanged();

			await waitFor(() => expect(getMessageById(draftId)?.subject).toBe(notifiedSubject));
			expect(getStoredParticipants()).toEqual(expect.arrayContaining(savedParticipants));
			expect(getStoredParticipants()).toHaveLength(savedParticipants.length);
		});

		it('should keep the saved recipients when the notification of the change arrives before the response', async () => {
			storeOpenedDraft();
			notifyDraftChanged();
			await waitFor(() => expect(getMessageById(draftId)?.subject).toBe(notifiedSubject));

			await saveDraftWithoutRemovedRecipient();

			await waitFor(() => expect(getMessageById(draftId)?.subject).toBe(savedSubject));
			expect(getStoredParticipants()).toEqual(savedParticipants);
		});
	});
});
