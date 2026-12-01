/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';

import { generateCompleteMessageFromAPI } from '../../../../__test__/generators/api';
import { getSetupServer } from '../../../../__test__/vitest-setup';
import { generateNewMessageEditor } from '../../editor-generators';
import { useEditorsStore } from '../../store';
import { useEditorAttachments } from '../attachments';
import { useSaveDraftFromEditor } from '../save-draft';
import { getEditor } from 'store/editor/hooks/editors';
import { SavedAttachment, UnsavedAttachment } from 'types/attachments';

const savedAttachment: SavedAttachment = {
	messageId: '123',
	partName: '2',
	filename: 'old.png',
	contentType: 'image/png',
	size: 100,
	isInline: false
};

const unsavedAttachment: UnsavedAttachment = {
	uploadId: 'u1',
	aid: 'aid-u1',
	filename: 'new.png',
	contentType: 'image/png',
	size: 300,
	isInline: false,
	uploadStatus: { status: 'completed' }
};

/**
 * The server answers every SaveDraft with a draft holding the "old.png" attachment.
 * The first answer is held until `releaseFirstResponse` is called.
 */
const setupServer = (): { releaseFirstResponse: () => void; getRequestsCount: () => number } => {
	const { promise: firstResponseGate, resolve: releaseFirstResponse } =
		Promise.withResolvers<void>();
	let requestsCount = 0;
	const message = generateCompleteMessageFromAPI({ id: '123' });
	message.mp = [{ part: '2', ct: 'image/png', filename: 'old.png', cd: 'attachment' }];
	getSetupServer().use(
		http.post('/service/soap/SaveDraftRequest', async () => {
			requestsCount += 1;
			if (requestsCount === 1) {
				await firstResponseGate;
			}
			return HttpResponse.json({ Body: { SaveDraftResponse: { m: [message] } } });
		})
	);
	return { releaseFirstResponse, getRequestsCount: () => requestsCount };
};

const setupEditor = (): string => {
	const editor = generateNewMessageEditor();
	editor.savedAttachments = [savedAttachment];
	useEditorsStore.getState().addEditor(editor.id, editor);
	return editor.id;
};

const saveStatus = (editorId: string): string | undefined =>
	getEditor({ id: editorId })?.draftSaveProcessStatus?.status;

describe('draft save while the user changes the editor', () => {
	it('does not bring back an attachment removed while the save is in flight', async () => {
		const editorId = setupEditor();
		const { releaseFirstResponse, getRequestsCount } = setupServer();
		const { result: save } = renderHook(() => useSaveDraftFromEditor(editorId));
		const { result: attachments } = renderHook(() => useEditorAttachments(editorId));

		act(() => save.current.immediateSaveDraft());
		await waitFor(() => expect(getRequestsCount()).toBe(1));
		act(() => attachments.current.removeSavedAttachment('2'));
		releaseFirstResponse();
		await waitFor(() => expect(saveStatus(editorId)).toBe('completed'));

		expect(getEditor({ id: editorId })?.savedAttachments).toEqual([]);
	});

	it('does not lose an upload started while the save is in flight', async () => {
		const editorId = setupEditor();
		const { releaseFirstResponse, getRequestsCount } = setupServer();
		const { result: save } = renderHook(() => useSaveDraftFromEditor(editorId));

		act(() => save.current.immediateSaveDraft());
		await waitFor(() => expect(getRequestsCount()).toBe(1));
		act(() =>
			useEditorsStore.getState().addUnsavedAttachment(editorId, {
				...unsavedAttachment,
				aid: undefined,
				uploadStatus: { status: 'running', progress: 10 }
			})
		);
		releaseFirstResponse();
		await waitFor(() => expect(saveStatus(editorId)).toBe('completed'));

		expect(getEditor({ id: editorId })?.unsavedAttachments).toHaveLength(1);
		expect(getEditor({ id: editorId })?.unsavedAttachments[0].uploadId).toBe('u1');
	});

	it('keeps the uploads which are not part of the request after the save', async () => {
		const editorId = setupEditor();
		const { releaseFirstResponse, getRequestsCount } = setupServer();
		useEditorsStore.getState().addUnsavedAttachment(editorId, unsavedAttachment);
		useEditorsStore.getState().addUnsavedAttachment(editorId, {
			...unsavedAttachment,
			uploadId: 'u2',
			aid: undefined,
			uploadStatus: { status: 'running', progress: 10 }
		});
		useEditorsStore.getState().addUnsavedAttachment(editorId, {
			...unsavedAttachment,
			uploadId: 'u3',
			aid: undefined,
			uploadStatus: { status: 'aborted', abortReason: 'network' }
		});
		const { result: save } = renderHook(() => useSaveDraftFromEditor(editorId));

		act(() => save.current.immediateSaveDraft());
		await waitFor(() => expect(getRequestsCount()).toBe(1));
		releaseFirstResponse();
		await waitFor(() => expect(saveStatus(editorId)).toBe('completed'));

		expect(getEditor({ id: editorId })?.unsavedAttachments.map((att) => att.uploadId)).toEqual([
			'u2',
			'u3'
		]);
	});

	it('turns the uploads sent with the request into saved attachments', async () => {
		const editorId = setupEditor();
		const { releaseFirstResponse, getRequestsCount } = setupServer();
		useEditorsStore.getState().addUnsavedAttachment(editorId, unsavedAttachment);
		const { result: save } = renderHook(() => useSaveDraftFromEditor(editorId));

		act(() => save.current.immediateSaveDraft());
		await waitFor(() => expect(getRequestsCount()).toBe(1));
		releaseFirstResponse();
		await waitFor(() => expect(saveStatus(editorId)).toBe('completed'));

		expect(getEditor({ id: editorId })?.unsavedAttachments).toEqual([]);
		expect(getEditor({ id: editorId })?.savedAttachments).toHaveLength(1);
	});

	it('does not bring back an inline image deleted from the body while the save is in flight', async () => {
		const { promise: gate, resolve: releaseResponse } = Promise.withResolvers<void>();
		let requestsCount = 0;
		const message = generateCompleteMessageFromAPI({ id: '123' });
		message.mp = [
			{ part: '2', ct: 'image/png', filename: 'image.png', cd: 'inline', ci: '<c1@carbonio>' }
		];
		getSetupServer().use(
			http.post('/service/soap/SaveDraftRequest', async () => {
				requestsCount += 1;
				await gate;
				return HttpResponse.json({ Body: { SaveDraftResponse: { m: [message] } } });
			})
		);
		const editor = generateNewMessageEditor();
		editor.unsavedAttachments = [
			{
				uploadId: 'u-inline',
				aid: 'aid-inline',
				filename: 'image.png',
				contentType: 'image/png',
				size: 300,
				isInline: true,
				contentId: 'c1@carbonio',
				uploadStatus: { status: 'completed' }
			}
		];
		useEditorsStore.getState().addEditor(editor.id, editor);
		const { result: save } = renderHook(() => useSaveDraftFromEditor(editor.id));
		const { result: attachments } = renderHook(() => useEditorAttachments(editor.id));

		act(() => save.current.immediateSaveDraft());
		await waitFor(() => expect(requestsCount).toBe(1));
		// what the composer does when the image is deleted from the body
		act(() => attachments.current.discardInlineAttachments(['cid:c1@carbonio']));
		releaseResponse();
		await waitFor(() => expect(saveStatus(editor.id)).toBe('completed'));

		expect(getEditor({ id: editor.id })?.savedAttachments).toEqual([]);
		expect(getEditor({ id: editor.id })?.unsavedAttachments).toEqual([]);
	});

	describe('a save requested while another one is running', () => {
		it('notifies its callback without a new request when nothing changed in the meantime', async () => {
			const editorId = setupEditor();
			const { releaseFirstResponse, getRequestsCount } = setupServer();
			const { result: save } = renderHook(() => useSaveDraftFromEditor(editorId));
			const onComplete = vi.fn();

			act(() => save.current.immediateSaveDraft());
			await waitFor(() => expect(getRequestsCount()).toBe(1));
			act(() => save.current.immediateSaveDraft({ onComplete }));
			expect(onComplete).not.toHaveBeenCalled();
			releaseFirstResponse();

			await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
			expect(getRequestsCount()).toBe(1);
		});

		it('is executed when the running one ends if the editor changed in the meantime', async () => {
			const editorId = setupEditor();
			const { releaseFirstResponse, getRequestsCount } = setupServer();
			const { result: save } = renderHook(() => useSaveDraftFromEditor(editorId));
			const onComplete = vi.fn();

			act(() => save.current.immediateSaveDraft());
			await waitFor(() => expect(getRequestsCount()).toBe(1));
			act(() => useEditorsStore.getState().setIsDirty(editorId, true));
			act(() => save.current.immediateSaveDraft({ onComplete }));
			expect(getRequestsCount()).toBe(1);
			expect(onComplete).not.toHaveBeenCalled();
			releaseFirstResponse();

			await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
			expect(getRequestsCount()).toBe(2);
		});

		it('is merged with the other requests queued in the meantime', async () => {
			const editorId = setupEditor();
			const { releaseFirstResponse, getRequestsCount } = setupServer();
			const { result: save } = renderHook(() => useSaveDraftFromEditor(editorId));
			const firstCallback = vi.fn();
			const secondCallback = vi.fn();

			act(() => save.current.immediateSaveDraft());
			await waitFor(() => expect(getRequestsCount()).toBe(1));
			act(() => useEditorsStore.getState().setIsDirty(editorId, true));
			act(() => save.current.immediateSaveDraft({ onComplete: firstCallback }));
			act(() => save.current.immediateSaveDraft({ onComplete: secondCallback }));
			releaseFirstResponse();

			await waitFor(() => expect(secondCallback).toHaveBeenCalledTimes(1));
			expect(firstCallback).toHaveBeenCalledTimes(1);
			expect(getRequestsCount()).toBe(2);
		});
	});

	describe('dirty flag', () => {
		it('stays set when the editor changed while the save was in flight', async () => {
			const editorId = setupEditor();
			const { releaseFirstResponse, getRequestsCount } = setupServer();
			const { result: save } = renderHook(() => useSaveDraftFromEditor(editorId));
			useEditorsStore.getState().setIsDirty(editorId, true);

			act(() => save.current.immediateSaveDraft());
			await waitFor(() => expect(getRequestsCount()).toBe(1));
			act(() => useEditorsStore.getState().setIsDirty(editorId, true));
			releaseFirstResponse();
			await waitFor(() => expect(saveStatus(editorId)).toBe('completed'));

			expect(getEditor({ id: editorId })?.isDirty).toBe(true);
		});

		it('is cleared when the save covers all the changes', async () => {
			const editorId = setupEditor();
			const { releaseFirstResponse, getRequestsCount } = setupServer();
			const { result: save } = renderHook(() => useSaveDraftFromEditor(editorId));
			useEditorsStore.getState().setIsDirty(editorId, true);

			act(() => save.current.immediateSaveDraft());
			await waitFor(() => expect(getRequestsCount()).toBe(1));
			releaseFirstResponse();
			await waitFor(() => expect(saveStatus(editorId)).toBe('completed'));

			expect(getEditor({ id: editorId })?.isDirty).toBe(false);
		});
	});

	describe('while the message is being sent', () => {
		it('does not save the draft, otherwise it would consume the uploads the send has to attach', async () => {
			const editorId = setupEditor();
			const { releaseFirstResponse, getRequestsCount } = setupServer();
			releaseFirstResponse();
			useEditorsStore.getState().addUnsavedAttachment(editorId, unsavedAttachment);
			useEditorsStore
				.getState()
				.setSendProcessStatus(editorId, { status: 'running', cancel: vi.fn() });
			const { result: save } = renderHook(() => useSaveDraftFromEditor(editorId));

			act(() => save.current.immediateSaveDraft());
			const { promise: pause, resolve: endPause } = Promise.withResolvers<void>();
			setTimeout(endPause, 300);
			await pause;

			expect(getRequestsCount()).toBe(0);
			expect(getEditor({ id: editorId })?.unsavedAttachments).toHaveLength(1);
		});

		it('saves again when the send has been canceled', async () => {
			const editorId = setupEditor();
			const { releaseFirstResponse, getRequestsCount } = setupServer();
			releaseFirstResponse();
			useEditorsStore
				.getState()
				.setSendProcessStatus(editorId, { status: 'running', cancel: vi.fn() });
			useEditorsStore
				.getState()
				.setSendProcessStatus(editorId, { status: 'aborted', abortReason: 'canceled' });
			const { result: save } = renderHook(() => useSaveDraftFromEditor(editorId));

			act(() => save.current.immediateSaveDraft());

			await waitFor(() => expect(getRequestsCount()).toBe(1));
		});
	});
});
