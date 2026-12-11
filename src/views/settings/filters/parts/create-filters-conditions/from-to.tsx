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
	useCallback,
	useEffect
} from 'react';

import { Input, Container } from '@zextras/carbonio-design-system';
import type { TFunction } from 'i18next';

import type { FilterTestLists } from 'types/filters';
import { CreateFilterContext } from 'views/settings/filters/parts/create-filter-context';
import CustomSelect from 'views/settings/filters/parts/custom-select';
import {
	getConditionStatements,
	fieldsNotShown,
	findDefaultValue,
	getDomainOptions,
	savedOptionValue,
	toTestFields
} from 'views/settings/filters/parts/utils';

type ComponentProps = {
	t: TFunction;
	activeIndex: number;
	defaultValue?: FilterTestLists;
};

const FromToCondition: FC<ComponentProps> = ({ t, activeIndex, defaultValue }): ReactElement => {
	const conditionStatementsOptions = useMemo(() => getConditionStatements(t), [t]);
	const domainOptions = useMemo(() => getDomainOptions(t), [t]);

	const savedTest = defaultValue?.addressTest?.[0];

	const defaultSelection = useMemo(
		() =>
			defaultValue
				? findDefaultValue(
						conditionStatementsOptions,
						savedOptionValue(savedTest, 'stringComparison')
					)
				: conditionStatementsOptions[2],
		[conditionStatementsOptions, defaultValue, savedTest]
	);

	const defaultDomain = useMemo(
		() => (defaultValue ? findDefaultValue(domainOptions, savedTest?.part) : domainOptions[0]),
		[domainOptions, defaultValue, savedTest]
	);

	const [loadData, setLoadData] = useState(false);
	const [value, setValue] = useState(savedTest?.value ?? '');
	const [part, setPart] = useState<string>(savedTest?.part ?? 'all');
	const [selectValue, setSelectValue] = useState<{ stringComparison: string; negative?: string }>(
		defaultSelection?.value ?? conditionStatementsOptions[2].value
	);
	const { newFilters, setNewFilters } = useContext(CreateFilterContext);
	useEffect(() => {
		if (loadData) {
			const tmpFilters = newFilters.slice();

			tmpFilters[activeIndex] = {
				...tmpFilters[activeIndex],
				filterTests: [
					{
						...tmpFilters[activeIndex].filterTests[0],
						addressTest: [
							{
								...fieldsNotShown(savedTest, ['header', 'part', 'stringComparison', 'value']),
								header: tmpFilters[activeIndex].key,
								...toTestFields(selectValue),
								value,
								part
							}
						]
					}
				]
			};
			setNewFilters(tmpFilters);
			setLoadData(false);
		}
	}, [selectValue, activeIndex, newFilters, setNewFilters, value, loadData, part, savedTest]);

	const handleStatementChange = useCallback((arg: { stringComparison: string }) => {
		setSelectValue(arg);
		setLoadData(true);
	}, []);

	const handleValueChange = useCallback((ev: React.ChangeEvent<HTMLInputElement>) => {
		setValue(ev.target.value);
		setLoadData(true);
	}, []);

	const handelPartChange = useCallback((arg: string) => {
		setPart(arg);
		setLoadData(true);
	}, []);
	return (
		<>
			<Container minWidth="30%" maxWidth="30%" padding={{ right: 'small' }}>
				<CustomSelect
					items={conditionStatementsOptions}
					background="gray5"
					label=""
					onChange={handleStatementChange}
					defaultSelection={defaultSelection}
				/>
			</Container>
			<Container minWidth="10%" maxWidth="10%" padding={{ right: 'small' }}>
				<CustomSelect
					items={domainOptions}
					background="gray5"
					label=""
					onChange={handelPartChange}
					defaultSelection={defaultDomain}
				/>
			</Container>
			<Container minWidth="20%" maxWidth="20%" padding={{ right: 'small' }}>
				<Input
					backgroundColor="gray5"
					value={value}
					onChange={handleValueChange}
					label={`${t('settings.keyword', 'Keyword')}*`}
				/>
			</Container>
		</>
	);
};

export default FromToCondition;
