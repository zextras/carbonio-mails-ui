/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import React from 'react';

import { act, waitFor } from '@testing-library/react';
import { $createParagraphNode, $getRoot, type LexicalEditor } from 'lexical';
import type { Mock } from 'vitest';

import { setupTest, screen, within } from '@test-setup';
import { useUserSettings } from '@test-utils/carbonio-shell-ui/carbonio-shell-ui';
import { generateSettings } from '@test-utils/settings/settings-generator';
import { setupEditorStore } from '__test__/generators/editor-store';
import { TIMEOUTS } from 'constants/index';
import { generateNewMessageEditor } from 'store/editor/editor-generators';
import * as editorStoreIndex from 'store/editor/index';
import { useEditorsStore } from 'store/editor/store';
import { SavedAttachment, UnsavedAttachment } from 'types/attachments';
import { RichTextEditorContainer } from 'views/app/detail-panel/edit/editor/parts/rich-text-editor-container';
import { ensureInlineImagesConverted } from 'views/app/detail-panel/edit/editor/plugins/inline-image-conversion-registry';

const EDITOR_TESTID = 'edit-view-editor';
const MESSAGE_ID = '42';
const PART_NAME = '2';
const CONTENT_ID = 'inline-1@carbonio';
const DOWNLOAD_URL = `/service/home/~/?auth=co&id=${MESSAGE_ID}&ci=${encodeURIComponent(CONTENT_ID)}&part=${PART_NAME}`;
/** The url of an image of a message other than the one being written. */
const FOREIGN_URL = '/service/home/~/?auth=co&id=99&ci=foreign%40carbonio&part=2';

/** A 1x1 transparent PNG, as it would be embedded in a signature. */
const PNG_DATA_URI =
	'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';

type AddInlineAttachments = ReturnType<
	typeof editorStoreIndex.useEditorAttachments
>['addInlineAttachments'];

function unsavedInlineAttachment(contentId: string): UnsavedAttachment {
	return {
		filename: 'inline-image-1.png',
		contentType: 'image/png',
		size: 70,
		isInline: true,
		contentId,
		uploadId: contentId.replace('@carbonio', '')
	};
}

function savedInlineAttachment(contentId: string): SavedAttachment {
	return {
		messageId: MESSAGE_ID,
		partName: PART_NAME,
		filename: 'inline-image-1.png',
		contentType: 'image/png',
		size: 70,
		isInline: true,
		contentId
	};
}

/**
 * Replaces `useEditorAttachments` so the conversion's upload step resolves
 * synchronously, returning the unsaved attachments the real one would.
 */
function mockEditorAttachments(addInlineAttachments: AddInlineAttachments): {
	discardInlineAttachments: Mock;
} {
	const discardInlineAttachments = vi.fn();
	vi.spyOn(editorStoreIndex, 'useEditorAttachments').mockReturnValue({
		addInlineAttachments,
		keepOnlyInlineAttachments: vi.fn(),
		discardInlineAttachments,
		addStandardAttachments: vi.fn(),
		addUploadedAttachment: vi.fn()
	} as unknown as ReturnType<typeof editorStoreIndex.useEditorAttachments>);
	return { discardInlineAttachments };
}

function setupEditorWith(richText: string, savedAttachments: Array<SavedAttachment> = []): string {
	const editor = generateNewMessageEditor();
	editor.text = { plainText: '', richText };
	editor.savedAttachments = savedAttachments;
	setupEditorStore({ editors: [editor] });
	setupTest(<RichTextEditorContainer editorId={editor.id} onDragOver={vi.fn()} />);
	return editor.id;
}

/** Stubs the download of the image the paste refers to. */
function mockFetchImage({ ok = true }: { ok?: boolean } = {}): Mock {
	const fetchMock = vi.fn().mockResolvedValue({
		ok,
		blob: async () => new Blob(['x'], { type: 'image/png' })
	});
	vi.stubGlobal('fetch', fetchMock);
	return fetchMock;
}

/** Simulates the draft save persisting the uploaded inline attachment. */
function persistInlineAttachment(editorId: string, contentId: string): void {
	act(() => {
		useEditorsStore.getState().setSavedAttachments(editorId, [savedInlineAttachment(contentId)]);
	});
}

describe('InlineDataImageUploadPlugin', () => {
	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	it('does not upload anything until the message is actually edited', async () => {
		const addInlineAttachments = vi.fn() as unknown as AddInlineAttachments;
		mockEditorAttachments(addInlineAttachments);

		setupEditorWith(`<p><img src="${PNG_DATA_URI}" alt="Inline attachment" /></p>`);

		// The image is displayed, but opening a compose window must not create a
		// draft nor upload an attachment for a message the user has not written.
		const image = await within(screen.getByTestId(EDITOR_TESTID)).findByRole('img');
		expect(image).toHaveAttribute('src', PNG_DATA_URI);
		await waitFor(() => {
			expect(addInlineAttachments).not.toHaveBeenCalled();
		});
	});

	it('uploads the data URI image once the editor becomes dirty', async () => {
		const addInlineAttachments = vi.fn(() => [
			unsavedInlineAttachment(CONTENT_ID)
		]) as unknown as AddInlineAttachments;
		mockEditorAttachments(addInlineAttachments);

		const editorId = setupEditorWith(
			`<p><img src="${PNG_DATA_URI}" alt="Inline attachment" /></p>`
		);
		await within(screen.getByTestId(EDITOR_TESTID)).findByRole('img');

		act(() => {
			useEditorsStore.getState().setIsDirty(editorId, true);
		});

		await waitFor(() => {
			expect(addInlineAttachments).toHaveBeenCalledTimes(1);
		});
		// The draft has to be saved at once, otherwise the body keeps the data URI
		// until the auto-save interval elapses.
		expect(addInlineAttachments).toHaveBeenCalledWith(
			[expect.any(File)],
			expect.objectContaining({ saveImmediately: true })
		);
	});

	it('repoints the node once the draft save persists the attachment', async () => {
		const addInlineAttachments = vi.fn(() => [
			unsavedInlineAttachment(CONTENT_ID)
		]) as unknown as AddInlineAttachments;
		mockEditorAttachments(addInlineAttachments);

		const editorId = setupEditorWith(
			`<p><img src="${PNG_DATA_URI}" alt="Inline attachment" /></p>`
		);
		const image = await within(screen.getByTestId(EDITOR_TESTID)).findByRole('img');

		act(() => {
			useEditorsStore.getState().setIsDirty(editorId, true);
		});
		await waitFor(() => {
			expect(addInlineAttachments).toHaveBeenCalledTimes(1);
		});

		persistInlineAttachment(editorId, CONTENT_ID);

		await waitFor(() => {
			expect(image).toHaveAttribute('src', DOWNLOAD_URL);
		});
	});

	it('drops the image and discards its attachment when the upload fails', async () => {
		const addInlineAttachments = vi.fn(() => [
			unsavedInlineAttachment(CONTENT_ID)
		]) as unknown as AddInlineAttachments;
		const { discardInlineAttachments } = mockEditorAttachments(addInlineAttachments);

		const editorId = setupEditorWith(
			`<p><img src="${PNG_DATA_URI}" alt="Inline attachment" /></p>`
		);
		const editorElement = screen.getByTestId(EDITOR_TESTID);
		await within(editorElement).findByRole('img');
		act(() => {
			useEditorsStore.getState().setIsDirty(editorId, true);
		});
		await waitFor(() => {
			expect(addInlineAttachments).toHaveBeenCalledTimes(1);
		});

		const [files, options] = vi.mocked(addInlineAttachments).mock.calls[0] as unknown as [
			Array<File>,
			{ onUploadError: (file: File, uploadId: string, error: string) => void }
		];
		act(() => {
			options.onUploadError(files[0], 'inline-1', 'upload failed');
		});

		// A failed inline upload has no row the user could delete: it would block the send
		await waitFor(() => {
			expect(within(editorElement).queryByRole('img')).not.toBeInTheDocument();
		});
		expect(discardInlineAttachments).toHaveBeenCalledWith([`cid:${CONTENT_ID}`]);
	});

	it('discards the attachment of an image deleted before the draft save persists it', async () => {
		const addInlineAttachments = vi.fn(() => [
			unsavedInlineAttachment(CONTENT_ID)
		]) as unknown as AddInlineAttachments;
		const { discardInlineAttachments } = mockEditorAttachments(addInlineAttachments);

		const editorId = setupEditorWith(
			`<p><img src="${PNG_DATA_URI}" alt="Inline attachment" /></p>`
		);
		const editorElement = screen.getByTestId(EDITOR_TESTID);
		await within(editorElement).findByRole('img');
		act(() => {
			useEditorsStore.getState().setIsDirty(editorId, true);
		});
		await waitFor(() => {
			expect(addInlineAttachments).toHaveBeenCalledTimes(1);
		});
		expect(discardInlineAttachments).not.toHaveBeenCalled();

		// Lexical keeps a reference to its editor on the root element, which the types do not declare
		const lexicalRoot = editorElement as HTMLElement & { __lexicalEditor: LexicalEditor };
		const lexicalEditor = lexicalRoot.__lexicalEditor;
		act(() => {
			lexicalEditor.update(() => {
				$getRoot().clear().append($createParagraphNode());
			});
		});

		await waitFor(() => {
			expect(discardInlineAttachments).toHaveBeenCalledWith([`cid:${CONTENT_ID}`]);
		});
	});

	it('uploads every data URI image of the signature in a single batch', async () => {
		const addInlineAttachments = vi.fn(() => [
			unsavedInlineAttachment('inline-1@carbonio'),
			unsavedInlineAttachment('inline-2@carbonio')
		]) as unknown as AddInlineAttachments;
		mockEditorAttachments(addInlineAttachments);

		const editorId = setupEditorWith(
			`<p><img src="${PNG_DATA_URI}" alt="one" /><img src="${PNG_DATA_URI}" alt="two" /></p>`
		);
		await within(screen.getByTestId(EDITOR_TESTID)).findAllByRole('img');

		act(() => {
			useEditorsStore.getState().setIsDirty(editorId, true);
		});

		// A single call: one upload batch means one draft save, so no completion
		// is lost to the save debounce.
		await waitFor(() => {
			expect(addInlineAttachments).toHaveBeenCalledTimes(1);
		});
		const [uploadedFiles] = vi.mocked(addInlineAttachments).mock.calls[0];
		expect(uploadedFiles).toHaveLength(2);
	});

	it('converts on demand for a message sent without being edited', async () => {
		const addInlineAttachments = vi.fn(() => [
			unsavedInlineAttachment(CONTENT_ID)
		]) as unknown as AddInlineAttachments;
		mockEditorAttachments(addInlineAttachments);

		const editorId = setupEditorWith(
			`<p><img src="${PNG_DATA_URI}" alt="Inline attachment" /></p>`
		);
		const image = await within(screen.getByTestId(EDITOR_TESTID)).findByRole('img');
		expect(addInlineAttachments).not.toHaveBeenCalled();

		// What the send handlers do before handing the message over.
		let converted = false;
		act(() => {
			ensureInlineImagesConverted(editorId).then(() => {
				converted = true;
			});
		});

		await waitFor(() => {
			expect(addInlineAttachments).toHaveBeenCalledTimes(1);
		});
		expect(converted).toBe(false);

		persistInlineAttachment(editorId, CONTENT_ID);

		await waitFor(() => {
			expect(converted).toBe(true);
		});
		expect(image).toHaveAttribute('src', DOWNLOAD_URL);
	});

	it('resolves the on demand conversion even if the attachment is never persisted', async () => {
		const addInlineAttachments = vi.fn(() => [
			unsavedInlineAttachment(CONTENT_ID)
		]) as unknown as AddInlineAttachments;
		mockEditorAttachments(addInlineAttachments);

		const editorId = setupEditorWith(
			`<p><img src="${PNG_DATA_URI}" alt="Inline attachment" /></p>`
		);
		await within(screen.getByTestId(EDITOR_TESTID)).findByRole('img');

		// The draft save never completes: the send must still go through rather
		// than hang forever, even if it means the image travels as it is.
		let converted = false;
		act(() => {
			ensureInlineImagesConverted(editorId).then(() => {
				converted = true;
			});
		});
		await waitFor(() => {
			expect(addInlineAttachments).toHaveBeenCalledTimes(1);
		});
		expect(converted).toBe(false);

		act(() => {
			vi.advanceTimersByTime(TIMEOUTS.INLINE_IMAGES_CONVERSION);
		});

		await waitFor(() => {
			expect(converted).toBe(true);
		});
	});

	it('resolves the on demand conversion immediately when there is nothing to convert', async () => {
		const addInlineAttachments = vi.fn() as unknown as AddInlineAttachments;
		mockEditorAttachments(addInlineAttachments);

		const editorId = setupEditorWith('<p>no images here</p>');
		await within(screen.getByTestId(EDITOR_TESTID)).findByText('no images here');

		await expect(ensureInlineImagesConverted(editorId)).resolves.toBeUndefined();
		expect(addInlineAttachments).not.toHaveBeenCalled();
	});

	it('does not attempt to upload a data URI which is not an image', async () => {
		const addInlineAttachments = vi.fn() as unknown as AddInlineAttachments;
		mockEditorAttachments(addInlineAttachments);

		const editorId = setupEditorWith(
			'<p><img src="data:text/plain;base64,aGVsbG8=" alt="Inline attachment" /></p>'
		);
		await within(screen.getByTestId(EDITOR_TESTID)).findByRole('img');

		act(() => {
			useEditorsStore.getState().setIsDirty(editorId, true);
		});

		await waitFor(() => {
			expect(addInlineAttachments).not.toHaveBeenCalled();
		});
	});

	it('leaves an already uploaded inline image untouched', async () => {
		const addInlineAttachments = vi.fn() as unknown as AddInlineAttachments;
		mockEditorAttachments(addInlineAttachments);
		const fetchMock = mockFetchImage();

		const editorId = setupEditorWith(
			`<p><img src="${DOWNLOAD_URL}" data-pnsrc="cid:${CONTENT_ID}" alt="Inline attachment" /></p>`,
			[savedInlineAttachment(CONTENT_ID)]
		);
		const image = await within(screen.getByTestId(EDITOR_TESTID)).findByRole('img');

		act(() => {
			useEditorsStore.getState().setIsDirty(editorId, true);
		});

		expect(image).toHaveAttribute('src', DOWNLOAD_URL);
		await waitFor(() => {
			expect(addInlineAttachments).not.toHaveBeenCalled();
		});
		expect(fetchMock).not.toHaveBeenCalled();
	});

	describe('image copied from another message', () => {
		it('downloads it and uploads it as a new inline attachment', async () => {
			const addInlineAttachments = vi.fn(() => [
				unsavedInlineAttachment(CONTENT_ID)
			]) as unknown as AddInlineAttachments;
			mockEditorAttachments(addInlineAttachments);
			const fetchMock = mockFetchImage();

			const editorId = setupEditorWith(`<p><img src="${FOREIGN_URL}" alt="Pasted" /></p>`);
			await within(screen.getByTestId(EDITOR_TESTID)).findByRole('img');

			act(() => {
				useEditorsStore.getState().setIsDirty(editorId, true);
			});

			await waitFor(() => {
				expect(addInlineAttachments).toHaveBeenCalledTimes(1);
			});
			expect(fetchMock).toHaveBeenCalledWith(FOREIGN_URL, expect.anything());
			expect(addInlineAttachments).toHaveBeenCalledWith(
				[expect.objectContaining({ type: 'image/png' })],
				expect.objectContaining({ saveImmediately: true })
			);
		});

		it('swaps both the url and the cid it carried with the ones of the new attachment', async () => {
			const addInlineAttachments = vi.fn(() => [
				unsavedInlineAttachment(CONTENT_ID)
			]) as unknown as AddInlineAttachments;
			mockEditorAttachments(addInlineAttachments);
			mockFetchImage();

			// The cid is the one the image had in the message it was copied from.
			const editorId = setupEditorWith(
				`<p><img src="${FOREIGN_URL}" data-pnsrc="cid:foreign@carbonio" alt="Pasted" /></p>`
			);
			const image = await within(screen.getByTestId(EDITOR_TESTID)).findByRole('img');

			act(() => {
				useEditorsStore.getState().setIsDirty(editorId, true);
			});
			await waitFor(() => {
				expect(addInlineAttachments).toHaveBeenCalledTimes(1);
			});
			persistInlineAttachment(editorId, CONTENT_ID);

			await waitFor(() => {
				expect(image).toHaveAttribute('src', DOWNLOAD_URL);
			});
			await waitFor(() => {
				const { richText } = useEditorsStore.getState().editors[editorId].text;
				expect(richText).toContain(`data-pnsrc="cid:${CONTENT_ID}"`);
			});
			expect(useEditorsStore.getState().editors[editorId].text.richText).not.toContain(
				'cid:foreign@carbonio'
			);
		});

		it('makes the send wait for the download and the upload', async () => {
			const addInlineAttachments = vi.fn(() => [
				unsavedInlineAttachment(CONTENT_ID)
			]) as unknown as AddInlineAttachments;
			mockEditorAttachments(addInlineAttachments);
			mockFetchImage();

			const editorId = setupEditorWith(`<p><img src="${FOREIGN_URL}" alt="Pasted" /></p>`);
			const image = await within(screen.getByTestId(EDITOR_TESTID)).findByRole('img');

			let converted = false;
			act(() => {
				ensureInlineImagesConverted(editorId).then(() => {
					converted = true;
				});
			});
			await waitFor(() => {
				expect(addInlineAttachments).toHaveBeenCalledTimes(1);
			});
			expect(converted).toBe(false);

			persistInlineAttachment(editorId, CONTENT_ID);

			await waitFor(() => {
				expect(converted).toBe(true);
			});
			expect(image).toHaveAttribute('src', DOWNLOAD_URL);
		});

		it('does not upload anything when the download fails', async () => {
			const addInlineAttachments = vi.fn() as unknown as AddInlineAttachments;
			mockEditorAttachments(addInlineAttachments);
			const fetchMock = mockFetchImage({ ok: false });

			const editorId = setupEditorWith(`<p><img src="${FOREIGN_URL}" alt="Pasted" /></p>`);
			await within(screen.getByTestId(EDITOR_TESTID)).findByRole('img');

			act(() => {
				useEditorsStore.getState().setIsDirty(editorId, true);
			});

			await waitFor(() => {
				expect(fetchMock).toHaveBeenCalledTimes(1);
			});
			expect(addInlineAttachments).not.toHaveBeenCalled();
		});

		it('downloads it only once however many times the editor changes', async () => {
			const addInlineAttachments = vi.fn(() => [
				unsavedInlineAttachment(CONTENT_ID)
			]) as unknown as AddInlineAttachments;
			mockEditorAttachments(addInlineAttachments);
			const fetchMock = mockFetchImage();

			const editorId = setupEditorWith(`<p><img src="${FOREIGN_URL}" alt="Pasted" /></p>`);
			await within(screen.getByTestId(EDITOR_TESTID)).findByRole('img');

			act(() => {
				useEditorsStore.getState().setIsDirty(editorId, true);
			});
			await waitFor(() => {
				expect(addInlineAttachments).toHaveBeenCalledTimes(1);
			});
			act(() => {
				useEditorsStore.getState().setIsDirty(editorId, false);
			});
			act(() => {
				useEditorsStore.getState().setIsDirty(editorId, true);
			});

			expect(fetchMock).toHaveBeenCalledTimes(1);
		});
	});

	describe('image of this draft whose attachment is gone', () => {
		it('is removed instead of downloading the part which now has the same number', async () => {
			const addInlineAttachments = vi.fn() as unknown as AddInlineAttachments;
			mockEditorAttachments(addInlineAttachments);
			const fetchMock = mockFetchImage();

			// The url is the one of a part of this very draft, the cid is not an attachment any more
			const editorId = setupEditorWith(
				`<p>text<img src="${DOWNLOAD_URL}" data-pnsrc="cid:${CONTENT_ID}" alt="Deleted" /></p>`
			);
			act(() => {
				useEditorsStore.getState().setDid(editorId, MESSAGE_ID);
			});
			const editorElement = screen.getByTestId(EDITOR_TESTID);
			await within(editorElement).findByRole('img');

			act(() => {
				useEditorsStore.getState().setIsDirty(editorId, true);
			});

			await waitFor(() => {
				expect(within(editorElement).queryByRole('img')).not.toBeInTheDocument();
			});
			expect(fetchMock).not.toHaveBeenCalled();
			expect(addInlineAttachments).not.toHaveBeenCalled();
		});
	});

	describe('when the images would exceed the maximum message size', () => {
		const SNACKBAR_LABEL = 'error.inline_images_exceed_max_size';

		beforeEach(() => {
			// Any image is bigger than 1 byte once the base64 overhead is counted.
			useUserSettings.mockReturnValue(
				generateSettings({ attrs: { zimbraMtaMaxMessageSize: '1' } })
			);
		});

		it('drops the data URI image instead of uploading it and tells the user why', async () => {
			const addInlineAttachments = vi.fn() as unknown as AddInlineAttachments;
			mockEditorAttachments(addInlineAttachments);

			const editorId = setupEditorWith(
				`<p><img src="${PNG_DATA_URI}" alt="Inline attachment" /></p>`
			);
			const editorElement = screen.getByTestId(EDITOR_TESTID);
			await within(editorElement).findByRole('img');

			act(() => {
				useEditorsStore.getState().setIsDirty(editorId, true);
			});

			expect(await screen.findByText(SNACKBAR_LABEL)).toBeVisible();
			await waitFor(() => {
				expect(within(editorElement).queryByRole('img')).not.toBeInTheDocument();
			});
			expect(addInlineAttachments).not.toHaveBeenCalled();
		});

		it('drops the image copied from another message instead of uploading it', async () => {
			const addInlineAttachments = vi.fn() as unknown as AddInlineAttachments;
			mockEditorAttachments(addInlineAttachments);
			mockFetchImage();

			const editorId = setupEditorWith(`<p><img src="${FOREIGN_URL}" alt="Pasted" /></p>`);
			const editorElement = screen.getByTestId(EDITOR_TESTID);
			await within(editorElement).findByRole('img');

			act(() => {
				useEditorsStore.getState().setIsDirty(editorId, true);
			});

			expect(await screen.findByText(SNACKBAR_LABEL)).toBeVisible();
			await waitFor(() => {
				expect(within(editorElement).queryByRole('img')).not.toBeInTheDocument();
			});
			expect(addInlineAttachments).not.toHaveBeenCalled();
		});
	});
});
