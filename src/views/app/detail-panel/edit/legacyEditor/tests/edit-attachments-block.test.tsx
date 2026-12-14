/*
 * SPDX-FileCopyrightText: 2022 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import React from 'react';

import { screen, within } from '@testing-library/react';

import { EditViewActions } from '../../../../../../constants';
import {
	generateEditor,
	generateNewMessageEditor
} from '../../../../../../store/editor/editor-generators';
import { setupTest } from '@test-setup';
import { setupEditorStore } from '__test__/generators/editor-store';
import { generateEditorV2Case } from '__test__/generators/editors';
import { generateMessage } from '__test__/generators/generateMessage';
import { computeDraftSaveAllowedStatus } from 'store/editor/hooks/statuses';
import { addEditor } from 'store/editor/index';
import { useEditorsStore } from 'store/editor/store';
import { UnsavedAttachment } from 'types/attachments';
import { MailsEditorV2 } from 'types/editor';
import { EditAttachmentsBlock } from 'views/app/detail-panel/edit/legacyEditor/edit-attachments-block';

describe('Attachments visualization', () => {
	const setLargeFileUploadInfoBannerVisible = vi.fn();
	test.each`
		editorTestCaseId | attachmentType
		${'1'}           | ${'Various format attachments'}
	`(`$attachmentType attachments are visible in email editor`, async ({ editorTestCaseId }) => {
		// Generate editor info for the store
		setupEditorStore({ editors: [] });
		const editor = await generateEditorV2Case(editorTestCaseId);
		addEditor({ id: editor.id, editor });

		// Get the attachment filename
		const filenames = editor?.savedAttachments?.map((attachment) => attachment.filename);
		if (!filenames) {
			return;
		}

		// Create the props for the component
		const props = {
			editorId: editor.id,
			setLargeFileUploadInfoBannerVisible
		};

		// Render the component
		const { user } = setupTest(<EditAttachmentsBlock {...props} />);

		// Check if the attachments list expansion link exists
		const expansionLink = screen.queryByTestId('attachment-list-expand-link');
		if (expansionLink) {
			await user.click(expansionLink);
			await screen.findByTestId('attachment-list-collapse-link');
		}

		// Check the visibility of the attachment blocks
		filenames.forEach((filename) => {
			try {
				screen.getByTestId(`attachment-container-${filename}`);
			} catch (e) {
				throw new Error(`The attachment block for the file ${filename} is not present`);
			}
		});
	});
	it('should display inline attachments with no Content-ID', async () => {
		setupEditorStore({ editors: [] });
		const message = generateMessage({
			parts: [
				{
					name: 'part2',
					filename: 'file-with-no-content-id',
					disposition: 'inline' as const,
					contentType: 'image/png',
					size: 200
				}
			]
		});
		const editor = generateEditor({
			action: EditViewActions.EDIT_AS_DRAFT,
			id: 'test-id',
			message
		}) as MailsEditorV2;
		addEditor({ id: editor.id, editor });

		setupTest(<EditAttachmentsBlock editorId={editor.id} />);

		const editAttachmentsBlock = await screen.findByTestId('edit-attachments-block');
		expect(await within(editAttachmentsBlock).findByText('file-with-no-content-id')).toBeVisible();
	});
	describe('Opening a saved attachment', () => {
		afterEach(() => {
			vi.restoreAllMocks();
		});

		const addDraftWithAttachment = (filename: string, contentType: string): string => {
			setupEditorStore({ editors: [] });
			const message = generateMessage({
				id: '10',
				parts: [{ name: '2', filename, disposition: 'attachment' as const, contentType, size: 200 }]
			});
			const editor = generateEditor({
				action: EditViewActions.EDIT_AS_DRAFT,
				id: 'test-id',
				message
			}) as MailsEditorV2;
			addEditor({ id: editor.id, editor });
			return editor.id;
		};

		it.each`
			filename              | contentType
			${'report.xsl'}       | ${'text/xsl'}
			${'any-document.pdf'} | ${'application/pdf'}
		`(
			'should download a $contentType attachment instead of opening it in a tab',
			async ({ filename, contentType }) => {
				const editorId = addDraftWithAttachment(filename, contentType);
				const clickSpy = vi
					.spyOn(HTMLAnchorElement.prototype, 'click')
					.mockImplementation(() => undefined);
				const { user } = setupTest(<EditAttachmentsBlock editorId={editorId} />);

				await user.hover(await screen.findByText(filename));
				expect(await screen.findByText('action.click_download')).toBeVisible();
				await user.click(screen.getByText(filename));

				const openedUrls = clickSpy.mock.contexts.map(
					(anchor) => (anchor as HTMLAnchorElement).href
				);
				expect(openedUrls).toEqual([
					`${window.location.origin}/service/home/~/?auth=co&id=10&part=2&disp=a`
				]);
			}
		);
	});
	describe('Upload status indicator', () => {
		const uploadStatusTestId = 'attachmentuploadstatus-container';
		const baseAttachment: UnsavedAttachment = {
			filename: 'file.pdf',
			contentType: 'application/pdf',
			size: 1000,
			isInline: false,
			aid: 'test-aid-123'
		};

		it('should not show the upload status indicator when uploadStatus is undefined', async () => {
			setupEditorStore({ editors: [] });
			const editor = generateNewMessageEditor();
			addEditor({ id: editor.id, editor });
			useEditorsStore.getState().addUnsavedAttachment(editor.id, { ...baseAttachment });

			setupTest(<EditAttachmentsBlock editorId={editor.id} />);

			await screen.findByTestId(`attachment-container-${baseAttachment.filename}`);
			expect(screen.queryByTestId(uploadStatusTestId)).not.toBeInTheDocument();
		});

		it('should show the upload status indicator when uploadStatus is running', async () => {
			setupEditorStore({ editors: [] });
			const editor = generateNewMessageEditor();
			addEditor({ id: editor.id, editor });
			useEditorsStore.getState().addUnsavedAttachment(editor.id, {
				...baseAttachment,
				uploadStatus: { status: 'running', progress: 50 }
			});

			setupTest(<EditAttachmentsBlock editorId={editor.id} />);

			await screen.findByTestId(`attachment-container-${baseAttachment.filename}`);
			expect(screen.getByTestId(uploadStatusTestId)).toBeInTheDocument();
		});

		it('should show the upload status indicator (without spinner) when uploadStatus is completed', async () => {
			setupEditorStore({ editors: [] });
			const editor = generateNewMessageEditor();
			addEditor({ id: editor.id, editor });
			useEditorsStore.getState().addUnsavedAttachment(editor.id, {
				...baseAttachment,
				uploadStatus: { status: 'completed', progress: 100 }
			});

			setupTest(<EditAttachmentsBlock editorId={editor.id} />);

			await screen.findByTestId(`attachment-container-${baseAttachment.filename}`);
			expect(screen.getByTestId(uploadStatusTestId)).toBeInTheDocument();
			expect(screen.queryByRole('button')).not.toBeInTheDocument();
		});
	});

	describe('Deleting an attachment that is not saved yet', () => {
		const deleteButtonTestId = 'btn-delete-attachment';
		const failedUpload: UnsavedAttachment = {
			filename: 'failed.txt',
			contentType: 'text/plain',
			size: 1000,
			isInline: false,
			uploadId: 'upload-1',
			uploadStatus: { status: 'aborted', abortReason: 'Network Error' }
		};

		it('should delete an attachment whose upload failed, and then allow saving the draft', async () => {
			setupEditorStore({ editors: [] });
			const editor = generateNewMessageEditor();
			addEditor({ id: editor.id, editor });
			useEditorsStore.getState().addUnsavedAttachment(editor.id, { ...failedUpload });
			expect(
				computeDraftSaveAllowedStatus(useEditorsStore.getState().editors[editor.id]).allowed
			).toBe(false);

			const { user } = setupTest(<EditAttachmentsBlock editorId={editor.id} />);
			const container = await screen.findByTestId(`attachment-container-${failedUpload.filename}`);
			expect(container).toHaveStyleRule('display', 'flex', { target: /:hover/ });
			await user.hover(container);
			await user.click(screen.getByTestId(deleteButtonTestId));

			expect(
				screen.queryByTestId(`attachment-container-${failedUpload.filename}`)
			).not.toBeInTheDocument();
			expect(
				computeDraftSaveAllowedStatus(useEditorsStore.getState().editors[editor.id]).allowed
			).toBe(true);
		});

		it('should not offer to delete an attachment from Files before the draft is saved', async () => {
			setupEditorStore({ editors: [] });
			const editor = generateNewMessageEditor();
			addEditor({ id: editor.id, editor });
			useEditorsStore.getState().addUnsavedAttachment(editor.id, {
				filename: 'from-files.txt',
				contentType: 'text/plain',
				size: 1000,
				isInline: false,
				aid: 'files-aid-1'
			});

			setupTest(<EditAttachmentsBlock editorId={editor.id} />);

			const container = await screen.findByTestId('attachment-container-from-files.txt');
			expect(container).toHaveStyleRule('display', 'none', { target: /:hover/ });
			expect(screen.queryByTestId(deleteButtonTestId)).not.toBeInTheDocument();
		});

		it('should not offer to delete an uploaded attachment before the draft is saved', async () => {
			setupEditorStore({ editors: [] });
			const editor = generateNewMessageEditor();
			addEditor({ id: editor.id, editor });
			useEditorsStore.getState().addUnsavedAttachment(editor.id, {
				...failedUpload,
				filename: 'uploaded.txt',
				aid: 'uploaded-aid-1',
				uploadStatus: { status: 'completed', progress: 100 }
			});

			setupTest(<EditAttachmentsBlock editorId={editor.id} />);

			const container = await screen.findByTestId('attachment-container-uploaded.txt');
			expect(container).toHaveStyleRule('display', 'none', { target: /:hover/ });
			expect(screen.queryByTestId(deleteButtonTestId)).not.toBeInTheDocument();
		});
	});

	it('should NOT display inline attachments with Content-ID', async () => {
		setupEditorStore({ editors: [] });
		const message = generateMessage({
			parts: [
				{
					name: 'part2',
					filename: 'other',
					disposition: 'inline' as const,
					contentType: 'image/png',
					size: 200
				},
				{
					name: 'inlinePart1',
					filename: 'file-with-content-id',
					disposition: 'inline' as const,
					ci: '123',
					contentType: 'image/png',
					size: 200
				}
			]
		});
		const editor = generateEditor({
			action: EditViewActions.EDIT_AS_DRAFT,
			id: 'test-id',
			message
		}) as MailsEditorV2;
		addEditor({ id: editor.id, editor });

		setupTest(<EditAttachmentsBlock editorId={editor.id} />);

		const editAttachmentsBlock = await screen.findByTestId('edit-attachments-block');
		expect(
			within(editAttachmentsBlock).queryByText('file-with-content-id')
		).not.toBeInTheDocument();
	});
});
