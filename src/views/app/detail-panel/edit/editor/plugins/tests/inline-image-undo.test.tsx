/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import React from 'react';

import { $dfs } from '@lexical/utils';
import { act, waitFor } from '@testing-library/react';
import { type LexicalEditor, UNDO_COMMAND } from 'lexical';
import { http, HttpResponse } from 'msw';

import { stubObjectUrls } from './inline-image-upload-test-utils';
import { setupTest, screen, within } from '@test-setup';
import { useUserSettings } from '@test-utils/carbonio-shell-ui/carbonio-shell-ui';
import {
	APIInterceptor,
	createAPIInterceptor
} from '@test-utils/network/msw/create-api-interceptor';
import { generateSettings } from '@test-utils/settings/settings-generator';
import { generateCompleteMessageFromAPI } from '__test__/generators/api';
import { setupEditorStore } from '__test__/generators/editor-store';
import { getSetupServer } from '__test__/vitest-setup';
import { generateNewMessageEditor } from 'store/editor/editor-generators';
import { useEditorsStore } from 'store/editor/store';
import { SavedAttachment } from 'types/attachments';
import { SaveDraftRequest, SaveDraftResponse } from 'types/soap/save-draft';
import { RichTextEditorContainer } from 'views/app/detail-panel/edit/editor/parts/rich-text-editor-container';
import { $isImageNode } from 'views/app/detail-panel/edit/editor/plugins/nodes/image-node';

const EDITOR_TESTID = 'edit-view-editor';
const FILE_INPUT_TESTID = 'inline-image-file-input';
const DRAFT_ID = '42';
const OLD_CONTENT_ID = 'old-image@carbonio';
const IMAGE_URL_PATH = '/service/home/~/';
const OLD_IMAGE_URL = `${IMAGE_URL_PATH}?auth=co&id=${DRAFT_ID}&ci=${encodeURIComponent(OLD_CONTENT_ID)}&part=2`;
const SECOND_CONTENT_ID = 'second-image@carbonio';
const SECOND_IMAGE_URL = `${IMAGE_URL_PATH}?auth=co&id=${DRAFT_ID}&ci=${encodeURIComponent(SECOND_CONTENT_ID)}&part=3`;

const PNG_BYTES = Uint8Array.from([
	137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0,
	0, 31, 21, 196, 137, 0, 0, 0, 13, 73, 68, 65, 84, 120, 156, 99, 248, 255, 255, 63, 0, 5, 254, 2,
	254, 167, 53, 129, 132, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130
]);

const savedImage: SavedAttachment = {
	messageId: DRAFT_ID,
	partName: '2',
	filename: 'old-image.png',
	contentType: 'image/png',
	size: PNG_BYTES.length,
	isInline: true,
	contentId: OLD_CONTENT_ID
};

const savedSecondImage: SavedAttachment = {
	...savedImage,
	partName: '3',
	filename: 'second-image.png',
	contentId: SECOND_CONTENT_ID
};

/** The download service answers with the image, and counts the requests. A new response each time: its body is read only once. */
function serveImage(): { getCalledTimes: () => number } {
	let calls = 0;
	getSetupServer().use(
		http.get(IMAGE_URL_PATH, () => {
			calls += 1;
			return new HttpResponse(PNG_BYTES, { headers: { 'Content-Type': 'image/png' } });
		})
	);
	return { getCalledTimes: (): number => calls };
}

/** Every upload gets its own aid. A response object cannot be shared: its body is read only once. */
function answerUploads(): { getCalledTimes: () => number } {
	let calls = 0;
	getSetupServer().use(
		http.post('/service/upload', () => {
			calls += 1;
			return HttpResponse.text(
				`200,'null',[{"aid":"aid-${calls}","ct":"image/png","filename":"pic.png","s":${PNG_BYTES.length}}]`
			);
		})
	);
	return { getCalledTimes: (): number => calls };
}

/** The part is gone from the draft, as after a save which does not include the image. */
function servePartGone(): APIInterceptor {
	return createAPIInterceptor('get', IMAGE_URL_PATH, new HttpResponse(null, { status: 404 }));
}

/** The draft save answers with the inline attachments it was sent. Returns the requests received. */
function answerSaveDraft(): Array<SaveDraftRequest> {
	const requests: Array<SaveDraftRequest> = [];
	getSetupServer().use(
		http.post<never, { Body: { SaveDraftRequest: SaveDraftRequest } }>(
			'/service/soap/SaveDraftRequest',
			async ({ request }) => {
				const { Body } = await request.json();
				requests.push(Body.SaveDraftRequest);
				const sentContentIds = Array.from(
					JSON.stringify(Body.SaveDraftRequest.m).matchAll(/"ci":\s*"([^"]+)"/g),
					([, contentId]) => contentId
				);
				const message = generateCompleteMessageFromAPI({ id: DRAFT_ID });
				message.mp = sentContentIds.map((contentId, index) => ({
					part: `${index + 2}`,
					ct: 'image/png',
					filename: 'old-image.png',
					cd: 'inline',
					ci: `<${contentId}>`
				}));
				const response: SaveDraftResponse = { m: [message] };
				return HttpResponse.json({ Body: { SaveDraftResponse: response } });
			}
		)
	);
	return requests;
}

function richTextOf(editorId: string): string {
	return useEditorsStore.getState().editors[editorId]?.text.richText ?? '';
}

function renderEditorWithSavedImage({ withSecondImage = false } = {}): {
	editorId: string;
	lexicalEditor: LexicalEditor;
} {
	const editor = generateNewMessageEditor();
	editor.did = DRAFT_ID;
	editor.isRichText = true;
	const secondImage = withSecondImage
		? ` <img src="${SECOND_IMAGE_URL}" data-pnsrc="cid:${SECOND_CONTENT_ID}" alt="second" />`
		: '';
	editor.text = {
		plainText: '',
		richText: `<p>text <img src="${OLD_IMAGE_URL}" data-pnsrc="cid:${OLD_CONTENT_ID}" alt="old" />${secondImage}</p>`
	};
	editor.savedAttachments = withSecondImage ? [savedImage, savedSecondImage] : [savedImage];
	setupEditorStore({ editors: [editor] });
	setupTest(<RichTextEditorContainer editorId={editor.id} onDragOver={vi.fn()} />);
	const editorElement = screen.getByTestId(EDITOR_TESTID);
	// Lexical keeps a reference to its editor on the root element, which the types do not declare
	const { __lexicalEditor: lexicalEditor } = editorElement as HTMLElement & {
		__lexicalEditor: LexicalEditor;
	};
	return { editorId: editor.id, lexicalEditor };
}

function renderEmptyEditor(): {
	editorId: string;
	lexicalEditor: LexicalEditor;
	user: ReturnType<typeof setupTest>['user'];
} {
	const editor = generateNewMessageEditor();
	editor.did = DRAFT_ID;
	editor.isRichText = true;
	editor.text = { plainText: '', richText: '<p></p>' };
	setupEditorStore({ editors: [editor] });
	const { user } = setupTest(<RichTextEditorContainer editorId={editor.id} onDragOver={vi.fn()} />);
	const { __lexicalEditor: lexicalEditor } = screen.getByTestId(EDITOR_TESTID) as HTMLElement & {
		__lexicalEditor: LexicalEditor;
	};
	return { editorId: editor.id, lexicalEditor, user };
}

function deleteImages(lexicalEditor: LexicalEditor): void {
	act(() => {
		lexicalEditor.update(() => {
			$dfs().forEach(({ node }) => {
				if ($isImageNode(node)) {
					node.remove();
				}
			});
		});
	});
}

/** Deletes the image at the given position as a step of its own of the undo history. */
function deleteImage(lexicalEditor: LexicalEditor, index: number): void {
	act(() => {
		lexicalEditor.update(
			() => {
				$dfs()
					.filter(({ node }) => $isImageNode(node))
					[index]?.node.remove();
			},
			// discrete: committed now, otherwise two deletions in a row are a single commit (a single history entry)
			{ tag: 'history-push', discrete: true }
		);
	});
}

describe('Ctrl+Z after deleting an inline image', () => {
	let restoreObjectUrls: () => void;
	beforeEach(() => {
		restoreObjectUrls = stubObjectUrls();
		useUserSettings.mockReturnValue(generateSettings());
	});

	afterEach(() => {
		restoreObjectUrls();
	});

	it('brings the image back also when its part is gone from the draft', async () => {
		const download = serveImage();
		const upload = answerUploads();
		const saveRequests = answerSaveDraft();
		const { editorId, lexicalEditor } = renderEditorWithSavedImage();
		await within(screen.getByTestId(EDITOR_TESTID)).findByRole('img');

		deleteImages(lexicalEditor);

		// The bytes are taken right away: the next draft save removes the part from the draft
		await waitFor(() => {
			expect(download.getCalledTimes()).toBe(1);
		});
		const gone = servePartGone();

		act(() => {
			lexicalEditor.dispatchCommand(UNDO_COMMAND, undefined);
		});

		// The image is uploaded again, as a new attachment of the draft
		await waitFor(() => {
			expect(upload.getCalledTimes()).toBe(1);
		});
		await waitFor(() => {
			expect(JSON.stringify(saveRequests[saveRequests.length - 1].m)).toContain('aid-1');
		});
		await waitFor(() => {
			expect(useEditorsStore.getState().editors[editorId].savedAttachments).toHaveLength(1);
		});
		// ...with a cid of its own, which is the one of the image in the body
		const [{ contentId }] = useEditorsStore.getState().editors[editorId].savedAttachments;
		expect(contentId).not.toBe(OLD_CONTENT_ID);
		await waitFor(() => {
			expect(richTextOf(editorId)).toContain(`data-pnsrc="cid:${contentId}"`);
		});
		expect(richTextOf(editorId)).not.toContain(OLD_CONTENT_ID);
		// the part which is gone was not asked for again
		expect(gone.getCalledTimes()).toBe(0);
	});

	it('drops the image, without downloading what is now another part, when the bytes were lost', async () => {
		const download = servePartGone();
		const { editorId, lexicalEditor } = renderEditorWithSavedImage();
		await within(screen.getByTestId(EDITOR_TESTID)).findByRole('img');

		deleteImages(lexicalEditor);
		await waitFor(() => {
			expect(download.getCalledTimes()).toBe(1);
		});
		await waitFor(() => {
			expect(useEditorsStore.getState().editors[editorId].savedAttachments).toHaveLength(0);
		});
		act(() => {
			lexicalEditor.dispatchCommand(UNDO_COMMAND, undefined);
		});

		// No cid without a part is left in the body: it would be sent as a broken image
		await waitFor(() => {
			expect(richTextOf(editorId)).not.toContain('<img');
		});
		expect(download.getCalledTimes()).toBe(1);
	});

	it('brings back an image which was deleted before the draft persisted it', async () => {
		const upload = answerUploads();
		const saveRequests = answerSaveDraft();
		const { editorId, lexicalEditor, user } = renderEmptyEditor();
		await user.upload(
			screen.getByTestId(FILE_INPUT_TESTID),
			new File([PNG_BYTES], 'pic.png', { type: 'image/png' })
		);
		await within(screen.getByTestId(EDITOR_TESTID)).findByRole('img');
		await waitFor(() => {
			expect(upload.getCalledTimes()).toBe(1);
		});
		expect(saveRequests).toHaveLength(0);

		deleteImages(lexicalEditor);
		await waitFor(() => {
			expect(useEditorsStore.getState().editors[editorId].unsavedAttachments).toHaveLength(0);
		});
		act(() => {
			lexicalEditor.dispatchCommand(UNDO_COMMAND, undefined);
		});

		// The upload was consumed by nobody, but it is not reusable after the attachment is dropped:
		// the file is sent again
		await waitFor(() => {
			expect(upload.getCalledTimes()).toBe(2);
		});
		await waitFor(() => {
			expect(useEditorsStore.getState().editors[editorId].savedAttachments).toHaveLength(1);
		});
		const [{ contentId }] = useEditorsStore.getState().editors[editorId].savedAttachments;
		await waitFor(() => {
			expect(richTextOf(editorId)).toContain(`data-pnsrc="cid:${contentId}"`);
		});
	});

	it('keeps undoing past an image which was already brought back', async () => {
		serveImage();
		answerUploads();
		const saveRequests = answerSaveDraft();
		const { editorId, lexicalEditor } = renderEditorWithSavedImage({ withSecondImage: true });
		await waitFor(() => {
			expect(within(screen.getByTestId(EDITOR_TESTID)).getAllByRole('img')).toHaveLength(2);
		});

		// two separate user actions, each one an entry of the history
		deleteImage(lexicalEditor, 0);
		deleteImage(lexicalEditor, 0);
		await waitFor(() => {
			expect(useEditorsStore.getState().editors[editorId].savedAttachments).toHaveLength(0);
		});

		act(() => {
			lexicalEditor.dispatchCommand(UNDO_COMMAND, undefined);
		});
		// the image which was brought back is uploaded and its url and cid are swapped with the ones of the upload
		await waitFor(() => {
			expect(useEditorsStore.getState().editors[editorId].savedAttachments).toHaveLength(1);
		});
		const [{ contentId: restoredContentId }] =
			useEditorsStore.getState().editors[editorId].savedAttachments;
		await waitFor(() => {
			expect(richTextOf(editorId)).toContain(`data-pnsrc="cid:${restoredContentId}"`);
		});

		// that swap is not a step of the user: the next undo goes on to the first deletion
		act(() => {
			lexicalEditor.dispatchCommand(UNDO_COMMAND, undefined);
		});
		await waitFor(() => {
			expect(within(screen.getByTestId(EDITOR_TESTID)).getAllByRole('img')).toHaveLength(2);
		});
		await waitFor(() => {
			expect(useEditorsStore.getState().editors[editorId].savedAttachments).toHaveLength(2);
		});
		const { savedAttachments } = useEditorsStore.getState().editors[editorId];
		savedAttachments.forEach(({ contentId }) => {
			expect(richTextOf(editorId)).toContain(`data-pnsrc="cid:${contentId}"`);
		});
		expect(JSON.stringify(saveRequests[saveRequests.length - 1].m)).toContain('aid-');
	});
});
