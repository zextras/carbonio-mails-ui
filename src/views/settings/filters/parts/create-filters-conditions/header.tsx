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

import { CreateFilterContext } from 'views/settings/filters/parts/create-filter-context';
import CustomSelect from 'views/settings/filters/parts/custom-select';
import { getConditionStatements } from 'views/settings/filters/parts/utils';

type ComponentProps = {
	t: TFunction;
	activeIndex: number;
};

const HeaderCondition: FC<ComponentProps> = ({ t, activeIndex }): ReactElement => {
	const conditionStatementsOptions = useMemo(() => getConditionStatements(t), [t]);

	const [loadData, setLoadData] = useState(false);
	const [query, setQuery] = useState({ stringComparison: 'contains' });
	const [header, setHeader] = useState('header');
	const [value, setValue] = useState('');

	const { newFilters, setNewFilters } = useContext(CreateFilterContext);

	useEffect(() => {
		if (loadData) {
			const tmpFilters = newFilters.slice();

			tmpFilters[activeIndex] = {
				...tmpFilters[activeIndex],
				filterTests: [
					{
						headerTest: [{ header, ...query, value }]
					}
				]
			};
			setNewFilters(tmpFilters);
			setLoadData(false);
		}
	}, [activeIndex, newFilters, setNewFilters, value, loadData, header, query]);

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
					backgroundColor="gray5"
					defaultValue="header"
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
					defaultSelection={conditionStatementsOptions[2]}
				/>
			</Container>
			<Container minWidth="20%" maxWidth="20%" padding={{ right: 'small' }}>
				<Input
					backgroundColor="gray5"
					label={`${t('settings.label.value', 'Value')}*`}
					onChange={handleValueChange}
				/>
			</Container>
		</>
	);
};

export default HeaderCondition;
