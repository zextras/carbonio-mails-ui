/*
 * SPDX-FileCopyrightText: 2025 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { saveDraftSoapApi } from 'api/save-draft-soap-api';
import { uploadFileApi } from 'api/upload-file-api';
import { API_REQUEST_STATUS } from 'constants/index';
import { publishQuotaChangedEvent } from 'event-bus/publish-event';
import { normalizeMailMessageFromSoap } from 'normalizations/normalize-message';
import { createSoapDraftRequestFromEditor } from 'store/editor/editor-transformations';
import { useEditorsStore } from 'store/editor/store';
import { updateMessages, updateMessageStatus } from 'store/emails/store';
import { getCompleteMessageId } from 'store/utils';
import { MailsEditorV2 } from 'types/editor';
import { MailAttachment } from 'types/soap/save-draft';

type SaveDraftEmailStoreAction = {
	editor: MailsEditorV2;
	signal?: AbortSignal;
	attach?: MailAttachment;
};

const matchesMessageId = (messageId: string | undefined, faultId: unknown): boolean =>
	!!messageId &&
	(typeof faultId === 'string' || typeof faultId === 'number') &&
	getCompleteMessageId(messageId) === getCompleteMessageId(String(faultId));

async function saveDraftWithRecovery({
	editor,
	signal
}: SaveDraftEmailStoreAction): ReturnType<typeof saveDraftSoapApi> {
	const initialEditor = useEditorsStore.getState().editors[editor.id];
	const attachmentKeys = (value: MailsEditorV2): string =>
		JSON.stringify([
			value.savedAttachments.map((attachment) => [attachment.messageId, attachment.partName]),
			value.unsavedAttachments.map(
				(attachment) => attachment.uploadId ?? attachment.aid ?? attachment.mid
			)
		]);
	const canRetry = (): boolean => {
		const current = useEditorsStore.getState().editors[editor.id];
		return (
			!signal?.aborted &&
			(!initialEditor ||
				(!!current &&
					current.did === initialEditor.did &&
					current.subject === initialEditor.subject &&
					current.text === initialEditor.text &&
					current.recipients === initialEditor.recipients &&
					current.identityId === initialEditor.identityId &&
					attachmentKeys(current) === attachmentKeys(initialEditor)))
		);
	};
	const save = (value: MailsEditorV2): ReturnType<typeof saveDraftSoapApi> =>
		saveDraftSoapApi({ soapDraftMessageObj: createSoapDraftRequestFromEditor(value), signal });
	let draft = editor;
	let result = await save(draft);
	let replacedDraft = false;
	let refreshedUploads = false;

	// Retry only faults that identify the missing draft or a locally recoverable upload.
	while (result.Fault && canRetry()) {
		const error = result.Fault.Detail?.Error;
		const args = Array.isArray(error?.a) ? error.a : [];
		const itemId = args.find((arg: { n: string }) => arg.n === 'itemId')?._content;
		const expiredAid = args.find((arg: { n: string }) => arg.n === 'uploadId')?._content;
		if (
			error?.Code === 'mail.NO_SUCH_MSG' &&
			!replacedDraft &&
			matchesMessageId(draft.did, itemId) &&
			!draft.savedAttachments.some((attachment) => matchesMessageId(attachment.messageId, itemId))
		) {
			// A deleted draft cannot be updated; keep the editor content and create a new draft.
			replacedDraft = true;
			draft = { ...draft, did: undefined };
		} else if (
			error?.Code === 'mail.NO_SUCH_UPLOAD' &&
			!refreshedUploads &&
			draft.unsavedAttachments.some(
				(attachment) => attachment.aid === expiredAid && attachment.sourceFile
			)
		) {
			refreshedUploads = true;
			try {
				// The recovery attempt must finish before retrying the SOAP request.
				// eslint-disable-next-line no-await-in-loop
				const attachments = await Promise.all(
					draft.unsavedAttachments.map(async (attachment) => {
						if (!attachment.aid || !attachment.sourceFile) {
							return attachment;
						}
						const { aid } = await uploadFileApi(attachment.sourceFile);
						if (!aid || aid === 'no aid found') {
							throw new Error('Attachment upload returned no ID');
						}
						if (attachment.uploadId) {
							useEditorsStore
								.getState()
								.setAttachmentUploadCompleted(editor.id, attachment.uploadId, aid);
						}
						return { ...attachment, aid };
					})
				);
				draft = { ...draft, unsavedAttachments: attachments };
			} catch {
				// Leave attachments in the editor so the user can retry or reattach them.
				return result;
			}
		} else {
			return result;
		}
		if (!canRetry()) {
			return result;
		}
		// Each retry depends on the fault returned by the previous attempt.
		// eslint-disable-next-line no-await-in-loop
		result = await save(draft);
	}
	return result;
}

export async function saveDraftEmailStoreAction({
	editor,
	signal
}: SaveDraftEmailStoreAction): ReturnType<typeof saveDraftSoapApi> {
	const result = await saveDraftWithRecovery({ editor, signal });
	if (result.m)
		result.m.forEach((message) => {
			const normalizedMessage = normalizeMailMessageFromSoap({
				m: message,
				html: editor.isRichText
			});
			updateMessages([normalizedMessage]);
			updateMessageStatus(normalizedMessage.id, API_REQUEST_STATUS.fulfilled);
		});
	publishQuotaChangedEvent(editor.size);
	return result;
}
