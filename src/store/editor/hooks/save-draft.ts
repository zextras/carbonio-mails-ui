/*
 * SPDX-FileCopyrightText: 2023 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { useCallback, useMemo } from 'react';

import { getUserSettings } from '@zextras/carbonio-shell-ui';
import { debounce } from 'lodash';
import { useTranslation } from 'react-i18next';

import { TIMEOUTS } from '../../../constants';
import { buildSavedAttachments } from '../../../helpers/attachments';
import { useUiUtilities } from 'hooks/use-ui-utilities';
import { normalizeMailMessageFromSoap } from 'normalizations/normalize-message';
import { getEditor } from 'store/editor/hooks/editors';
import {
	computeDraftSaveAllowedStatus,
	useEditorDraftSaveAllowedStatus,
	useEditorSetDirty
} from 'store/editor/hooks/statuses';
import { useEditorsStore } from 'store/editor/store';
import { saveDraftEmailStoreAction } from 'store/emails/actions/save-draft-action';
import { EditorOperationAllowedStatus, MailsEditorV2 } from 'types/editor';

export type SaveDraftOptions = {
	onComplete?: () => void;
	onError?: (error: string) => void;
};

export type SaveDraftFunction = (options?: SaveDraftOptions) => void;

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
 * Tells whether a draft save is running for the given editor
 * @param editorId
 */
export const isDraftSaveRunning = (editorId: MailsEditorV2['id']): boolean =>
	useEditorsStore.getState().editors[editorId]?.draftSaveProcessStatus?.status === 'running';

/**
 * Resolves when no draft save is running for the given editor
 * @param editorId
 */
export const waitForDraftSaveComplete = (editorId: MailsEditorV2['id']): Promise<void> =>
	new Promise<void>((resolve) => {
		if (!isDraftSaveRunning(editorId)) {
			resolve();
			return;
		}
		const unsubscribe = useEditorsStore.subscribe((state) => {
			const newStatus = state.editors[editorId]?.draftSaveProcessStatus?.status;
			if (newStatus !== 'running') {
				unsubscribe();
				resolve();
			}
		});
		const statusAfterSubscribe =
			useEditorsStore.getState().editors[editorId]?.draftSaveProcessStatus?.status;
		if (statusAfterSubscribe !== 'running') {
			unsubscribe();
			resolve();
		}
	});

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
	const { resetDirty } = useEditorSetDirty(editorId);

	const saveDraftFromEditor = useCallback(
		(options?: SaveDraftOptions): void => {
			const editor = getEditor({ id: editorId });
			if (!editor) {
				console.warn('Cannot find the editor', editorId);
				return;
			}

			const allowedStatus = computeDraftSaveAllowedStatus(editor);
			if (!allowedStatus.allowed) {
				options?.onError?.(allowedStatus.reason ?? '');
				return;
			}

			const handleError = (err: string, code?: string): void => {
				useEditorsStore.getState().setDraftSaveProcessStatus(editorId, {
					status: 'aborted',
					abortReason: err
				});

				let label = t('label.error_try_again', 'Something went wrong, please try again');
				if (code === 'mail.NO_SUCH_MSG') {
					label = t(
						'label.draft_missing_reattach',
						'The draft or an attached message was deleted. Remove any unavailable attachments, reattach the files and save again.'
					);
				} else if (code === 'mail.NO_SUCH_UPLOAD') {
					label = t(
						'label.draft_attachment_expired',
						'An attachment has expired. Remove it, attach the file again and save.'
					);
				}
				createSnackbar({
					key: `save-draft`,
					replace: true,
					severity: 'error',
					label,
					autoHideTimeout:
						code === 'mail.NO_SUCH_MSG' || code === 'mail.NO_SUCH_UPLOAD' ? 10000 : 3000
				});
				options?.onError && options.onError(err);
			};

			// Update messages store
			saveDraftEmailStoreAction({ editor })
				.then((res) => {
					if ('Fault' in res) {
						handleError(res.Fault.Detail?.Error?.Detail, res.Fault.Detail?.Error?.Code);
						return;
					}

					if (!res.m) {
						handleError(
							t('label.save_draft.incomplete_response', 'The save draft response is incomplete')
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
					useEditorsStore.getState().removeUnsavedAttachments(editorId);
					const savedAttachments = buildSavedAttachments(mailMessage);

					useEditorsStore.getState().setSavedAttachments(editorId, savedAttachments);
					useEditorsStore.getState().setDraftSaveProcessStatus(editorId, {
						status: 'completed',
						lastSaveTimestamp: new Date()
					});
					resetDirty();
					options?.onComplete?.();
				})
				.catch((err) => {
					handleError(String(err));
				});

			useEditorsStore.getState().setDraftSaveProcessStatus(editorId, {
				status: 'running'
			});
		},
		[createSnackbar, editorId, resetDirty, t]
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
	const { resetDirty } = useEditorSetDirty(editorId);

	const immediateInvoker = useCallback(
		(options?: SaveDraftOptions): void => {
			debouncedSaveDraft.cancel();
			const finalOptions = {
				...options,
				onComplete: (): void => {
					resetDirty();
					options?.onComplete?.();
				}
			};
			immediateSaveDraft(finalOptions);
		},
		[debouncedSaveDraft, immediateSaveDraft, resetDirty]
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
