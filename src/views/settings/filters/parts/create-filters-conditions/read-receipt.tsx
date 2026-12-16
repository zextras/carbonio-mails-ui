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

import { Container } from '@zextras/carbonio-design-system';
import type { TFunction } from 'i18next';

import type { FilterTestLists } from 'types/filters';
import { CreateFilterContext } from 'views/settings/filters/parts/create-filter-context';
import CustomSelect from 'views/settings/filters/parts/custom-select';
import {
	fieldsNotShown,
	getReadReceiptOptions,
	toTestFields
} from 'views/settings/filters/parts/utils';

type ComponentProps = {
	t: TFunction;
	activeIndex: number;
	defaultValue?: FilterTestLists;
};

const ReadReceiptCondition: FC<ComponentProps> = ({
	t,
	activeIndex,
	defaultValue
}): ReactElement => {
	const existsOptions = useMemo(() => getReadReceiptOptions(t), [t]);
	const savedTest = defaultValue?.mimeHeaderTest?.[0];
	const defaultSelection = useMemo(
		() => (savedTest?.negative ? existsOptions[1] : existsOptions[0]),
		[existsOptions, savedTest]
	);
	const [query, setQuery] = useState<{
		header: string;
		stringComparison: string;
		value: string;
		negative?: string;
	}>(defaultSelection.value);
	const [loadData, setLoadData] = useState(false);
	const { newFilters, setNewFilters } = useContext(CreateFilterContext);

	useEffect(() => {
		if (loadData) {
			const tmpFilters = newFilters.slice();
			tmpFilters[activeIndex] = {
				...tmpFilters[activeIndex],
				filterTests: [
					{
						mimeHeaderTest: [
							{
								...fieldsNotShown(savedTest, ['header', 'stringComparison', 'value']),
								...toTestFields(query)
							}
						]
					}
				]
			};

			setNewFilters(tmpFilters);
			setLoadData(false);
		}
	}, [activeIndex, newFilters, setNewFilters, loadData, query, savedTest]);

	const handleQueryChange = useCallback(
		(arg: { header: string; stringComparison: string; value: string }) => {
			setQuery(arg);
			setLoadData(true);
		},
		[]
	);

	return (
		<>
			<Container minWidth="60%" maxWidth="60%" padding={{ right: 'small' }}>
				<CustomSelect
					items={existsOptions}
					background="gray5"
					label=""
					onChange={handleQueryChange}
					defaultSelection={defaultSelection}
				/>
			</Container>
		</>
	);
};

export default ReadReceiptCondition;
