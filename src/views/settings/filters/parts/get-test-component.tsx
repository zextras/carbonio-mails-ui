/*
 * SPDX-FileCopyrightText: 2021 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import React, { ReactElement } from 'react';

import type { TFunction } from 'i18next';

import type { FilterTest, FilterTestLists } from 'types/filters';
import AddressInCondition from 'views/settings/filters/parts/create-filters-conditions/address-in';
import AttachmentCondition from 'views/settings/filters/parts/create-filters-conditions/attachment';
import BodyCondition from 'views/settings/filters/parts/create-filters-conditions/body';
import CalendarCondition from 'views/settings/filters/parts/create-filters-conditions/calendar';
import DateCondition from 'views/settings/filters/parts/create-filters-conditions/date';
import DefaultCondition from 'views/settings/filters/parts/create-filters-conditions/default';
import FromToCondition from 'views/settings/filters/parts/create-filters-conditions/from-to';
import HeaderCondition from 'views/settings/filters/parts/create-filters-conditions/header';
import MessageCondition from 'views/settings/filters/parts/create-filters-conditions/message';
import ReadReceiptCondition from 'views/settings/filters/parts/create-filters-conditions/read-receipt';
import SizeCondition from 'views/settings/filters/parts/create-filters-conditions/size';
import SocialCondition from 'views/settings/filters/parts/create-filters-conditions/social';
import { firstRowTest } from 'views/settings/filters/parts/utils';

type GetTestComponent = { name: string; index: number; test: FilterTestLists; t: TFunction };

/** A header test on another header than the subject is a "Header Named" row */
const isHeaderNamed = (name: string, test: FilterTest | undefined): boolean =>
	name === 'headerTest' &&
	!!test &&
	'header' in test &&
	!!test.header &&
	test.header.toLowerCase() !== 'subject';

export const getTestComponent = ({ name, index, test, t }: GetTestComponent): ReactElement => {
	if (isHeaderNamed(name, firstRowTest(test))) {
		return (
			<HeaderCondition
				t={t}
				activeIndex={index}
				defaultValue={test}
				key={`tmp-filter-${name}-${Date.now()}`}
			/>
		);
	}
	switch (name) {
		case 'addressTest': {
			return (
				<FromToCondition
					t={t}
					activeIndex={index}
					defaultValue={test}
					key={`tmp-filter-${name}-${new Date().valueOf()}`}
				/>
			);
		}
		case 'bulkTest':
		case 'listTest':
		case 'flaggedTest':
		case 'conversationTest': {
			return (
				<MessageCondition
					t={t}
					activeIndex={index}
					defaultValue={test}
					key={`tmp-filter-${name}-${new Date().valueOf()}`}
				/>
			);
		}
		case 'sizeTest': {
			return (
				<SizeCondition
					t={t}
					activeIndex={index}
					defaultValue={test}
					key={`tmp-filter-${name}-${new Date().valueOf()}`}
				/>
			);
		}
		case 'dateTest': {
			return (
				<DateCondition
					t={t}
					activeIndex={index}
					defaultValue={test}
					key={`tmp-filter-${name}-${new Date().valueOf()}`}
				/>
			);
		}
		case 'bodyTest': {
			return (
				<BodyCondition
					t={t}
					activeIndex={index}
					defaultValue={test}
					key={`tmp-filter-${name}-${new Date().valueOf()}`}
				/>
			);
		}

		case 'attachmentTest': {
			return (
				<AttachmentCondition
					t={t}
					activeIndex={index}
					defaultValue={test}
					key={`tmp-filter-${name}-${new Date().valueOf()}`}
				/>
			);
		}

		case 'mimeHeaderTest': {
			return (
				<ReadReceiptCondition
					t={t}
					activeIndex={index}
					defaultValue={test}
					key={`tmp-filter-${name}-${new Date().valueOf()}`}
				/>
			);
		}
		case 'contactRankingTest':
		case 'meTest':
		case 'addressBookTest': {
			return (
				<AddressInCondition
					t={t}
					activeIndex={index}
					defaultValue={test}
					key={`tmp-filter-${name}-${new Date().valueOf()}`}
				/>
			);
		}
		case 'inviteTest': {
			return (
				<CalendarCondition
					t={t}
					activeIndex={index}
					defaultValue={test}
					key={`tmp-filter-${name}-${new Date().valueOf()}`}
				/>
			);
		}

		case 'linkedinTest':
		case 'facebookTest':
		case 'twitterTest': {
			return (
				<SocialCondition
					t={t}
					activeIndex={index}
					defaultValue={test}
					key={`tmp-filter-${name}-${new Date().valueOf()}`}
				/>
			);
		}

		default: {
			return (
				<DefaultCondition
					t={t}
					activeIndex={index}
					defaultValue={test}
					key={`tmp-filter-${name}-${new Date().valueOf()}`}
				/>
			);
		}
	}
};

export const findRowKey = ({ name, test }: { name: string; test: FilterTest }): string => {
	switch (name) {
		case 'bodyTest':
			return 'body';

		case 'addressTest':
			return ('header' in test ? test.header : undefined) ?? 'subject';

		case 'headerTest':
			return isHeaderNamed(name, test) ? 'header named' : 'subject';

		case 'sizeTest':
			return 'size';

		case 'attachmentTest':
			return 'attachment';
		case 'bulkTest':
		case 'listTest':
		case 'flaggedTest':
		case 'conversationTest':
			return 'message';

		case 'dateTest':
			return 'date';

		case 'mimeHeaderTest':
			return 'read receipt';

		case 'addressBookTest':
		case 'contactRankingTest':
		case 'meTest':
			return 'address in';

		case 'inviteTest':
			return 'calendar';

		case 'linkedinTest':
		case 'facebookTest':
		case 'twitterTest':
			return 'social';

		default:
			return 'subject';
	}
};
