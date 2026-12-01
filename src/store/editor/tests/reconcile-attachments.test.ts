/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { reconcileAttachmentsAfterSave } from '../reconcile-attachments';
import { SavedAttachment, UnsavedAttachment } from 'types/attachments';

const saved = (partName: string, filename: string, size = 100): SavedAttachment => ({
	messageId: '123',
	partName,
	filename,
	contentType: 'application/pdf',
	size,
	isInline: false
});

const unsaved = (uploadId: string, filename: string, size = 100): UnsavedAttachment => ({
	uploadId,
	aid: `aid-${uploadId}`,
	filename,
	contentType: 'application/pdf',
	size,
	isInline: false,
	uploadStatus: { status: 'completed' }
});

const partNames = (attachments: Array<SavedAttachment>): Array<string> =>
	attachments.map((attachment) => attachment.partName);

describe('reconcileAttachmentsAfterSave', () => {
	it('turns the unsaved attachments of the request into the ones returned by the server', () => {
		const attachments = {
			savedAttachments: [saved('2', 'old.pdf')],
			unsavedAttachments: [unsaved('u1', 'new.pdf')]
		};

		const result = reconcileAttachmentsAfterSave({
			sent: attachments,
			current: attachments,
			saved: [saved('2', 'new.pdf'), saved('3', 'old.pdf')]
		});

		expect(partNames(result.savedAttachments)).toEqual(['2', '3']);
		expect(result.unsavedAttachments).toEqual([]);
	});

	it('does not bring back a saved attachment removed while the save was in flight', () => {
		const sent = {
			savedAttachments: [saved('2', 'old.pdf'), saved('3', 'keep.pdf')],
			unsavedAttachments: []
		};
		const current = { savedAttachments: [saved('3', 'keep.pdf')], unsavedAttachments: [] };

		const result = reconcileAttachmentsAfterSave({
			sent,
			current,
			saved: [saved('2', 'old.pdf'), saved('3', 'keep.pdf')]
		});

		expect(result.savedAttachments.map((attachment) => attachment.filename)).toEqual(['keep.pdf']);
	});

	it('finds the removed attachment even if the server has renumbered the parts', () => {
		const sent = {
			savedAttachments: [saved('2', 'old.pdf'), saved('3', 'keep.pdf')],
			unsavedAttachments: [unsaved('u1', 'new.pdf')]
		};
		const current = {
			savedAttachments: [saved('3', 'keep.pdf')],
			unsavedAttachments: [unsaved('u1', 'new.pdf')]
		};

		// The upload now comes first, so the part which was the "2" is now the "3"
		const result = reconcileAttachmentsAfterSave({
			sent,
			current,
			saved: [saved('2', 'new.pdf'), saved('3', 'old.pdf'), saved('4', 'keep.pdf')]
		});

		expect(result.savedAttachments).toEqual([saved('2', 'new.pdf'), saved('4', 'keep.pdf')]);
	});

	it('does not bring back an upload removed while the save was in flight', () => {
		const sent = { savedAttachments: [], unsavedAttachments: [unsaved('u1', 'removed.pdf')] };
		const current = { savedAttachments: [], unsavedAttachments: [] };

		const result = reconcileAttachmentsAfterSave({
			sent,
			current,
			saved: [saved('2', 'removed.pdf')]
		});

		expect(result.savedAttachments).toEqual([]);
		expect(result.unsavedAttachments).toEqual([]);
	});

	it('keeps the attachments added while the save was in flight', () => {
		const added = unsaved('u2', 'added.pdf');
		const sent = { savedAttachments: [], unsavedAttachments: [unsaved('u1', 'sent.pdf')] };
		const current = {
			savedAttachments: [],
			unsavedAttachments: [unsaved('u1', 'sent.pdf'), added]
		};

		const result = reconcileAttachmentsAfterSave({
			sent,
			current,
			saved: [saved('2', 'sent.pdf')]
		});

		expect(partNames(result.savedAttachments)).toEqual(['2']);
		expect(result.unsavedAttachments).toEqual([added]);
	});

	it('keeps the attachments with no upload id, like the ones picked from Files, apart', () => {
		const filesAttachment = (aid: string): UnsavedAttachment => ({
			aid,
			filename: 'from-files.pdf',
			contentType: 'application/pdf',
			size: 100,
			isInline: false
		});
		const sent = { savedAttachments: [], unsavedAttachments: [filesAttachment('a1')] };
		const current = {
			savedAttachments: [],
			unsavedAttachments: [filesAttachment('a1'), filesAttachment('a2')]
		};

		const result = reconcileAttachmentsAfterSave({
			sent,
			current,
			saved: [saved('2', 'from-files.pdf')]
		});

		expect(result.unsavedAttachments).toEqual([filesAttachment('a2')]);
	});

	it('removes only one of two attachments with the same name, the closest in size', () => {
		const sent = {
			savedAttachments: [saved('2', 'same.pdf', 5000)],
			unsavedAttachments: [unsaved('u1', 'same.pdf', 100)]
		};
		const current = {
			savedAttachments: [saved('2', 'same.pdf', 5000)],
			unsavedAttachments: []
		};

		const result = reconcileAttachmentsAfterSave({
			sent,
			current,
			saved: [saved('2', 'same.pdf', 102), saved('3', 'same.pdf', 5002)]
		});

		expect(result.savedAttachments).toEqual([saved('3', 'same.pdf', 5002)]);
	});

	it('matches the removed upload even if the server reports a slightly different size', () => {
		const sent = { savedAttachments: [], unsavedAttachments: [unsaved('u1', 'file.pdf', 1000)] };
		const current = { savedAttachments: [], unsavedAttachments: [] };

		const result = reconcileAttachmentsAfterSave({
			sent,
			current,
			saved: [saved('2', 'file.pdf', 1002)]
		});

		expect(result.savedAttachments).toEqual([]);
	});

	it('removes the inline image deleted during the save by its content id, not by its name', () => {
		const inlineSaved = (partName: string, contentId: string): SavedAttachment => ({
			...saved(partName, 'image.png', 500),
			isInline: true,
			contentId
		});
		const inlineUnsaved = (uploadId: string, contentId: string): UnsavedAttachment => ({
			...unsaved(uploadId, 'image.png', 500),
			isInline: true,
			contentId
		});

		// pasted screenshots all are called image.png and may weigh the same
		const result = reconcileAttachmentsAfterSave({
			sent: {
				savedAttachments: [],
				unsavedAttachments: [
					inlineUnsaved('u1', 'first@carbonio'),
					inlineUnsaved('u2', 'second@carbonio')
				]
			},
			current: {
				savedAttachments: [],
				unsavedAttachments: [inlineUnsaved('u1', 'first@carbonio')]
			},
			saved: [inlineSaved('2', 'first@carbonio'), inlineSaved('3', 'second@carbonio')]
		});

		expect(result.savedAttachments.map((attachment) => attachment.contentId)).toEqual([
			'first@carbonio'
		]);
	});
});
