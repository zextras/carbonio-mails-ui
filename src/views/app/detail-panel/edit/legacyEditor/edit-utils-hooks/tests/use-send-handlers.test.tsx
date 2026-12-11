/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { act, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';

import { attachmentWords } from '../../check-subject-attachment';
import { aFailingSaveDraft, aSuccessfullSaveDraft } from '../../tests/utils/utils';
import { useSendHandlers } from '../use-send-handlers';
import { setupHook } from '@test-setup';
import {
	createAPIInterceptor,
	createSoapAPIInterceptor
} from '@test-utils/network/msw/create-api-interceptor';
import { setupEditorStore } from '__test__/generators/editor-store';
import { anUnsavedAttachment, generateNewEditor } from '__test__/generators/editors';
import { getSetupServer } from '__test__/vitest-setup';
import { useEditorsStore } from 'store/editor';
import { useSaveDraftFromEditor } from 'store/editor/hooks/save-draft';
import { UnsavedAttachment } from 'types/attachments';
import { SaveDraftRequest } from 'types/soap/save-draft';
import { createEditBoard } from 'views/app/detail-panel/edit/edit-view-board';

vi.mock('views/app/detail-panel/edit/edit-view-board', () => ({
	createEditBoard: vi.fn()
}));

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

const NOT_SCHEDULED_ERROR = 'messages.snackbar.send_later_not_scheduled';
const SCHEDULED_TIME = new Date('2030-01-01T10:00:00Z').getTime();

const setupEditorReadyToSchedule = (): string => {
	const editor = generateNewEditor({
		id: 'editor-1',
		subject: 'Report',
		text: { plainText: 'Hello', richText: '' },
		savedAttachments: [],
		unsavedAttachments: []
	});
	setupEditorStore({ editors: [editor] });
	return editor.id;
};

const aSaveDraftNetworkError = (): void => {
	getSetupServer().use(http.post('/service/soap/SaveDraftRequest', () => HttpResponse.error()));
};

// closing the board unmounts the editor, as in the app, before the editor is deleted
const setupSendHandlersClosedByBoard = (
	editorId: string
): { result: { current: ReturnType<typeof useSendHandlers> }; closeController: () => void } => {
	let unmountHook = (): void => undefined;
	const closeController = vi.fn(() => unmountHook());
	const { result, unmount } = setupHook(useSendHandlers, {
		initialProps: [editorId, closeController]
	});
	unmountHook = unmount;
	return { result, closeController };
};

describe('useSendHandlers', () => {
	describe('send later', () => {
		it('should delete the editor once the draft is saved with the scheduled time', async () => {
			const saveDraftRequest = aSuccessfullSaveDraft();
			const editorId = setupEditorReadyToSchedule();
			const { result, closeController } = setupSendHandlersClosedByBoard(editorId);

			await act(async () => {
				result.current.onSendLaterClick(SCHEDULED_TIME);
			});
			const request = await saveDraftRequest;
			await act(async () => {
				await vi.advanceTimersByTimeAsync(100);
			});

			expect(request.m.autoSendTime).toBe(SCHEDULED_TIME);
			expect(closeController).toHaveBeenCalledTimes(1);
			expect(useEditorsStore.getState().editors[editorId]).toBeUndefined();
			expect(createEditBoard).not.toHaveBeenCalled();
		});

		it.each([
			['the server replies with a fault', aFailingSaveDraft],
			['the request fails', aSaveDraftNetworkError]
		])(
			'should reopen the editor once and say the message was not scheduled when %s',
			async (_, setupFailure) => {
				setupFailure();
				const editorId = setupEditorReadyToSchedule();
				const { result } = setupHook(useSendHandlers, { initialProps: [editorId, vi.fn()] });

				await act(async () => {
					result.current.onSendLaterClick(SCHEDULED_TIME);
				});
				await act(async () => {
					await vi.advanceTimersByTimeAsync(100);
				});

				expect(createEditBoard).toHaveBeenCalledTimes(1);
				expect(createEditBoard).toHaveBeenCalledWith({
					action: 'resume',
					actionTargetId: editorId
				});
				expect(useEditorsStore.getState().editors[editorId].autoSendTime).toBeUndefined();
				expect(await screen.findByText(NOT_SCHEDULED_ERROR)).toBeVisible();
			}
		);

		it('should not schedule the message with the next draft save after a failed one', async () => {
			aSaveDraftNetworkError();
			const editorId = setupEditorReadyToSchedule();
			const { result } = setupHook(useSendHandlers, { initialProps: [editorId, vi.fn()] });

			await act(async () => {
				result.current.onSendLaterClick(SCHEDULED_TIME);
			});
			await act(async () => {
				await vi.advanceTimersByTimeAsync(100);
			});
			const nextSaveDraftRequest = aSuccessfullSaveDraft();
			await act(async () => {
				await vi.advanceTimersByTimeAsync(60_000);
			});
			const request = await Promise.race([
				nextSaveDraftRequest,
				vi.advanceTimersByTimeAsync(1000).then((): undefined => undefined)
			]);

			expect(request).toBeDefined();
			expect(request?.m.autoSendTime).toBeUndefined();
		});

		it('should schedule the message when closing the board saves the draft too', async () => {
			const saveDraftRequest = aSuccessfullSaveDraft();
			const editorId = setupEditorReadyToSchedule();
			// the legacy editor saves a dirty draft when it unmounts, after the board is closed
			const { result: closingSave, unmount: unmountClosingSave } = setupHook(
				useSaveDraftFromEditor,
				{ initialProps: [editorId] }
			);
			let unmountHook = (): void => undefined;
			const closeController = vi.fn(() => {
				const { immediateSaveDraft } = closingSave.current;
				queueMicrotask(immediateSaveDraft);
				unmountClosingSave();
				unmountHook();
			});
			const { result, unmount } = setupHook(useSendHandlers, {
				initialProps: [editorId, closeController]
			});
			unmountHook = unmount;

			await act(async () => {
				result.current.onSendLaterClick(SCHEDULED_TIME);
			});
			const request = await saveDraftRequest;
			await act(async () => {
				await vi.advanceTimersByTimeAsync(100);
			});

			expect(request.m.autoSendTime).toBe(SCHEDULED_TIME);
			expect(createEditBoard).not.toHaveBeenCalled();
			expect(useEditorsStore.getState().editors[editorId]).toBeUndefined();
		});

		it('should keep the board open and say the message was not scheduled when the draft cannot be saved', async () => {
			const saveDraftApi = createAPIInterceptor(
				'post',
				'/service/soap/SaveDraftRequest',
				HttpResponse.json({})
			);
			const editor = generateNewEditor({
				id: 'editor-1',
				subject: 'Report',
				text: { plainText: 'Hello', richText: '' },
				savedAttachments: [],
				unsavedAttachments: [{ ...uploadedAttachment(), uploadStatus: { status: 'aborted' } }]
			});
			setupEditorStore({ editors: [editor] });
			const closeController = vi.fn();
			const { result } = setupHook(useSendHandlers, {
				initialProps: [editor.id, closeController]
			});

			await act(async () => {
				result.current.onSendLaterClick(SCHEDULED_TIME);
			});
			await act(async () => {
				await vi.advanceTimersByTimeAsync(100);
			});

			expect(saveDraftApi.getCalledTimes()).toBe(0);
			expect(closeController).not.toHaveBeenCalled();
			expect(createEditBoard).not.toHaveBeenCalled();
			expect(useEditorsStore.getState().editors[editor.id].autoSendTime).toBeUndefined();
			expect(await screen.findByText(NOT_SCHEDULED_ERROR)).toBeVisible();
		});

		it('should reopen the editor when the save started after a running one fails', async () => {
			aSaveDraftNetworkError();
			const editorId = setupEditorReadyToSchedule();
			useEditorsStore.getState().setDraftSaveProcessStatus(editorId, { status: 'running' });
			const { result } = setupHook(useSendHandlers, { initialProps: [editorId, vi.fn()] });

			await act(async () => {
				result.current.onSendLaterClick(SCHEDULED_TIME);
			});
			act(() => {
				useEditorsStore.getState().setDraftSaveProcessStatus(editorId, {
					status: 'completed',
					lastSaveTimestamp: new Date()
				});
			});
			await act(async () => {
				await vi.advanceTimersByTimeAsync(100);
			});

			expect(createEditBoard).toHaveBeenCalledTimes(1);
			expect(useEditorsStore.getState().editors[editorId].autoSendTime).toBeUndefined();
			expect(await screen.findByText(NOT_SCHEDULED_ERROR)).toBeVisible();
		});

		it('should save the scheduled time after a draft save already running ends', async () => {
			const saveDraftRequest = aSuccessfullSaveDraft();
			const editorId = setupEditorReadyToSchedule();
			useEditorsStore.getState().setDraftSaveProcessStatus(editorId, { status: 'running' });
			const { result } = setupSendHandlersClosedByBoard(editorId);

			await act(async () => {
				result.current.onSendLaterClick(SCHEDULED_TIME);
			});
			act(() => {
				useEditorsStore.getState().setDraftSaveProcessStatus(editorId, {
					status: 'completed',
					lastSaveTimestamp: new Date()
				});
			});
			const request = await Promise.race([
				saveDraftRequest,
				vi.advanceTimersByTimeAsync(1000).then((): undefined => undefined)
			]);
			await act(async () => {
				await vi.advanceTimersByTimeAsync(100);
			});

			expect(request?.m.autoSendTime).toBe(SCHEDULED_TIME);
			expect(useEditorsStore.getState().editors[editorId]).toBeUndefined();
		});
	});

	it('should not show the missing attachment warning on send later when a file is uploaded but the draft is not saved yet', async () => {
		const saveDraftRequest = createSoapAPIInterceptor<SaveDraftRequest>('SaveDraft');
		const editorId = setupEditorWithAttachmentKeyword([uploadedAttachment()]);
		const scheduledTime = Date.now() + 60 * 60 * 1000;
		const { result } = setupHook(useSendHandlers, { initialProps: [editorId] });

		await act(async () => {
			result.current.onSendLaterClick(scheduledTime);
		});

		expect(screen.queryByText(NO_ATTACHMENTS_WARNING)).not.toBeInTheDocument();
		expect((await saveDraftRequest).m.autoSendTime).toBe(scheduledTime);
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
