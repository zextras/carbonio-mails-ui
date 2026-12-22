/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

export type ShareInvite = {
	grantorId: string;
	grantorName: string;
	granteeName: string;
	folderId: string;
	folderName: string;
	view: string;
	rights: string;
};

/**
 * Reads the xml/x-share part of a share invitation.
 * Returns undefined when the part is not a share invitation or lacks a field the invitation card needs,
 * so that the message is shown as a normal mail.
 */
export const parseShareInvite = (content: string | undefined): ShareInvite | undefined => {
	if (!content) {
		return undefined;
	}
	const xml = new DOMParser().parseFromString(content, 'application/xml');
	const share = xml.documentElement;
	if (share.localName !== 'share' || xml.getElementsByTagName('parsererror').length > 0) {
		return undefined;
	}
	const grantor = share.getElementsByTagName('grantor')[0];
	const grantee = share.getElementsByTagName('grantee')[0];
	const link = share.getElementsByTagName('link')[0];

	const grantorId = grantor?.getAttribute('id');
	const grantorName = grantor?.getAttribute('name');
	const granteeName = grantee?.getAttribute('name');
	const folderId = link?.getAttribute('id');
	const folderName = link?.getAttribute('name');
	const view = link?.getAttribute('view');
	const rights = link?.getAttribute('perm');
	if (
		!grantorId ||
		grantorName == null ||
		granteeName == null ||
		!folderId ||
		folderName == null ||
		!view ||
		!rights
	) {
		return undefined;
	}
	return { grantorId, grantorName, granteeName, folderId, folderName, view, rights };
};
