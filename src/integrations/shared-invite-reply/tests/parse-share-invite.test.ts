/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { parseShareInvite } from 'integrations/shared-invite-reply/parse-share-invite';

describe('parseShareInvite', () => {
	it('should read every field of a share invitation sent by the server', () => {
		const content =
			'<share action="new" version="0.2" xmlns="urn:zimbraShare">\n' +
			'  <grantee name="Grantee" id="48f92217-8022-4a54-a091-3b9ad31afeb7" email="grantee@demo.test"/>\n' +
			'  <grantor name="Owner" id="754a3061-910b-4923-a02f-496067c26c87" email="owner@demo.test"/>\n' +
			'  <link view="message" perm="rwidx" name="R&amp;D &quot;team&quot;" id="257"/>\n' +
			'</share>';

		expect(parseShareInvite(content)).toEqual({
			grantorId: '754a3061-910b-4923-a02f-496067c26c87',
			grantorName: 'Owner',
			granteeName: 'Grantee',
			folderId: '257',
			folderName: 'R&D "team"',
			view: 'message',
			rights: 'rwidx'
		});
	});

	it.each([
		['missing', undefined],
		['empty', ''],
		['not XML', '<share action="new"><link'],
		[
			'a share followed by broken XML',
			'<share action="new"><grantee name="g"/><grantor name="o" id="1"/><link view="message" perm="r" name="f" id="2"/></share><x'
		],
		['not a share', '<html><body>hello</body></html>'],
		[
			// Chromium keeps the share as root and puts the parse error inside it, which jsdom never does
			'a share with a parse error the browser put inside it',
			'<share action="new"><grantee name="g"/><grantor name="o" id="1"/><link view="message" perm="r" name="f" id="2"/><parsererror/></share>'
		]
	])('should return undefined when the content is %s', (_, content) => {
		expect(parseShareInvite(content)).toBeUndefined();
	});
});
