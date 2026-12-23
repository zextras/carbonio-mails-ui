/*
 * SPDX-FileCopyrightText: 2021 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import React, {
	FC,
	ReactElement,
	useMemo,
	useContext,
	useState,
	useEffect,
	useCallback
} from 'react';

import { Container, DateTimePicker } from '@zextras/carbonio-design-system';
import type { TFunction } from 'i18next';
import moment from 'moment';

import type { FilterTestLists } from 'types/filters';
import { CreateFilterContext } from 'views/settings/filters/parts/create-filter-context';
import CustomSelect from 'views/settings/filters/parts/custom-select';
import {
	getDateOptions,
	fieldsNotShown,
	findDefaultValue,
	savedOptionValue,
	toTestFields
} from 'views/settings/filters/parts/utils';

type ComponentProps = {
	t: TFunction;
	activeIndex: number;
	defaultValue?: FilterTestLists;
};

const DateCondition: FC<ComponentProps> = ({ t, activeIndex, defaultValue }): ReactElement => {
	const dateOptions = useMemo(() => getDateOptions(t), [t]);
	const savedTest = defaultValue?.dateTest?.[0];

	const defaultSelection = useMemo(
		() =>
			defaultValue
				? findDefaultValue(dateOptions, savedOptionValue(savedTest, 'dateComparison'))
				: dateOptions[0],
		[dateOptions, defaultValue, savedTest]
	);

	const defaultDate = useMemo(
		() => (savedTest?.d ? new Date(savedTest.d * 1000) : new Date()),
		[savedTest]
	);

	const [query, setQuery] = useState<{ dateComparison: string; negative?: string }>(
		defaultSelection?.value ?? dateOptions[0].value
	);
	const [date, setDate] = useState(savedTest?.d ? `${savedTest.d}` : moment().format('X'));
	const [loadData, setLoadData] = useState(false);
	const { newFilters, setNewFilters } = useContext(CreateFilterContext);
	useEffect(() => {
		if (loadData) {
			const tmpFilters = newFilters.slice();
			tmpFilters[activeIndex] = {
				...tmpFilters[activeIndex],
				filterTests: [
					{
						dateTest: [
							{
								...fieldsNotShown(savedTest, ['dateComparison', 'd']),
								...toTestFields(query),
								d: `${date}`
							}
						]
					}
				]
			};

			setNewFilters(tmpFilters);
			setLoadData(false);
		}
	}, [activeIndex, newFilters, setNewFilters, loadData, query, date, savedTest]);

	const handleQueryChange = useCallback((arg: { dateComparison: string }) => {
		setQuery(arg);
		setLoadData(true);
	}, []);

	const handleDateChange = useCallback((arg: Date | null) => {
		setDate(`${moment(arg).format('X')}`);
		setLoadData(true);
	}, []);

	return (
		<>
			<Container minWidth="40%" maxWidth="40%" padding={{ right: 'small' }}>
				<CustomSelect
					items={dateOptions}
					background="gray5"
					label=""
					onChange={handleQueryChange}
					defaultSelection={defaultSelection}
				/>
			</Container>
			<Container minWidth="20%" maxWidth="20%" padding={{ right: 'small' }}>
				<DateTimePicker
					showTimeSelect={false}
					defaultValue={defaultDate}
					label={`${t('settings.choose_date', 'Choose Date')}*`}
					backgroundColor="gray5"
					onChange={handleDateChange}
					dateFormat="d/M/yyyy"
				/>
			</Container>
		</>
	);
};

export default DateCondition;
