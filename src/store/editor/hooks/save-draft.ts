/*
 * SPDX-FileCopyrightText: 2023 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { useCallback, useMemo } from 'react';

import { getUserSettings } from '@zextras/carbonio-shell-ui';
import { debounce } from 'lodash';
import { useTranslation } from 'react-i18next';

import { PROCESS_STATUS, TIMEOUTS } from '../../../constants';
import { buildSavedAttachments } from '../../../helpers/attachments';
import { getComposeErrorSnackbarProps } from '../../../helpers/compose-errors';
import { useUiUtilities } from 'hooks/use-ui-utilities';
import { normalizeMailMessageFromSoap } from 'normalizations/normalize-message';
import { filterUploadedUnsavedAttachments } from 'store/editor/editor-utils';
import { getEditor } from 'store/editor/hooks/editors';
import {
	computeDraftSaveAllowedStatus,
	useEditorDraftSaveAllowedStatus
} from 'store/editor/hooks/statuses';
import { forgetPersistedInlineImages } from 'store/editor/inline-image-graveyard';
import { reconcileAttachmentsAfterSave } from 'store/editor/reconcile-attachments';
import { useEditorsStore } from 'store/editor/store';
import { saveDraftEmailStoreAction } from 'store/emails/actions/save-draft-action';
import { EditorOperationAllowedStatus, MailsEditorV2 } from 'types/editor';

export type SaveDraftOptions = {
	onComplete?: () => void;
	onError?: (error: string) => void;
};

export type SaveDraftFunction = (options?: SaveDraftOptions) => void;

/**
 * The saves requested for an editor while another one was running, waiting for it to end.
 * Each entry carries the callbacks of its request, which are notified by the save that
 * serves it
 */
const queuedSaves = new Map<MailsEditorV2['id'], Array<SaveDraftOptions | undefined>>();

/**
 * Takes the requests queued for the editor, merging them into a single save: the options
 * returned notify the callbacks of all the merged requests. Returns undefined when no
 * request has been queued
 */
const takeQueuedSave = (editorId: MailsEditorV2['id']): SaveDraftOptions | undefined => {
	const queue = queuedSaves.get(editorId);
	queuedSaves.delete(editorId);
	if (!queue) {
		return undefined;
	}
	return {
		onComplete: (): void => queue.forEach((options) => options?.onComplete?.()),
		onError: (error: string): void => queue.forEach((options) => options?.onError?.(error))
	};
};

const DURATION_UNIT_TO_MILLIS: Record<string, number> = {
	ms: 1,
	s: 1000,
	m: 60 * 1000,
	h: 60 * 60 * 1000,
	d: 24 * 60 * 60 * 1000
};

const DURATION_PATTERN = /^(\d+)(ms|[smhd])$/;

/**
 * Parses a Zimbra duration string (e.g. `30s`, `2m`, `500ms`) into milliseconds.
 * Returns `undefined` when the value is missing or does not match a supported
 * `<amount><unit>` format.
 */
function parseDurationToMillis(value: string | undefined): number | undefined {
	if (!value) {
		return undefined;
	}
	const match = DURATION_PATTERN.exec(value.trim());
	if (!match) {
		return undefined;
	}
	const [, amount, unit] = match;
	return parseInt(amount, 10) * DURATION_UNIT_TO_MILLIS[unit];
}

/**
 * Returns the delay used to debounce the draft auto-save, reading it from the
 * `zimbraPrefAutoSaveDraftInterval` user preference.
 *
 * The configured value is respected as-is. When the preference is missing,
 * invalid or set to zero (auto-save disabled from a Zimbra standpoint is not
 * supported here) the default {@link TIMEOUTS.DRAFT_SAVE_DELAY} is used.
 */
function getDraftSaveDelay(): number {
	const autoSaveDraftInterval = getUserSettings().prefs.zimbraPrefAutoSaveDraftInterval as
		| string
		| undefined;
	const configuredDelay = parseDurationToMillis(autoSaveDraftInterval);
	if (configuredDelay === undefined || configuredDelay <= 0) {
		return TIMEOUTS.DRAFT_SAVE_DELAY;
	}
	return configuredDelay;
}

/**
 *
 * @param editorId
 * @param options
 */
export const useSaveDraftFromEditor = (
	editorId: MailsEditorV2['id']
): {
	debouncedSaveDraft: ReturnType<typeof debounce<SaveDraftFunction>>;
	immediateSaveDraft: SaveDraftFunction;
} => {
	const { createSnackbar } = useUiUtilities();
	const [t] = useTranslation();

	const saveDraftFromEditor = useCallback(
		function saveDraft(options?: SaveDraftOptions): void {
			const editor = getEditor({ id: editorId });
			if (!editor) {
				console.warn('Cannot find the editor', editorId);
				return;
			}

			// Only one save at a time, otherwise the response of the first one would be
			// applied over the changes covered by the second one. The request is not
			// dropped: it is executed as soon as the running save ends
			if (editor.draftSaveProcessStatus?.status === PROCESS_STATUS.RUNNING) {
				queuedSaves.set(editorId, [...(queuedSaves.get(editorId) ?? []), options]);
				return;
			}

			if (!computeDraftSaveAllowedStatus(editor).allowed) {
				return;
			}

			// What the request covers: anything changed after this point must survive the response.
			// The uploads still running or failed are not part of the request: they stay unsaved
			const requestRevision = editor.revision;
			const sentAttachments = {
				savedAttachments: editor.savedAttachments,
				unsavedAttachments: filterUploadedUnsavedAttachments(editor.unsavedAttachments)
			};

			const runQueuedSave = (previousSaveSucceeded: boolean): void => {
				const queuedOptions = takeQueuedSave(editorId);
				const currentEditor = getEditor({ id: editorId });
				if (!queuedOptions || !currentEditor) {
					return;
				}
				// The save which has just succeeded already covers the requests queued before
				// something else changed: there is nothing more to send
				if (previousSaveSucceeded && currentEditor.revision === requestRevision) {
					queuedOptions.onComplete?.();
					return;
				}
				saveDraft(queuedOptions);
			};

			const handleError = (abortReason: string, error: unknown): void => {
				useEditorsStore.getState().setDraftSaveProcessStatus(editorId, {
					status: 'aborted',
					abortReason
				});

				const { message, timeout } = getComposeErrorSnackbarProps(
					error,
					t,
					editor.unsavedAttachments
				);
				createSnackbar({
					key: `save-draft`,
					replace: true,
					severity: 'error',
					label: message,
					autoHideTimeout: timeout
				});
				options?.onError && options.onError(abortReason);
				runQueuedSave(false);
			};

			// Update messages store
			saveDraftEmailStoreAction({ editor })
				.then((res) => {
					if ('Fault' in res) {
						handleError(res.Fault.Detail?.Error?.Detail, res);
						return;
					}

					if (!res.m) {
						handleError(
							t('label.save_draft.incomplete_response', 'The save draft response is incomplete'),
							res
						);
						return;
					}

					const mailMessage = normalizeMailMessageFromSoap({
						m: res.m[0],
						isComplete: true,
						html: editor.isRichText
					});
					useEditorsStore.getState().setDid(editorId, mailMessage.id);
					useEditorsStore.getState().setSize(editorId, mailMessage.size);

					const currentEditor = getEditor({ id: editorId });
					if (currentEditor) {
						const reconciledAttachments = reconcileAttachmentsAfterSave({
							sent: sentAttachments,
							current: currentEditor,
							saved: buildSavedAttachments(mailMessage)
						});
						useEditorsStore.getState().setAttachments(editorId, reconciledAttachments);
						// The draft holds these images now: the server has them, no need to keep the files
						forgetPersistedInlineImages(editorId, reconciledAttachments.savedAttachments);
					}

					useEditorsStore.getState().setDraftSaveProcessStatus(editorId, {
						status: 'completed',
						lastSaveTimestamp: new Date()
					});
					useEditorsStore.getState().markDraftSaved(editorId, requestRevision);
					options?.onComplete?.();
					runQueuedSave(true);
				})
				.catch((err) => {
					useEditorsStore.getState().setDraftSaveProcessStatus(editorId, {
						status: 'aborted',
						abortReason: err
					});
					handleError(err, err);
					options?.onError?.(err);
				});

			useEditorsStore.getState().setDraftSaveProcessStatus(editorId, {
				status: 'running'
			});
		},
		[createSnackbar, editorId, t]
	);

	const delay = getDraftSaveDelay();
	return useMemo(
		() => ({
			debouncedSaveDraft: debounce(saveDraftFromEditor, delay),
			immediateSaveDraft: saveDraftFromEditor
		}),
		[delay, saveDraftFromEditor]
	);
};

/**
 * Returns the reactive status for the draft save operation.
 * If some change on the editor data will cause the ability/inability to
 * perform a draft save the status will be updated.
 *
 * The hook returns also the functions to invoke the draft save, a debounced version
 * and a normal version
 *
 * @param editorId
 */
export const useEditorDraftSave = (
	editorId: MailsEditorV2['id']
): {
	status: EditorOperationAllowedStatus;
	saveDraft: (options?: SaveDraftOptions) => void;
} => {
	const { immediateSaveDraft, debouncedSaveDraft } = useSaveDraftFromEditor(editorId);
	const status = useEditorDraftSaveAllowedStatus(editorId);

	const immediateInvoker = useCallback(
		(options?: SaveDraftOptions): void => {
			debouncedSaveDraft.cancel();
			immediateSaveDraft(options);
		},
		[debouncedSaveDraft, immediateSaveDraft]
	);

	return useMemo(
		() => ({
			status,
			saveDraft: immediateInvoker
		}),
		[immediateInvoker, status]
	);
};

/**
 * Returns the reactive status of the draft save process
 * @param editorId
 */
export const useEditorDraftSaveProcessStatus = (
	editorId: MailsEditorV2['id']
): MailsEditorV2['draftSaveProcessStatus'] =>
	useEditorsStore((state) => state.editors[editorId].draftSaveProcessStatus);
