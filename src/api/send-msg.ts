/*
 * SPDX-FileCopyrightText: 2025 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { soapFetchV2 } from '@zextras/carbonio-ui-soap-lib';

import { publishQuotaChangedEvent } from 'event-bus/publish-event';
import { buildSavedAttachments } from 'helpers/attachments';
import { getIdentityDescriptor } from 'helpers/identities';
import { normalizeMailMessageFromSoap } from 'normalizations/normalize-message';
import { getCertificatesPassword } from 'store/certificates/certificate';
import { createSoapSendMsgRequestFromEditor } from 'store/editor/editor-transformations';
import { useEditorsStore } from 'store/editor/store';
import { getMessageEmailStoreAction } from 'store/emails/actions/get-message';
import { saveDraftEmailStoreAction } from 'store/emails/actions/save-draft-action';
import { MailsEditorV2 } from 'types/editor';
import { SoapSendMsgFault, SoapSendMsgRequest, SoapSendMsgResponse } from 'types/soap/send-msg';

export async function sendMsgFromEditor({
	editor
}: {
	editor: MailsEditorV2;
}): Promise<SoapSendMsgResponse | SoapSendMsgFault> {
	let preparedEditor = editor;
	if (
		editor.draftSaveProcessStatus?.status === 'aborted' ||
		editor.unsavedAttachments.some((attachment) => attachment.sourceFile && attachment.aid)
	) {
		// Persist or recover temporary attachments before attempting the send operation.
		const saved = await saveDraftEmailStoreAction({ editor });
		if (saved.Fault) {
			return { Fault: saved.Fault };
		}
		if (!saved.m?.[0]) {
			throw new Error('The draft could not be saved before sending');
		}
		const message = normalizeMailMessageFromSoap({
			m: saved.m[0],
			isComplete: true,
			html: editor.isRichText
		});
		const savedAttachments = buildSavedAttachments(message);
		preparedEditor = {
			...editor,
			did: message.id,
			size: message.size,
			unsavedAttachments: [],
			savedAttachments
		};
		const store = useEditorsStore.getState();
		store.setDid(editor.id, message.id);
		store.setSize(editor.id, message.size);
		store.removeUnsavedAttachments(editor.id);
		store.setSavedAttachments(editor.id, savedAttachments);
		store.setDraftSaveProcessStatus(editor.id, {
			status: 'completed',
			lastSaveTimestamp: new Date()
		});
	}
	const msg = createSoapSendMsgRequestFromEditor(preparedEditor);

	const identity = getIdentityDescriptor(editor.identityId);

	const { Body } = await soapFetchV2<SoapSendMsgRequest, { SendMsgResponse: SoapSendMsgResponse }>(
		'SendMsg',
		{
			_jsns: 'urn:zimbraMail',
			m: msg,
			...(editor.isSmimeSign || editor.isSmimeEncrypt
				? {
						encryptionPassword: getCertificatesPassword(),
						encryptionType: 'smime'
					}
				: {}),
			...(editor.isSmimeSign
				? {
						sign: true
					}
				: {}),
			...(editor.isSmimeEncrypt
				? {
						encrypt: true
					}
				: {})
		},
		identity?.ownerAccount ?? undefined
	);
	const response = 'Fault' in Body ? Body : Body.SendMsgResponse;
	const sentMessage = 'Fault' in Body ? undefined : Body.SendMsgResponse?.m?.[0];
	if (sentMessage?.id) {
		getMessageEmailStoreAction({ messageId: sentMessage.id, html: editor.isRichText });
	}
	publishQuotaChangedEvent(editor.size);
	return response;
}
