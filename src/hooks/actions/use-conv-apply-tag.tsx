/*
 * SPDX-FileCopyrightText: 2024 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { useMemo } from 'react';

import { useSortedTagsArray } from '@zextras/carbonio-ui-commons';
import { includes, map } from 'lodash';
import { useTranslation } from 'react-i18next';

import { ConversationActionsDescriptors } from 'constants/index';
import { isSpam } from 'helpers/folders';
import { useTagPillActions } from 'hooks/use-tag-pill-actions';
import { UIActionAggregator, UIActionDescriptor } from 'types/actions';

export const useConvApplyTagSubDescriptors = ({
	ids,
	conversationTags,
	folderId
}: {
	ids: Array<string>;
	conversationTags: Array<string> | undefined;
	folderId: string;
}): UIActionDescriptor[] => {
	const tags = useSortedTagsArray();
	// The same feedback as the tags of the list and the reading pane: removed with Undo, or applied
	const { toggleMenuTag } = useTagPillActions({ kind: 'conversation', ids });

	const tagActions = useMemo(
		() =>
			map(tags, (tag) => {
				const isTagIncluded = includes(conversationTags, tag.id);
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
		[tags, conversationTags, folderId, toggleMenuTag]
	);

	return useMemo(() => tagActions, [tagActions]);
};

export const useConvApplyTagDescriptor = ({
	ids,
	conversationTags,
	folderId
}: {
	ids: Array<string>;
	conversationTags: Array<string> | undefined;
	folderId: string;
}): UIActionAggregator => {
	const [t] = useTranslation();
	const items = useConvApplyTagSubDescriptors({ ids, conversationTags, folderId });
	return {
		id: ConversationActionsDescriptors.APPLY_TAG.id,
		label: t('label.tag', 'Tag'),
		icon: 'TagsMoreOutline',
		items
	};
};
