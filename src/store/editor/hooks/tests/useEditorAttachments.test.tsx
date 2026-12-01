import { renderHook, act, waitFor } from '@testing-library/react';
/*
 * SPDX-FileCopyrightText: 2025 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { generateCompleteMessageFromAPI } from '../../../../__test__/generators/api';
import { generateNewEditor } from '../../../../__test__/generators/editors';
import { generateNewMessageEditor } from '../../editor-generators';
import { useEditorsStore } from '../../store';
import { useEditorAttachments } from '../attachments';
import { mockUploadApiError, mockUploadApiSuccess } from '@test-utils/api/upload-file-api-mocks';
import {
	createSoapAPIInterceptor,
	createSoapAPIInterceptorV2
} from '@test-utils/network/msw/create-api-interceptor';
import { getEditor } from 'store/editor/hooks/editors';
import { SavedAttachment, UnsavedAttachment } from 'types/attachments';
import { SaveDraftRequest, SaveDraftResponse } from 'types/soap/save-draft';
import { BASE_64_CONVERSION_RATE } from 'views/app/detail-panel/edit/editor/edit-utils-hooks/constants';

const extractContentIdFromRequest = (request: SaveDraftRequest): string | undefined => {
	// Magic, trust me
	const match = JSON.stringify(request.m).match(/"ci":\s*"([^"]+)"/);
	return match?.[1];
};
const generateUnsavedStandardAttachment = (
	partial?: Partial<UnsavedAttachment>
): UnsavedAttachment => ({
	contentType: 'image/png',
	filename: 'test.png',
	isInline: false,
	size: 300,
	...partial
});
const generateSavedStandardAttachment = (partial?: Partial<SavedAttachment>): SavedAttachment => ({
	contentId: '',
	contentType: 'image/png',
	filename: 'test.png',
	isInline: false,
	messageId: '1',
	partName: '1.2',
	size: 0,
	...partial
});

describe('useEditorAttachments', () => {
	describe('Remove attachments', () => {
		it('removeUnsavedAttachment', () => {
			const editor = generateNewMessageEditor();
			useEditorsStore.getState().addEditor(editor.id, editor);
			const unsavedAttachment = generateUnsavedStandardAttachment({ uploadId: 'u1' });
			useEditorsStore.getState().addUnsavedAttachment(editor.id, unsavedAttachment);

			const { result } = renderHook(() => useEditorAttachments(editor.id));
			expect(result.current.unsavedStandardAttachments).toHaveLength(1);

			act(() => result.current.removeUnsavedAttachment('u1'));

			expect(result.current.unsavedStandardAttachments).toHaveLength(0);
		});

		it('removeSavedAttachment', () => {
			const editor = generateNewMessageEditor();
			useEditorsStore.getState().addEditor(editor.id, editor);
			const savedAttachment = generateSavedStandardAttachment({ partName: 'p1' });
			useEditorsStore.getState().addSavedAttachment(editor.id, savedAttachment);

			const { result } = renderHook(() => useEditorAttachments(editor.id));

			act(() => result.current.removeSavedAttachment('p1'));
			expect(result.current.savedStandardAttachments).toHaveLength(0);
		});

		it('removeStandardAttachments', () => {
			const editor = generateNewMessageEditor();
			useEditorsStore.getState().addEditor(editor.id, editor);
			const savedAttachment1 = generateSavedStandardAttachment({ partName: 'p1' });
			const savedAttachment2 = generateSavedStandardAttachment({ partName: 'p2' });
			useEditorsStore.getState().addSavedAttachment(editor.id, savedAttachment1);
			useEditorsStore.getState().addSavedAttachment(editor.id, savedAttachment2);

			const { result } = renderHook(() => useEditorAttachments(editor.id));
			expect(result.current.savedStandardAttachments).toHaveLength(2);
			act(() => result.current.removeStandardAttachments());
			expect(result.current.savedStandardAttachments).toHaveLength(0);
		});
	});

	describe('Add uploaded attachment', () => {
		it('addUploadedAttachment', () => {
			const editor = generateNewMessageEditor();
			useEditorsStore.getState().addEditor(editor.id, editor);
			const { result } = renderHook(() => useEditorAttachments(editor.id));
			const att = result.current.addUploadedAttachment({
				attachmentId: 'a1',
				fileName: 'f',
				contentType: 't',
				size: 1
			});
			expect(att.aid).toBe('a1');
		});
	});

	describe('Add inline attachments', () => {
		it('addInlineAttachments should callback save complete with attachment to be added to editor', async () => {
			const editor = generateNewEditor({
				isRichText: true
			});
			useEditorsStore.getState().addEditor(editor.id, editor);
			const attachmentId = 'attachment123';
			const pngImage = new File([''], 'f.png', { type: 'image/png' });
			mockUploadApiSuccess(pngImage, attachmentId);
			const messageId = '123';
			const partName = '1.2';

			const saveDraftRequestPromise = createSoapAPIInterceptorV2<
				SaveDraftRequest,
				SaveDraftResponse
			>('SaveDraft', (request) => {
				const messageResponse = generateCompleteMessageFromAPI({
					id: messageId
				});
				const contentId = extractContentIdFromRequest(request.Body.SaveDraftRequest);
				messageResponse.mp = [
					{
						part: partName,
						ct: 'image/png',
						filename: 'f.png',
						cd: 'inline',
						ci: `<${contentId}>`
					}
				];
				return {
					m: [messageResponse]
				};
			});

			const { result } = renderHook(() => useEditorAttachments(editor.id));

			const onSaveComplete = vi.fn();
			act(() => {
				result.current.addInlineAttachments([pngImage], {
					onSaveComplete
				});
			});
			const saveDraftRequest = await saveDraftRequestPromise;
			const contentId = extractContentIdFromRequest(saveDraftRequest);
			await waitFor(() => {
				expect(onSaveComplete).toHaveBeenCalledWith([
					{
						contentId,
						cidUrl: `cid:${contentId}`,
						downloadServiceUrl: `/service/home/~/?auth=co&id=${messageId}&ci=${encodeURIComponent(contentId)}&part=${partName}`
					}
				]);
			});
		});

		it('keep only inlineAttachments removes unused ones', async () => {
			const editor = generateNewMessageEditor();
			editor.savedAttachments = [
				{
					isInline: true,
					contentId: 'c1',
					partName: 'p1',
					filename: 'firstimage.png',
					contentType: 'image/png',
					size: 10,
					messageId: 'm1'
				},
				{
					isInline: true,
					contentId: 'c2',
					partName: 'p2',
					filename: 'secondimage.jpeg',
					contentType: 'image/jpeg',
					size: 10,
					messageId: 'm1'
				}
			];
			useEditorsStore.getState().addEditor(editor.id, editor);

			const { result } = renderHook(() => useEditorAttachments(editor.id));
			result.current.keepOnlyInlineAttachments(['cid:c1']);
			const updatedEditor = getEditor({ id: editor.id });
			expect(updatedEditor?.savedAttachments).toHaveLength(1);
			expect(updatedEditor?.savedAttachments[0]).toEqual({
				isInline: true,
				contentId: 'c1',
				partName: 'p1',
				filename: 'firstimage.png',
				contentType: 'image/png',
				size: 10,
				messageId: 'm1'
			});
		});

		it('keep only inlineAttachments takes the removed images out of the editor size', () => {
			const editor = generateNewMessageEditor();
			editor.size = 10_000;
			editor.savedAttachments = [
				{
					isInline: true,
					contentId: 'c1',
					partName: 'p1',
					filename: 'kept.png',
					contentType: 'image/png',
					size: 1000,
					messageId: 'm1'
				},
				{
					isInline: true,
					contentId: 'c2',
					partName: 'p2',
					filename: 'removed.png',
					contentType: 'image/png',
					size: 2000,
					messageId: 'm1'
				},
				{
					isInline: true,
					contentId: 'c3',
					partName: 'p3',
					filename: 'removed-too.png',
					contentType: 'image/png',
					size: 1000,
					messageId: 'm1'
				}
			];
			useEditorsStore.getState().addEditor(editor.id, editor);

			const { result } = renderHook(() => useEditorAttachments(editor.id));
			result.current.keepOnlyInlineAttachments(['cid:c1']);

			// the base64 overhead of (2000 + 1000) bytes less than before, the kept image is untouched
			expect(getEditor({ id: editor.id })?.size).toBeCloseTo(
				10_000 - 3000 * BASE_64_CONVERSION_RATE
			);
		});

		it('keep only inlineAttachments leaves the editor size alone when no image is removed', () => {
			const editor = generateNewMessageEditor();
			editor.size = 10_000;
			editor.savedAttachments = [
				{
					isInline: true,
					contentId: 'c1',
					partName: 'p1',
					filename: 'kept.png',
					contentType: 'image/png',
					size: 1000,
					messageId: 'm1'
				}
			];
			useEditorsStore.getState().addEditor(editor.id, editor);

			const { result } = renderHook(() => useEditorAttachments(editor.id));
			result.current.keepOnlyInlineAttachments(['cid:c1']);

			expect(getEditor({ id: editor.id })?.size).toBe(10_000);
		});

		describe('discardInlineAttachments', () => {
			const inlineSaved = (contentId: string, size: number): SavedAttachment =>
				generateSavedStandardAttachment({
					isInline: true,
					contentId,
					partName: `p-${contentId}`,
					size
				});
			const inlineUnsaved = (contentId: string): UnsavedAttachment =>
				generateUnsavedStandardAttachment({
					isInline: true,
					contentId,
					uploadId: `up-${contentId}`,
					aid: `aid-${contentId}`
				});

			it('removes the unsaved and the saved inline attachments of the given images only', () => {
				const editor = generateNewMessageEditor();
				editor.savedAttachments = [inlineSaved('c1', 100), inlineSaved('c2', 100)];
				editor.unsavedAttachments = [
					inlineUnsaved('c3'),
					inlineUnsaved('c4'),
					generateUnsavedStandardAttachment({ uploadId: 'standard' })
				];
				useEditorsStore.getState().addEditor(editor.id, editor);

				const { result } = renderHook(() => useEditorAttachments(editor.id));
				act(() => result.current.discardInlineAttachments(['cid:c1', 'cid:c3']));

				const updatedEditor = getEditor({ id: editor.id });
				expect(updatedEditor?.savedAttachments.map((att) => att.contentId)).toEqual(['c2']);
				expect(updatedEditor?.unsavedAttachments.map((att) => att.uploadId)).toEqual([
					'up-c4',
					'standard'
				]);
			});

			it('takes the discarded saved images out of the editor size', () => {
				const editor = generateNewMessageEditor();
				editor.size = 10_000;
				editor.savedAttachments = [inlineSaved('c1', 1000), inlineSaved('c2', 2000)];
				useEditorsStore.getState().addEditor(editor.id, editor);

				const { result } = renderHook(() => useEditorAttachments(editor.id));
				act(() => result.current.discardInlineAttachments(['cid:c2']));

				expect(getEditor({ id: editor.id })?.size).toBeCloseTo(
					10_000 - 2000 * BASE_64_CONVERSION_RATE
				);
			});
		});
	});

	describe('add standard attachments', () => {
		it('should add the attachment to saved attachment when save draft succeeds', async () => {
			const editor = generateNewMessageEditor();
			useEditorsStore.getState().addEditor(editor.id, editor);
			const { result } = renderHook(() => useEditorAttachments(editor.id));
			const file = new File([''], 'f');

			const messageResponse = generateCompleteMessageFromAPI({
				id: '123'
			});
			messageResponse.mp = [
				{
					part: '1.2',
					ct: 'image/png',
					filename: 'f.png',
					cd: 'attachment'
				}
			];
			const saveDraftRequest = createSoapAPIInterceptor<SaveDraftRequest, SaveDraftResponse>(
				'SaveDraft',
				{
					m: [messageResponse]
				}
			);

			mockUploadApiSuccess(file, 'aid:123');
			result.current.addStandardAttachments([file]);

			await saveDraftRequest;

			await waitFor(() => {
				expect(result.current.savedStandardAttachments).toHaveLength(1);
			});

			expect(result.current.savedStandardAttachments[0]).toEqual({
				contentId: undefined,
				contentType: 'image/png',
				filename: 'f.png',
				isInline: false,
				messageId: '123',
				partName: '1.2',
				size: 0
			});
		});
	});

	describe('remove saved attachment', () => {
		it('takes the removed attachment out of the editor size', () => {
			const editor = generateNewMessageEditor();
			editor.size = 10_000;
			editor.savedAttachments = [
				generateSavedStandardAttachment({ partName: '2', size: 1000 }),
				generateSavedStandardAttachment({ partName: '3', size: 2000 })
			];
			useEditorsStore.getState().addEditor(editor.id, editor);

			const { result } = renderHook(() => useEditorAttachments(editor.id));
			result.current.removeSavedAttachment('3');

			// the base64 overhead of 2000 bytes less than before, the other attachment is untouched
			expect(getEditor({ id: editor.id })?.size).toBeCloseTo(
				10_000 - 2000 * BASE_64_CONVERSION_RATE
			);
			expect(getEditor({ id: editor.id })?.savedAttachments).toHaveLength(1);
		});

		it('never lets the editor size go below zero', () => {
			const editor = generateNewMessageEditor();
			editor.size = 100;
			editor.savedAttachments = [generateSavedStandardAttachment({ partName: '2', size: 1000 })];
			useEditorsStore.getState().addEditor(editor.id, editor);

			const { result } = renderHook(() => useEditorAttachments(editor.id));
			result.current.removeSavedAttachment('2');

			expect(getEditor({ id: editor.id })?.size).toBe(0);
		});

		it('remove all standard attachments takes the saved ones out of the editor size, not the inline images', () => {
			const editor = generateNewMessageEditor();
			editor.size = 10_000;
			editor.savedAttachments = [
				generateSavedStandardAttachment({ partName: '2', size: 1000 }),
				generateSavedStandardAttachment({ partName: '3', size: 2000 }),
				generateSavedStandardAttachment({
					partName: '4',
					size: 5000,
					isInline: true,
					contentId: 'c1'
				})
			];
			useEditorsStore.getState().addEditor(editor.id, editor);

			const { result } = renderHook(() => useEditorAttachments(editor.id));
			result.current.removeStandardAttachments();

			// the base64 overhead of (1000 + 2000) bytes less than before, the inline image stays
			expect(getEditor({ id: editor.id })?.size).toBeCloseTo(
				10_000 - 3000 * BASE_64_CONVERSION_RATE
			);
			expect(getEditor({ id: editor.id })?.savedAttachments).toHaveLength(1);
		});
	});

	describe('remove unsaved attachment', () => {
		it('removes only the attachment picked from Files which has been asked to be removed', () => {
			const editor = generateNewMessageEditor();
			useEditorsStore.getState().addEditor(editor.id, editor);
			const { result } = renderHook(() => useEditorAttachments(editor.id));
			const filesAttachment = (
				attachmentId: string
			): Parameters<typeof result.current.addUploadedAttachment>[0] => ({
				attachmentId,
				fileName: `${attachmentId}.pdf`,
				contentType: 'application/pdf',
				size: 100
			});

			let toRemove: UnsavedAttachment | undefined;
			act(() => {
				toRemove = result.current.addUploadedAttachment(filesAttachment('first'));
				result.current.addUploadedAttachment(filesAttachment('second'));
			});
			act(() => result.current.removeUnsavedAttachment(toRemove?.uploadId as string));

			expect(getEditor({ id: editor.id })?.unsavedAttachments.map((att) => att.aid)).toEqual([
				'second'
			]);
		});
	});

	describe('upload process', () => {
		it('upload error sets aborted when upload fails', async () => {
			const editor = generateNewMessageEditor();
			useEditorsStore.getState().addEditor(editor.id, editor);
			const uploadApiInterceptor = mockUploadApiError();

			const { result } = renderHook(() => useEditorAttachments(editor.id));
			result.current.addStandardAttachments([new File([''], 'f')]);
			await waitFor(() => {
				expect(uploadApiInterceptor.getCalledTimes()).toBe(1);
			});
			expect(result.current.unsavedStandardAttachments).toHaveLength(1);
			expect(result.current.unsavedStandardAttachments[0].uploadStatus?.status).toBe('aborted');
		});

		it('upload progress sets running when upload starts', async () => {
			const editor = generateNewMessageEditor();
			useEditorsStore.getState().addEditor(editor.id, editor);

			const { result } = renderHook(() => useEditorAttachments(editor.id));
			const file = new File([''], 'f');
			mockUploadApiSuccess(file, 'aid:123', 1000);
			result.current.addStandardAttachments([file]);

			await waitFor(() => {
				expect(result.current.unsavedStandardAttachments).toHaveLength(1);
			});
			expect(result.current.unsavedStandardAttachments[0].uploadStatus?.status).toBe('running');
		});
	});

	it('upload complete sets completed', async () => {
		const editor = generateNewMessageEditor();
		useEditorsStore.getState().addEditor(editor.id, editor);
		const { result } = renderHook(() => useEditorAttachments(editor.id));
		const file = new File([''], 'f');
		mockUploadApiSuccess(file, 'aid:123');
		result.current.addStandardAttachments([file]);

		await waitFor(() => {
			expect(result.current.unsavedStandardAttachments).toHaveLength(1);
		});
		expect(result.current.unsavedStandardAttachments[0].uploadStatus?.status).toBe('completed');
	});

	it('when all uploads end callback and api succeeds is called with uploaded ids', async () => {
		const editor = generateNewMessageEditor();
		useEditorsStore.getState().addEditor(editor.id, editor);

		const file = new File([''], 'f');
		mockUploadApiSuccess(file, 'attachmentId123');
		const cb: any = { onUploadsEnd: vi.fn() };
		const { result } = renderHook(() => useEditorAttachments(editor.id));
		result.current.addStandardAttachments([file], cb);

		await waitFor(() => {
			// we cannot check for exact uploaded ids due to contentId generation during upload throught uuid
			expect(cb.onUploadsEnd).toHaveBeenCalledWith([expect.anything()], []);
		});
	});

	it('when all uploads end callback and api fail is called with uploaded ids', async () => {
		const editor = generateNewMessageEditor();
		useEditorsStore.getState().addEditor(editor.id, editor);

		const file = new File([''], 'f');
		mockUploadApiError();
		const cb: any = { onUploadsEnd: vi.fn() };
		const { result } = renderHook(() => useEditorAttachments(editor.id));
		result.current.addStandardAttachments([file], cb);

		await waitFor(() => {
			expect(cb.onUploadsEnd).toHaveBeenCalledWith([], [expect.anything()]);
		});
	});

	describe('has attachments', () => {
		it('returns false if no saved attachments or unsaved attachments', () => {
			const editor = generateNewMessageEditor();
			useEditorsStore.getState().addEditor(editor.id, editor);

			const { result } = renderHook(() => useEditorAttachments(editor.id));
			expect(result.current.hasStandardAttachments).toBe(false);
		});
		it('returns true if at least one unsaved attachments', () => {
			const editor = generateNewMessageEditor();
			useEditorsStore.getState().addEditor(editor.id, editor);
			useEditorsStore
				.getState()
				.addUnsavedAttachment(editor.id, generateUnsavedStandardAttachment());

			const { result } = renderHook(() => useEditorAttachments(editor.id));
			expect(result.current.hasStandardAttachments).toBe(true);
		});
		it('returns true if at least one saved attachments', () => {
			const editor = generateNewMessageEditor();
			useEditorsStore.getState().addEditor(editor.id, editor);
			useEditorsStore.getState().addSavedAttachment(editor.id, generateSavedStandardAttachment());

			const { result } = renderHook(() => useEditorAttachments(editor.id));
			expect(result.current.hasStandardAttachments).toBe(true);
		});
	});
});
