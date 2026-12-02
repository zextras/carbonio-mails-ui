/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import {
	buryInlineImage,
	clearInlineImages,
	forgetPersistedInlineImages,
	getBuriedInlineImage,
	getPendingInlineImage,
	isInlineImageBuried,
	MAX_BURIED_BYTES,
	rememberPendingInlineImage
} from 'store/editor/inline-image-graveyard';

const EDITOR_ID = 'editor-graveyard';

const imageOf = (name: string): File => new File(['x'], name, { type: 'image/png' });

describe('inline image graveyard', () => {
	afterEach(() => {
		clearInlineImages(EDITOR_ID);
	});

	it('finds a buried image whichever way its content id is written', async () => {
		const image = imageOf('a.png');
		buryInlineImage(EDITOR_ID, '<a@carbonio>', image, 1);

		expect(isInlineImageBuried(EDITOR_ID, 'cid:a@carbonio')).toBe(true);
		expect(await getBuriedInlineImage(EDITOR_ID, 'a@carbonio')).toBe(image);
	});

	it('keeps a buried image after it has been taken, the undo can bring it back again', async () => {
		buryInlineImage(EDITOR_ID, 'a@carbonio', imageOf('a.png'), 1);

		await getBuriedInlineImage(EDITOR_ID, 'a@carbonio');

		expect(isInlineImageBuried(EDITOR_ID, 'a@carbonio')).toBe(true);
	});

	it('resolves the image which is still being downloaded', async () => {
		const image = imageOf('a.png');
		buryInlineImage(EDITOR_ID, 'a@carbonio', Promise.resolve(image), 1);

		expect(await getBuriedInlineImage(EDITOR_ID, 'a@carbonio')).toBe(image);
	});

	it('does not keep an image which is bigger than the limit', () => {
		buryInlineImage(EDITOR_ID, 'big@carbonio', imageOf('big.png'), MAX_BURIED_BYTES + 1);

		expect(isInlineImageBuried(EDITOR_ID, 'big@carbonio')).toBe(false);
	});

	it('drops the oldest images when the limit is exceeded, never the one just buried', () => {
		const half = MAX_BURIED_BYTES / 2;
		buryInlineImage(EDITOR_ID, 'first@carbonio', imageOf('1.png'), half);
		buryInlineImage(EDITOR_ID, 'second@carbonio', imageOf('2.png'), half);
		buryInlineImage(EDITOR_ID, 'third@carbonio', imageOf('3.png'), half);

		expect(isInlineImageBuried(EDITOR_ID, 'first@carbonio')).toBe(false);
		expect(isInlineImageBuried(EDITOR_ID, 'second@carbonio')).toBe(true);
		expect(isInlineImageBuried(EDITOR_ID, 'third@carbonio')).toBe(true);
	});

	it('does not mix the images of two editors', () => {
		buryInlineImage(EDITOR_ID, 'a@carbonio', imageOf('a.png'), 1);

		expect(isInlineImageBuried('another-editor', 'a@carbonio')).toBe(false);
	});

	it('forgets the file of an upload once the draft persisted it, and only that one', () => {
		rememberPendingInlineImage(EDITOR_ID, 'a@carbonio', imageOf('a.png'));
		rememberPendingInlineImage(EDITOR_ID, 'b@carbonio', imageOf('b.png'));

		forgetPersistedInlineImages(EDITOR_ID, [
			{ isInline: true, contentId: '<a@carbonio>' },
			{ isInline: false, contentId: 'b@carbonio' }
		]);

		expect(getPendingInlineImage(EDITOR_ID, 'a@carbonio')).toBeUndefined();
		expect(getPendingInlineImage(EDITOR_ID, 'b@carbonio')).toBeDefined();
	});

	it('forgets everything about an editor which is gone', () => {
		rememberPendingInlineImage(EDITOR_ID, 'a@carbonio', imageOf('a.png'));
		buryInlineImage(EDITOR_ID, 'b@carbonio', imageOf('b.png'), 1);

		clearInlineImages(EDITOR_ID);

		expect(getPendingInlineImage(EDITOR_ID, 'a@carbonio')).toBeUndefined();
		expect(isInlineImageBuried(EDITOR_ID, 'b@carbonio')).toBe(false);
	});
});
