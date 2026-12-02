/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { useCallback, useEffect, useMemo, useRef } from 'react';

import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { $dfs } from '@lexical/utils';
import { $getNodeByKey, HISTORIC_TAG, type LexicalEditor, type NodeKey } from 'lexical';

import { registerInlineImageConverter } from './inline-image-conversion-registry';
import { $isImageNode } from './nodes/image-node';
import { areContentIdsEqual } from 'commons/content-id-utils';
import { TIMEOUTS } from 'constants/index';
import {
	composeAttachmentDownloadUrl,
	getCidFromCidUrl,
	isDownloadServicedUrl
} from 'helpers/attachments';
import {
	dataUriToFile,
	fetchImageAsFile,
	getDataUriFileName,
	getInlineImageFileName,
	isDataImageUri
} from 'helpers/inline-images';
import { useInlineImagesSizeGuard } from 'hooks/use-inline-images-size-guard';
import { composeCidUrlFromContentId } from 'store/editor/editor-transformations';
import { useEditorIsDirty } from 'store/editor/hooks/statuses';
import { useEditorAttachments } from 'store/editor/index';
import { getBuriedInlineImage, isInlineImageBuried } from 'store/editor/inline-image-graveyard';
import { useEditorsStore } from 'store/editor/store';
import { MailsEditorV2 } from 'types/editor';

type InlineDataImageUploadPluginProps = {
	editorId: MailsEditorV2['id'];
};

type PendingImage = {
	key: NodeKey;
	src: string;
	/**
	 * `data-uri`: the image is embedded in the markup.
	 * `foreign-service-url`: the image is served by the download service from a
	 * part which does not belong to this message, e.g. copied from another email.
	 * `discarded`: the image was deleted and came back with an undo: its attachment is gone,
	 * but the bytes are kept aside.
	 * `unrecoverable`: same, but nothing is kept: it is a part of the draft the way the draft is
	 * now, which is not the part the image was, so it must not be downloaded.
	 */
	origin: 'data-uri' | 'foreign-service-url' | 'discarded' | 'unrecoverable';
	cidUrl?: string;
};

type ImageLookups = {
	isBuried: (cidUrl: string) => boolean;
	isOwnDraftUrl: (src: string) => boolean;
};

/** The id of the message whose part a download service url points at. */
function getDownloadServiceUrlMessageId(src: string): string | null {
	try {
		return new URL(src, window.location.origin).searchParams.get('id');
	} catch {
		return null;
	}
}

/**
 * Collects the images which are not backed by an attachment of this message and
 * have not been attempted yet. Must run inside an editor state read, since it
 * walks the current tree.
 */
function $collectPendingImages(
	attemptedKeys: Set<NodeKey>,
	isTrackedCidUrl: (cidUrl: string | undefined) => boolean,
	{ isBuried, isOwnDraftUrl }: ImageLookups
): Array<PendingImage> {
	return $dfs().reduce<Array<PendingImage>>((pending, { node }) => {
		if (!$isImageNode(node) || attemptedKeys.has(node.getKey())) {
			return pending;
		}
		const src = node.getSrc();
		const cidUrl = node.getCidUrl();
		const isTracked = isTrackedCidUrl(cidUrl);
		if (cidUrl && !isTracked && isBuried(cidUrl)) {
			pending.push({ key: node.getKey(), src, origin: 'discarded', cidUrl });
		} else if (isDataImageUri(src)) {
			pending.push({ key: node.getKey(), src, origin: 'data-uri' });
		} else if (isDownloadServicedUrl(src) && !isTracked) {
			pending.push({
				key: node.getKey(),
				src,
				origin: cidUrl && isOwnDraftUrl(src) ? 'unrecoverable' : 'foreign-service-url'
			});
		}
		return pending;
	}, []);
}

/** Points an image node at its uploaded counterpart, cid included. */
function repointImageNode(
	editor: LexicalEditor,
	key: NodeKey,
	src: string,
	cidUrl: string | undefined
): void {
	editor.update(
		() => {
			const node = $getNodeByKey(key);
			if ($isImageNode(node)) {
				node.setSrc(src);
				node.setCidUrl(cidUrl);
			}
		},
		// Not a step of the user: recorded, the next Ctrl+Z would undo the swap and the image, which
		// has no attachment any more, would be uploaded again, over and over. HISTORIC_TAG is what
		// the history plugin itself puts on the changes it applies, which it does not record. Unlike
		// `history-merge`, the change still reaches the store through the OnChangePlugin
		{ tag: HISTORIC_TAG }
	);
}

/**
 * Turns base64 `data:` images into real inline attachments.
 *
 * A signature is stored as a self-contained HTML snippet, so an image embedded
 * in it can only travel as a `data:` URI: while it is being edited in the
 * settings there is no draft to attach it to. Left as such in a sent message
 * that URI is stripped by several mail clients (Gmail among them), so an image
 * arriving in the composer — with the signature, or from an HTML paste — is
 * uploaded as an inline attachment and its node is repointed at the upload. That
 * restores the cid bookkeeping the rest of the compose pipeline relies on
 * (`exportDOM` writes `data-pnsrc`, then `replaceServiceUrlWithCidUrl` puts the
 * `cid:` src back on save draft / send) so the recipient gets a
 * `multipart/related` part instead of base64 markup.
 *
 * The same goes for the images copied from another message (alone or together
 * with text): they keep the download url of the part of that message, and the
 * cid it carries, neither of which exists in the message being written, so the
 * recipient would get a broken image. Any image served by the download service
 * whose cid is not an inline attachment of this message is downloaded and
 * uploaded as a new inline attachment.
 *
 * The conversion is deliberately **not** run on mount: uploading requires saving
 * the draft, and doing that just because a compose window was opened would leave
 * a draft and an orphan attachment behind for a message the user never wrote.
 * It is therefore triggered by the first real change to the editor
 * (`isDirty`), plus on demand from the send handlers through
 * {@link registerInlineImageConverter}, which covers sending a reply or a forward
 * without editing it at all.
 *
 * All the images found in a pass are uploaded as a **single** batch: one batch
 * means one `onUploadsEnd`, hence one draft save. Uploading them one by one
 * would coalesce several saves into the debounce, and `lodash.debounce` keeps
 * only the arguments of the last call, silently dropping the other batches'
 * completion callbacks.
 *
 * Nodes are repointed by watching `savedAttachments` rather than through the
 * upload's own completion callback, so the conversion completes whichever draft
 * save persists the attachment (its own immediate one, or one already running
 * and which would have made it skip).
 */
export const InlineDataImageUploadPlugin = ({
	editorId
}: InlineDataImageUploadPluginProps): null => {
	const [editor] = useLexicalComposerContext();
	const { addInlineAttachments, discardInlineAttachments } = useEditorAttachments(editorId);
	const canAddInlineImages = useInlineImagesSizeGuard(editorId);
	const isDirty = useEditorIsDirty(editorId);
	const savedAttachments = useEditorsStore((state) => state.editors[editorId]?.savedAttachments);

	/** Nodes already uploaded, so an update does not upload them a second time. */
	const attemptedKeysRef = useRef<Set<NodeKey>>(new Set());
	/** Content id -> node waiting to be repointed once the draft save persists it. */
	const pendingRef = useRef<Map<string, NodeKey>>(new Map());
	/** Resolvers of the promises handed to the send handlers. */
	const waitersRef = useRef<Array<() => void>>([]);
	const uploadCountRef = useRef(0);
	/** Downloads of images copied from other messages, still in progress. */
	const fetchesRef = useRef<Set<Promise<void>>>(new Set());
	/**
	 * Whether the user did something which justifies creating a draft. Latched:
	 * `isDirty` goes back to false after every successful save.
	 */
	const startedRef = useRef(false);

	const releaseWaiters = useCallback((): void => {
		waitersRef.current.forEach((resolve) => resolve());
		waitersRef.current = [];
	}, []);

	/** Forgets an image waiting for the draft save and discards its inline attachment. */
	const abandon = useCallback(
		(contentId: string): void => {
			const key = pendingRef.current.get(contentId);
			if (key !== undefined) {
				// the node may come back with an undo, and has to be looked at again
				attemptedKeysRef.current.delete(key);
			}
			pendingRef.current.delete(contentId);
			const cidUrl = composeCidUrlFromContentId(contentId);
			if (cidUrl) {
				discardInlineAttachments([cidUrl]);
			}
			if (pendingRef.current.size === 0) {
				releaseWaiters();
			}
		},
		[discardInlineAttachments, releaseWaiters]
	);

	/** The user deleted an image before its upload was saved: nothing has to be attached. */
	const dropRemovedImages = useCallback((): void => {
		if (pendingRef.current.size === 0) {
			return;
		}
		const removedContentIds = editor.getEditorState().read(() =>
			Array.from(pendingRef.current)
				.filter(([, key]) => $getNodeByKey(key) === null)
				.map(([contentId]) => contentId)
		);
		removedContentIds.forEach(abandon);
	}, [abandon, editor]);

	/** Drops the images whose bytes are lost: a cid which will never exist must not be sent. */
	const removeNodes = useCallback(
		(keys: Array<NodeKey>): void => {
			editor.update(
				() => {
					keys.forEach((key) => $getNodeByKey(key)?.remove());
				},
				{ tag: HISTORIC_TAG }
			);
		},
		[editor]
	);

	const lookups = useMemo<ImageLookups>(
		() => ({
			isBuried: (cidUrl): boolean => isInlineImageBuried(editorId, cidUrl),
			// The url of the part of this very draft: the parts are renumbered at every save, so the
			// url of an image which is not an attachment any more points to another part, or to none
			isOwnDraftUrl: (src): boolean => {
				const draftId = useEditorsStore.getState().editors[editorId]?.did;
				return draftId !== undefined && getDownloadServiceUrlMessageId(src) === draftId;
			}
		}),
		[editorId]
	);

	const upload = useCallback(
		(files: Array<File>, keys: Array<NodeKey>): void => {
			// Same limit as the images picked or pasted by the user: the message
			// would be refused when sent anyway, since the image is part of its body
			// or of its attachments. The images are dropped, instead of being left as
			// `data:` URIs, which would only postpone the failure to the send.
			if (!canAddInlineImages(files)) {
				editor.update(
					() => {
						keys.forEach((key) => $getNodeByKey(key)?.remove());
					},
					{ tag: HISTORIC_TAG }
				);
				return;
			}
			const failedUploads = new Map<string, { key: NodeKey; contentId: string }>();
			const unsavedAttachments = addInlineAttachments(files, {
				saveImmediately: true,
				// An image which cannot be uploaded can never be attached: it is dropped like
				// the ones which are too big, otherwise its failed upload would block the send
				// and the user has no row to remove it from
				onUploadError: (_file, uploadId): void => {
					const failed = failedUploads.get(uploadId);
					if (!failed) {
						return;
					}
					editor.update(
						() => {
							$getNodeByKey(failed.key)?.remove();
						},
						{ tag: HISTORIC_TAG }
					);
					abandon(failed.contentId);
				}
			});
			// The returned unsaved attachments are positional with `files`, and each
			// already carries the content id the draft save will persist.
			unsavedAttachments.forEach((unsavedAttachment, index) => {
				const key = keys[index];
				if (unsavedAttachment.contentId && key !== undefined) {
					pendingRef.current.set(unsavedAttachment.contentId, key);
					if (unsavedAttachment.uploadId) {
						failedUploads.set(unsavedAttachment.uploadId, {
							key,
							contentId: unsavedAttachment.contentId
						});
					}
				}
			});
		},
		[abandon, addInlineAttachments, canAddInlineImages, editor]
	);

	/** Whether the cid refers to an inline attachment of this very message. */
	const isTrackedCidUrl = useCallback(
		(cidUrl: string | undefined): boolean => {
			const cid = cidUrl ? getCidFromCidUrl(cidUrl) : null;
			if (!cid) {
				return false;
			}
			const { savedAttachments: saved = [], unsavedAttachments: unsaved = [] } =
				useEditorsStore.getState().editors[editorId] ?? {};
			return [...saved, ...unsaved].some(
				(attachment) =>
					attachment.isInline &&
					attachment.contentId !== undefined &&
					areContentIdsEqual(attachment.contentId, cid)
			);
		},
		[editorId]
	);

	/**
	 * Downloads the images copied from another message and uploads them as
	 * inline attachments of this one. Their download url belongs to the other
	 * message, so it cannot be resolved by the recipient: they need a part of
	 * their own. The images whose download fails (or whose node is gone in the
	 * meantime) are left untouched.
	 */
	const fetchAndUpload = useCallback(
		(images: Array<PendingImage>): void => {
			const task: Promise<void> = Promise.all(
				images.map(({ src, origin, cidUrl }) => {
					if (origin === 'discarded' && cidUrl) {
						return getBuriedInlineImage(editorId, cidUrl);
					}
					uploadCountRef.current += 1;
					const index = uploadCountRef.current;
					return fetchImageAsFile(src, (mimeType) => getInlineImageFileName(mimeType, index));
				})
			)
				.then((fetchedFiles) => {
					const stillInEditor = editor
						.getEditorState()
						.read(() => images.map(({ key }) => $getNodeByKey(key) !== null));
					const files: Array<File> = [];
					const keys: Array<NodeKey> = [];
					const lostKeys: Array<NodeKey> = [];
					fetchedFiles.forEach((file, index) => {
						if (!stillInEditor[index]) {
							return;
						}
						if (file) {
							files.push(file);
							keys.push(images[index].key);
						} else if (images[index].origin === 'discarded') {
							// The bytes of a deleted image are gone: the image would be sent as a cid which
							// does not exist
							lostKeys.push(images[index].key);
						}
					});
					if (lostKeys.length > 0) {
						removeNodes(lostKeys);
					}
					if (files.length > 0) {
						upload(files, keys);
					}
				})
				.finally(() => {
					fetchesRef.current.delete(task);
				});
			fetchesRef.current.add(task);
		},
		[editor, editorId, removeNodes, upload]
	);

	const convert = useCallback((): void => {
		const pending = editor
			.getEditorState()
			.read(() => $collectPendingImages(attemptedKeysRef.current, isTrackedCidUrl, lookups));
		if (pending.length === 0) {
			return;
		}
		pending.forEach(({ key }) => attemptedKeysRef.current.add(key));

		const files: Array<File> = [];
		const keys: Array<NodeKey> = [];
		pending.forEach(({ key, src, origin }) => {
			if (origin !== 'data-uri') {
				return;
			}
			uploadCountRef.current += 1;
			const file = dataUriToFile(src, getDataUriFileName(src, uploadCountRef.current));
			if (file) {
				files.push(file);
				keys.push(key);
			}
		});
		if (files.length > 0) {
			upload(files, keys);
		}

		const unrecoverableImages = pending.filter(({ origin }) => origin === 'unrecoverable');
		if (unrecoverableImages.length > 0) {
			removeNodes(unrecoverableImages.map(({ key }) => key));
		}

		const imagesToDownload = pending.filter(
			({ origin }) => origin === 'foreign-service-url' || origin === 'discarded'
		);
		if (imagesToDownload.length > 0) {
			fetchAndUpload(imagesToDownload);
		}
	}, [editor, fetchAndUpload, isTrackedCidUrl, lookups, removeNodes, upload]);

	// Trigger: the first real change to the message.
	useEffect(() => {
		if (!isDirty) {
			return;
		}
		startedRef.current = true;
		convert();
	}, [convert, isDirty]);

	// Trigger: any later change, e.g. pasting HTML which carries a data URI image.
	useEffect(
		() =>
			editor.registerUpdateListener(() => {
				dropRemovedImages();
				if (startedRef.current) {
					convert();
				}
			}),
		[convert, dropRemovedImages, editor]
	);

	// Repoint the nodes as soon as the draft save persists their attachments.
	useEffect(() => {
		if (pendingRef.current.size === 0) {
			return;
		}
		pendingRef.current.forEach((key, contentId) => {
			const saved = savedAttachments?.find(
				(attachment) =>
					attachment.isInline &&
					attachment.contentId !== undefined &&
					areContentIdsEqual(attachment.contentId, contentId)
			);
			if (!saved) {
				return;
			}
			const downloadServiceUrl = composeAttachmentDownloadUrl(saved);
			if (downloadServiceUrl && saved.contentId) {
				repointImageNode(
					editor,
					key,
					downloadServiceUrl,
					composeCidUrlFromContentId(saved.contentId) ?? undefined
				);
			}
			pendingRef.current.delete(contentId);
			// Done with this node: a later undo can bring back an older state of it, which has to be
			// looked at again
			attemptedKeysRef.current.delete(key);
		});
		if (pendingRef.current.size === 0) {
			releaseWaiters();
		}
	}, [editor, releaseWaiters, savedAttachments]);

	/**
	 * Converts whatever is left and resolves once every image carries a cid.
	 * Resolves anyway after a timeout: a stuck upload must not block the send.
	 */
	const ensureConverted = useCallback((): Promise<void> => {
		startedRef.current = true;
		convert();
		const fetching = Array.from(fetchesRef.current);
		if (fetching.length === 0 && pendingRef.current.size === 0) {
			return Promise.resolve();
		}
		return new Promise<void>((resolve) => {
			setTimeout(resolve, TIMEOUTS.INLINE_IMAGES_CONVERSION);
			// The uploads of the images being fetched start only once the fetch is
			// over: until then there is nothing pending to wait for.
			Promise.allSettled(fetching).then(() => {
				if (pendingRef.current.size === 0) {
					resolve();
					return;
				}
				waitersRef.current.push(resolve);
			});
		});
	}, [convert]);

	useEffect(
		() => registerInlineImageConverter(editorId, ensureConverted),
		[editorId, ensureConverted]
	);

	return null;
};
