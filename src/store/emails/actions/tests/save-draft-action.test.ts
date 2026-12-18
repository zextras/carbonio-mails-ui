/*
 * SPDX-FileCopyrightText: 2025 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { waitFor } from '@testing-library/react';
import * as shellHooks from '@zextras/carbonio-shell-ui';
import { FOLDERS, ParticipantRole } from '@zextras/carbonio-ui-commons';
import { HttpResponse } from 'msw';

import { getSoapMailMessage } from './test-utils';
import { generateAccount } from '@test-utils/accounts/account-generator';
import {
	createAPIInterceptor,
	createSoapAPIInterceptor
} from '@test-utils/network/msw/create-api-interceptor';
import * as saveDraftApi from 'api/save-draft-soap-api';
import { sendMsgFromEditor } from 'api/send-msg';
import * as uploadFile from 'api/upload-file-api';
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
	describe('recovery of a missing draft or temporary upload', () => {
		const fault = (code: string, name: string, value: string): SaveDraftResponse => ({
			Fault: { Detail: { Error: { Code: code, a: [{ n: name, _content: value }] } } }
		});

		afterEach(() => {
			vi.restoreAllMocks();
		});

		it('creates a new draft with its attachments when the previous draft was deleted', async () => {
			const editor = {
				...generateEditor({ action: 'new' }),
				did: '1002',
				unsavedAttachments: [
					{
						filename: 'invoice.pdf',
						aid: 'upload-1',
						contentType: 'application/pdf',
						size: 10,
						isInline: false
					}
				]
			} as MailsEditorV2;
			const save = vi
				.spyOn(saveDraftApi, 'saveDraftSoapApi')
				.mockResolvedValueOnce(fault('mail.NO_SUCH_MSG', 'itemId', '1002'))
				.mockResolvedValueOnce({});
			await saveDraftEmailStoreAction({ editor });
			expect(save).toHaveBeenCalledTimes(2);
			expect(save.mock.calls[1][0].soapDraftMessageObj.id).toBeUndefined();
			expect(save.mock.calls[1][0].soapDraftMessageObj.attach?.aid).toBe('upload-1');
		});

		it('does not recreate a draft when an existing attachment references the deleted message', async () => {
			const editor = {
				...generateEditor({ action: 'new' }),
				did: '1002',
				savedAttachments: [
					{
						filename: 'invoice.pdf',
						messageId: '1002',
						partName: '2',
						contentType: 'application/pdf',
						size: 10,
						isInline: false
					}
				]
			} as MailsEditorV2;
			const missing = fault('mail.NO_SUCH_MSG', 'itemId', '1002');
			const save = vi.spyOn(saveDraftApi, 'saveDraftSoapApi').mockResolvedValueOnce(missing);
			expect(await saveDraftEmailStoreAction({ editor })).toEqual(missing);
			expect(save).toHaveBeenCalledTimes(1);
		});

		it('does not recreate a draft when the fault identifies a different message', async () => {
			const editor = { ...generateEditor({ action: 'new' }), did: '1002' } as MailsEditorV2;
			const missing = fault('mail.NO_SUCH_MSG', 'itemId', '1003');
			const save = vi.spyOn(saveDraftApi, 'saveDraftSoapApi').mockResolvedValueOnce(missing);
			expect(await saveDraftEmailStoreAction({ editor })).toEqual(missing);
			expect(save).toHaveBeenCalledTimes(1);
		});

		it('does not interpret an unqualified item ID as a draft in another account', async () => {
			const editor = {
				...generateEditor({ action: 'new' }),
				did: 'another-account:1002'
			} as MailsEditorV2;
			const missing = fault('mail.NO_SUCH_MSG', 'itemId', '1002');
			const save = vi.spyOn(saveDraftApi, 'saveDraftSoapApi').mockResolvedValueOnce(missing);
			expect(await saveDraftEmailStoreAction({ editor })).toEqual(missing);
			expect(save).toHaveBeenCalledTimes(1);
		});

		it('does not send a message when a missing draft attachment cannot be recovered', async () => {
			const editor = {
				...generateEditor({ action: 'new' }),
				did: '1002',
				draftSaveProcessStatus: { status: 'aborted', abortReason: 'Draft deleted' },
				savedAttachments: [
					{
						filename: 'invoice.pdf',
						messageId: '1002',
						partName: '2',
						contentType: 'application/pdf',
						size: 10,
						isInline: false
					}
				]
			} as MailsEditorV2;
			const missing = fault('mail.NO_SUCH_MSG', 'itemId', '1002');
			vi.spyOn(saveDraftApi, 'saveDraftSoapApi').mockResolvedValueOnce(missing);
			const send = createAPIInterceptor(
				'post',
				'/service/soap/SendMsgRequest',
				HttpResponse.json()
			);
			expect(await sendMsgFromEditor({ editor })).toEqual(missing);
			expect(send.getCalledTimes()).toBe(0);
		});

		it('refreshes a locally selected file after its temporary upload expires', async () => {
			const sourceFile = new File(['original content'], 'invoice.pdf', { type: 'application/pdf' });
			const editor = {
				...generateEditor({ action: 'new' }),
				did: '1002',
				unsavedAttachments: [
					{
						filename: sourceFile.name,
						aid: 'expired-upload',
						uploadId: 'local-1',
						sourceFile,
						contentType: sourceFile.type,
						size: sourceFile.size,
						isInline: false
					}
				]
			} as MailsEditorV2;
			const save = vi
				.spyOn(saveDraftApi, 'saveDraftSoapApi')
				.mockResolvedValueOnce(fault('mail.NO_SUCH_UPLOAD', 'uploadId', 'expired-upload'))
				.mockResolvedValueOnce({});
			const upload = vi
				.spyOn(uploadFile, 'uploadFileApi')
				.mockResolvedValueOnce({ aid: 'fresh-upload' });
			await saveDraftEmailStoreAction({ editor });
			expect(upload).toHaveBeenCalledWith(sourceFile);
			expect(save).toHaveBeenCalledTimes(2);
			expect(save.mock.calls[1][0].soapDraftMessageObj.attach?.aid).toBe('fresh-upload');
		});

		it('does not discard an expired attachment when the original file is unavailable', async () => {
			const editor = {
				...generateEditor({ action: 'new' }),
				unsavedAttachments: [
					{
						filename: 'external.pdf',
						aid: 'expired-upload',
						contentType: 'application/pdf',
						size: 10,
						isInline: false
					}
				]
			} as MailsEditorV2;
			const missing = fault('mail.NO_SUCH_UPLOAD', 'uploadId', 'expired-upload');
			const save = vi.spyOn(saveDraftApi, 'saveDraftSoapApi').mockResolvedValueOnce(missing);
			expect(await saveDraftEmailStoreAction({ editor })).toEqual(missing);
			expect(save).toHaveBeenCalledTimes(1);
		});

		it('recovers the expired attachment and the deleted draft in the same save', async () => {
			const sourceFile = new File(['invoice data'], 'invoice.pdf', { type: 'application/pdf' });
			const editor = {
				...generateEditor({ action: 'new' }),
				did: '1002',
				unsavedAttachments: [
					{
						filename: sourceFile.name,
						aid: 'expired-upload',
						uploadId: 'local-1',
						sourceFile,
						contentType: sourceFile.type,
						size: sourceFile.size,
						isInline: false
					}
				]
			} as MailsEditorV2;
			const save = vi
				.spyOn(saveDraftApi, 'saveDraftSoapApi')
				.mockResolvedValueOnce(fault('mail.NO_SUCH_UPLOAD', 'uploadId', 'expired-upload'))
				.mockResolvedValueOnce(fault('mail.NO_SUCH_MSG', 'itemId', '1002'))
				.mockResolvedValueOnce({});
			vi.spyOn(uploadFile, 'uploadFileApi').mockResolvedValueOnce({ aid: 'fresh-upload' });
			await saveDraftEmailStoreAction({ editor });
			expect(save).toHaveBeenCalledTimes(3);
			expect(save.mock.calls[2][0].soapDraftMessageObj.id).toBeUndefined();
			expect(save.mock.calls[2][0].soapDraftMessageObj.attach?.aid).toBe('fresh-upload');
		});
	});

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
