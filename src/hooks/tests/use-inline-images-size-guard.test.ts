/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { wouldExceedMaxMessageSize } from '../use-inline-images-size-guard';
import { UnsavedAttachment } from 'types/attachments';
import { MailsEditorV2 } from 'types/editor';

const MAX_SIZE = 10_000;

const textWith = (richText: string): MailsEditorV2['text'] => ({ plainText: '', richText });

const editorWith = ({
	size = 0,
	unsavedAttachments = [],
	richText = ''
}: {
	size?: number;
	unsavedAttachments?: Array<UnsavedAttachment>;
	richText?: string;
}): Pick<MailsEditorV2, 'size' | 'unsavedAttachments' | 'text'> => ({
	size,
	unsavedAttachments,
	text: textWith(richText)
});

const unsavedAttachment = (
	size: number,
	status?: 'running' | 'completed' | 'aborted',
	contentId?: string
): UnsavedAttachment =>
	({
		size,
		isInline: true,
		contentId,
		uploadStatus: status ? { status } : undefined
	}) as unknown as UnsavedAttachment;

describe('wouldExceedMaxMessageSize', () => {
	it('lets through images that fit, counting the base64 overhead like the server does', () => {
		// 7000 * 1.33 = 9310 < 10000
		expect(
			wouldExceedMaxMessageSize({
				editor: editorWith({}),
				files: [{ size: 7000 }],
				maxMessageSize: MAX_SIZE
			})
		).toBe(false);
		// 7600 * 1.33 = 10108 > 10000 although the raw size is below the limit
		expect(
			wouldExceedMaxMessageSize({
				editor: editorWith({}),
				files: [{ size: 7600 }],
				maxMessageSize: MAX_SIZE
			})
		).toBe(true);
	});

	it('refuses several images that fit one by one but not together', () => {
		const files = [{ size: 4000 }, { size: 4000 }];
		expect(
			wouldExceedMaxMessageSize({
				editor: editorWith({}),
				files: files.slice(0, 1),
				maxMessageSize: MAX_SIZE
			})
		).toBe(false);
		expect(
			wouldExceedMaxMessageSize({ editor: editorWith({}), files, maxMessageSize: MAX_SIZE })
		).toBe(true);
	});

	it('counts the size of the saved draft', () => {
		expect(
			wouldExceedMaxMessageSize({
				editor: editorWith({ size: 8000 }),
				files: [{ size: 2000 }],
				maxMessageSize: MAX_SIZE
			})
		).toBe(true);
	});

	it('counts the files uploaded or being uploaded that are not saved yet, but not the aborted ones', () => {
		const editor = editorWith({
			unsavedAttachments: [unsavedAttachment(3000, 'running'), unsavedAttachment(9000, 'aborted')]
		});
		// 3000 (running) + 5000 = 8000 * 1.33 > 10000; the aborted 9000 is ignored
		expect(
			wouldExceedMaxMessageSize({ editor, files: [{ size: 5000 }], maxMessageSize: MAX_SIZE })
		).toBe(true);
		// 3000 + 2000 = 5000 * 1.33 < 10000
		expect(
			wouldExceedMaxMessageSize({ editor, files: [{ size: 2000 }], maxMessageSize: MAX_SIZE })
		).toBe(false);
	});

	it('does not count an image that has been removed from the body, even if it is not saved yet', () => {
		const unsavedAttachments = [unsavedAttachment(8000, 'completed', 'removed@carbonio')];
		const files = [{ size: 5000 }];
		// the image is still in the body: 8000 + 5000 = 13000 * 1.33 > 10000
		expect(
			wouldExceedMaxMessageSize({
				editor: editorWith({
					unsavedAttachments,
					richText: '<p><img data-pnsrc="cid:removed@carbonio" /></p>'
				}),
				files,
				maxMessageSize: MAX_SIZE
			})
		).toBe(true);
		// once removed, only the new image counts: 5000 * 1.33 < 10000
		expect(
			wouldExceedMaxMessageSize({
				editor: editorWith({ unsavedAttachments, richText: '<p></p>' }),
				files,
				maxMessageSize: MAX_SIZE
			})
		).toBe(false);
	});

	it.each([
		['0 (no limit on the server)', 0],
		['a missing setting (NaN)', NaN]
	])('never refuses images when the maximum size is %s', (_label, maxMessageSize) => {
		expect(
			wouldExceedMaxMessageSize({
				editor: editorWith({ size: 50_000_000 }),
				files: [{ size: 50_000_000 }],
				maxMessageSize
			})
		).toBe(false);
	});
});
