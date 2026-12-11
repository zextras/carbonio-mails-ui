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
	useCallback,
	useEffect,
	useState
} from 'react';

import { Input, Container } from '@zextras/carbonio-design-system';
import type { TFunction } from 'i18next';

import type { FilterTestLists } from 'types/filters';
import { CreateFilterContext } from 'views/settings/filters/parts/create-filter-context';
import CustomSelect from 'views/settings/filters/parts/custom-select';
import {
	fieldsNotShown,
	findDefaultValue,
	getConditionStatements,
	savedOptionValue,
	toTestFields
} from 'views/settings/filters/parts/utils';

type ComponentProps = {
	t: TFunction;
	activeIndex: number;
	defaultValue?: FilterTestLists;
};

const HeaderCondition: FC<Readonly<ComponentProps>> = ({
	t,
	activeIndex,
	defaultValue
}): ReactElement => {
	const conditionStatementsOptions = useMemo(() => getConditionStatements(t), [t]);
	const savedTest = defaultValue?.headerTest?.[0];

	const defaultSelection = useMemo(
		() =>
			(savedTest &&
				findDefaultValue(
					conditionStatementsOptions,
					savedOptionValue(savedTest, 'stringComparison')
				)) ??
			conditionStatementsOptions[2],
		[conditionStatementsOptions, savedTest]
	);

	const [loadData, setLoadData] = useState(false);
	const [query, setQuery] = useState<{ stringComparison: string; negative?: string }>(
		defaultSelection.value
	);
	const [header, setHeader] = useState(savedTest?.header ?? '');
	const [value, setValue] = useState(savedTest?.value ?? '');

	const { newFilters, setNewFilters } = useContext(CreateFilterContext);

	useEffect(() => {
		if (loadData) {
			const tmpFilters = newFilters.slice();

			tmpFilters[activeIndex] = {
				...tmpFilters[activeIndex],
				filterTests: [
					{
						headerTest: [
							{
								...fieldsNotShown(savedTest, ['header', 'stringComparison', 'value']),
								header,
								...toTestFields(query),
								value
							}
						]
					}
				]
			};
			setNewFilters(tmpFilters);
			setLoadData(false);
		}
	}, [activeIndex, newFilters, setNewFilters, value, loadData, header, query, savedTest]);

	const handleQueryChange = useCallback((arg: { stringComparison: string }) => {
		setQuery(arg);
		setLoadData(true);
	}, []);

	const handleValueChange = useCallback((ev: React.ChangeEvent<HTMLInputElement>) => {
		setValue(ev.target.value);
		setLoadData(true);
	}, []);

	const handleHeaderChange = useCallback((ev: React.ChangeEvent<HTMLInputElement>) => {
		setHeader(ev.target.value);
		setLoadData(true);
	}, []);

	return (
		<>
			<Container minWidth="20%" maxWidth="20%" padding={{ right: 'small' }}>
				<Input
					background="gray5"
					value={header}
					label={`${t('settings.label.header_name', 'Header name')}*`}
					onChange={handleHeaderChange}
				/>
			</Container>
			<Container minWidth="20%" maxWidth="20%" padding={{ right: 'small' }}>
				<CustomSelect
					items={conditionStatementsOptions}
					background="gray5"
					label=""
					onChange={handleQueryChange}
					defaultSelection={defaultSelection}
				/>
			</Container>
			<Container minWidth="20%" maxWidth="20%" padding={{ right: 'small' }}>
				<Input
					background="gray5"
					value={value}
					label={`${t('settings.label.value', 'Value')}*`}
					onChange={handleValueChange}
				/>
			</Container>
		</>
	);
};

export default HeaderCondition;
