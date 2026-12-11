/*
 * SPDX-FileCopyrightText: 2021 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import React, {
	FC,
	ReactElement,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useState
} from 'react';

import { Container, Input } from '@zextras/carbonio-design-system';
import type { TFunction } from 'i18next';

import type { FilterTestLists } from 'types/filters';
import { CreateFilterContext } from 'views/settings/filters/parts/create-filter-context';
import CustomSelect from 'views/settings/filters/parts/custom-select';
import { fieldsNotShown, getBodyOptions, toTestFields } from 'views/settings/filters/parts/utils';

type ComponentProps = {
	t: TFunction;
	activeIndex: number;
	defaultValue?: FilterTestLists;
};

const BodyCondition: FC<ComponentProps> = ({ t, activeIndex, defaultValue }): ReactElement => {
	const bodyOptions = useMemo(() => getBodyOptions(t), [t]);
	const savedTest = defaultValue?.bodyTest?.[0];
	const defaultBodyOption = useMemo(
		() => (savedTest?.negative ? bodyOptions[1] : bodyOptions[0]),
		[savedTest, bodyOptions]
	);
	const [query, setQuery] = useState<{ negative?: string }>(defaultBodyOption.value);
	const [value, setValue] = useState(savedTest?.value ?? '');
	const [loadData, setLoadData] = useState(false);
	const { newFilters, setNewFilters } = useContext(CreateFilterContext);
	useEffect(() => {
		if (loadData) {
			const tmpFilters = newFilters.slice();
			tmpFilters[activeIndex] = {
				...tmpFilters[activeIndex],
				filterTests: [
					{
						bodyTest: [{ ...fieldsNotShown(savedTest, ['value']), ...toTestFields(query), value }]
					}
				]
			};

			setNewFilters(tmpFilters);
			setLoadData(false);
		}
	}, [activeIndex, newFilters, setNewFilters, loadData, query, value, savedTest]);

	const handleQueryChange = useCallback((arg: { negative?: string }) => {
		setQuery(arg);
		setLoadData(true);
	}, []);

	const handleValueChange = useCallback((ev: React.ChangeEvent<HTMLInputElement>) => {
		setValue(ev.target.value);
		setLoadData(true);
	}, []);

	return (
		<>
			<Container minWidth="30%" maxWidth="30%" padding={{ right: 'small' }}>
				<CustomSelect
					items={bodyOptions}
					background="gray5"
					label=""
					onChange={handleQueryChange}
					defaultSelection={defaultBodyOption}
				/>
			</Container>
			<Container minWidth="30%" padding={{ right: 'small' }}>
				<Input
					onChange={handleValueChange}
					label={`${t('settings.keyword', 'Keyword')}*`}
					backgroundColor="gray5"
					value={value}
				/>
			</Container>
		</>
	);
};

export default BodyCondition;
