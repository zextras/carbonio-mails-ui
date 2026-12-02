/*
 * SPDX-FileCopyrightText: 2024 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { useMemo } from 'react';

import { useSortedTagsArray } from '@zextras/carbonio-ui-commons';
import { map } from 'lodash';
import { useTranslation } from 'react-i18next';

import { MessageActionsDescriptors } from 'constants/index';
import { isSpam } from 'helpers/folders';
import { useTagPillActions } from 'hooks/use-tag-pill-actions';
import { UIActionAggregator, UIActionDescriptor } from 'types/actions';

export const useMsgApplyTagSubDescriptors = ({
	ids,
	messageTags,
	folderId
}: {
	ids: Array<string>;
	messageTags: Array<string>;
	folderId: string;
}): UIActionDescriptor[] => {
	const tags = useSortedTagsArray();
	// The same feedback as the tags of the list and the reading pane: removed with Undo, or applied
	const { toggleMenuTag } = useTagPillActions({ kind: 'message', ids });

	const tagActions = useMemo(
		() =>
			map(tags, (tag) => {
				const isTagIncluded = !!messageTags?.includes(tag.id);
				const icon = isTagIncluded ? 'TagOutline' : 'Tag';

				const canExecute = (): boolean => !isSpam(folderId);

				const execute = (): void => {
					if (canExecute()) {
						toggleMenuTag(tag, isTagIncluded);
					}
				};

				return {
					id: tag.id,
					icon,
					label: tag.name,
					color: tag.color,
					rgb: tag.rgb,
					execute,
					canExecute
				};
			}),
		[folderId, messageTags, tags, toggleMenuTag]
	);
	return useMemo(() => tagActions, [tagActions]);
};

export const useMsgApplyTagDescriptor = ({
	ids,
	messageTags,
	folderId
}: {
	ids: Array<string>;
	messageTags: Array<string>;
	folderId: string;
}): UIActionAggregator => {
	const [t] = useTranslation();
	const items = useMsgApplyTagSubDescriptors({
		ids,
		messageTags,
		folderId
	});
	return {
		id: MessageActionsDescriptors.APPLY_TAG.id,
		label: t('label.tag', 'Tag'),
		icon: 'TagsMoreOutline',
		items
	};
};
