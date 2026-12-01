/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { act, screen } from '@testing-library/react';
import { ParticipantRole } from '@zextras/carbonio-ui-commons';

import { attachmentWords } from '../../check-subject-attachment';
import { useSendHandlers } from '../use-send-handlers';
import { setupHook } from '@test-setup';
import { createSoapAPIInterceptor } from '@test-utils/network/msw/create-api-interceptor';
import {
	createSoapAPIInterceptorWithError,
	generateCompleteMessageFromAPI
} from '__test__/generators/api';
import { setupEditorStore } from '__test__/generators/editor-store';
import { anUnsavedAttachment, generateNewEditor } from '__test__/generators/editors';
import { useEditorsStore } from 'store/editor';
import { UnsavedAttachment } from 'types/attachments';

const interceptSaveDraftSuccess = (): void => {
	createSoapAPIInterceptor('SaveDraft', { m: [generateCompleteMessageFromAPI({ id: '123' })] });
};

const NOT_SENT_MESSAGE = 'messages.snackbar.message_not_sent_reason';

const setupSendableEditor = (): string => {
	const editor = generateNewEditor({
		id: 'sendable-editor',
		subject: 'Report',
		recipients: {
			to: [{ type: ParticipantRole.TO, address: 'to@demo.com' }],
			cc: [],
			bcc: []
		}
	});
	setupEditorStore({ editors: [editor] });
	return editor.id;
};

const NO_ATTACHMENTS_WARNING = 'messages.modal.send_anyway.no_attachments';

const uploadedAttachment = (): UnsavedAttachment => ({
	...anUnsavedAttachment(),
	aid: 'upload-id',
	uploadStatus: { status: 'completed' }
});

const setupEditorWithAttachmentKeyword = (unsavedAttachments: Array<UnsavedAttachment>): string => {
	const editor = generateNewEditor({
		id: 'editor-1',
		subject: 'Report',
		text: { plainText: `Please find the report ${attachmentWords[0]}.`, richText: '' },
		savedAttachments: [],
		unsavedAttachments
	});
	setupEditorStore({ editors: [editor] });
	return editor.id;
};

describe('useSendHandlers', () => {
	it('should not show the missing attachment warning on send later when a file is uploaded but the draft is not saved yet', async () => {
		interceptSaveDraftSuccess();
		const editorId = setupEditorWithAttachmentKeyword([uploadedAttachment()]);
		const scheduledTime = Date.now() + 60 * 60 * 1000;
		const { result } = setupHook(useSendHandlers, { initialProps: [editorId] });

		await act(async () => {
			result.current.onSendLaterClick(scheduledTime);
		});

		expect(screen.queryByText(NO_ATTACHMENTS_WARNING)).not.toBeInTheDocument();
		expect(useEditorsStore.getState().editors[editorId].autoSendTime).toBe(scheduledTime);
	});

	it('should show the missing attachment warning on send later when no file is attached', async () => {
		const editorId = setupEditorWithAttachmentKeyword([]);
		const { result } = setupHook(useSendHandlers, { initialProps: [editorId] });

		await act(async () => {
			result.current.onSendLaterClick(Date.now() + 60 * 60 * 1000);
		});

		expect(screen.getByText(NO_ATTACHMENTS_WARNING)).toBeInTheDocument();
	});
});

describe('useSendHandlers closing of the composer', () => {
	describe('on send', () => {
		it('closes the composer when the send started', async () => {
			const editorId = setupSendableEditor();
			const closeController = vi.fn();
			const { result } = setupHook(useSendHandlers, { initialProps: [editorId, closeController] });

			await act(async () => {
				result.current.onSendClick();
			});

			expect(useEditorsStore.getState().editors[editorId].sendProcessStatus?.status).toBe(
				'running'
			);
			expect(closeController).toHaveBeenCalledTimes(1);
		});

		it('keeps the composer open and tells why when the send did not start', async () => {
			const editorId = setupSendableEditor();
			// e.g. a draft save started while the confirmation modal was open
			useEditorsStore.getState().setDraftSaveProcessStatus(editorId, { status: 'running' });
			const closeController = vi.fn();
			const { result } = setupHook(useSendHandlers, { initialProps: [editorId, closeController] });

			await act(async () => {
				result.current.onSendClick();
			});

			expect(useEditorsStore.getState().editors[editorId].sendProcessStatus).toBeUndefined();
			expect(closeController).not.toHaveBeenCalled();
			expect(await screen.findByText(NOT_SENT_MESSAGE)).toBeVisible();
		});
	});

	describe('on send later', () => {
		const scheduledTime = Date.now() + 60 * 60 * 1000;

		it('closes the composer once the draft with the scheduled time is saved', async () => {
			interceptSaveDraftSuccess();
			const editorId = setupSendableEditor();
			const closeController = vi.fn();
			const { result } = setupHook(useSendHandlers, { initialProps: [editorId, closeController] });

			await act(async () => {
				result.current.onSendLaterClick(scheduledTime);
			});
			await vi.waitFor(() => expect(closeController).toHaveBeenCalledTimes(1));

			expect(useEditorsStore.getState().editors[editorId].autoSendTime).toBe(scheduledTime);
		});

		it('keeps the composer open and drops the scheduled time when the save fails', async () => {
			createSoapAPIInterceptorWithError('SaveDraft');
			const editorId = setupSendableEditor();
			const closeController = vi.fn();
			const { result } = setupHook(useSendHandlers, { initialProps: [editorId, closeController] });

			await act(async () => {
				result.current.onSendLaterClick(scheduledTime);
			});
			await vi.waitFor(() =>
				expect(useEditorsStore.getState().editors[editorId].draftSaveProcessStatus?.status).toBe(
					'aborted'
				)
			);

			expect(closeController).not.toHaveBeenCalled();
			expect(useEditorsStore.getState().editors[editorId].autoSendTime).toBeUndefined();
		});

		it('keeps the composer open and tells why when the draft cannot be saved', async () => {
			const editorId = setupSendableEditor();
			useEditorsStore
				.getState()
				.setSendProcessStatus(editorId, { status: 'running', cancel: vi.fn() });
			const closeController = vi.fn();
			const { result } = setupHook(useSendHandlers, { initialProps: [editorId, closeController] });

			await act(async () => {
				result.current.onSendLaterClick(scheduledTime);
			});

			expect(closeController).not.toHaveBeenCalled();
			expect(useEditorsStore.getState().editors[editorId].autoSendTime).toBeUndefined();
			expect(await screen.findByText(NOT_SENT_MESSAGE)).toBeVisible();
		});
	});
});
