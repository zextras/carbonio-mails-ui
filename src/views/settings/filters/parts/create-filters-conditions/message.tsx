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

import { Container } from '@zextras/carbonio-design-system';
import type { TFunction } from 'i18next';

import type { FilterTestLists } from 'types/filters';
import { CreateFilterContext } from 'views/settings/filters/parts/create-filter-context';
import CustomSelect from 'views/settings/filters/parts/custom-select';
import { firstRowTest, getIsOptions, getMessageOptions } from 'views/settings/filters/parts/utils';

type ComponentProps = {
	t: TFunction;
	activeIndex: number;
	defaultValue?: FilterTestLists;
};

const MessageCondition: FC<ComponentProps> = ({ t, activeIndex, defaultValue }): ReactElement => {
	const isOptions = useMemo(() => getIsOptions(t), [t]);
	const msgOptions = useMemo(() => getMessageOptions(t), [t]);

	const defaultIsOption = useMemo(() => {
		const test = firstRowTest(defaultValue);
		if (test) {
			return test.negative ? isOptions[1] : isOptions[0];
		}
		return isOptions[0];
	}, [defaultValue, isOptions]);
	const defaultMsgOption = useMemo(() => {
		if (defaultValue) {
			const test = Object.keys(defaultValue)[0];
			switch (test) {
				case 'conversationTest': {
					return defaultValue.conversationTest?.[0]?.where === 'started'
						? msgOptions[0]
						: msgOptions[1];
				}
				case 'bulkTest': {
					return msgOptions[2];
				}
				case 'listTest': {
					return msgOptions[3];
				}
				case 'flaggedTest': {
					return msgOptions[4];
				}
				default:
					return msgOptions[0];
			}
		}
		return msgOptions[0];
	}, [defaultValue, msgOptions]);

	const [loadData, setLoadData] = useState(false);
	const [is, setIs] = useState<string>(defaultIsOption.value);

	const [selectValue, setSelectValue] = useState<{ value: object; key: string }>(
		defaultMsgOption.value
	);
	const { newFilters, setNewFilters } = useContext(CreateFilterContext);

	useEffect(() => {
		if (loadData) {
			const previousTemp: any = {};
			switch (selectValue.key) {
				case 'conversationTest':
					previousTemp.conversationTest = [
						is === 'FALSE' ? { ...selectValue.value, negative: true } : selectValue.value
					];
					break;
				case 'bulkTest':
					previousTemp.bulkTest = [is === 'FALSE' ? { negative: true } : {}];
					break;
				case 'listTest':
					previousTemp.listTest = [is === 'FALSE' ? { negative: true } : {}];
					break;
				case 'flaggedTest':
					previousTemp.flaggedTest = [
						is === 'FALSE' ? { negative: true, flagName: 'flagged' } : { flagName: 'flagged' }
					];
					break;
				default:
					previousTemp.conversationTest = [{ where: 'started' }];
			}
			const tmpFilters = newFilters.slice();
			tmpFilters[activeIndex] = {
				...tmpFilters[activeIndex],
				filterTests: [{ ...previousTemp }]
			};

			setNewFilters(tmpFilters);
			setLoadData(false);
		}
	}, [selectValue, activeIndex, newFilters, setNewFilters, loadData, is]);

	const handleIsChange = useCallback((arg: string) => {
		setIs(arg);
		setLoadData(true);
	}, []);

	const handleOptionChange = useCallback((arg: { value: object; key: string }) => {
		setSelectValue(arg);
		setLoadData(true);
	}, []);

	return (
		<>
			<Container minWidth="30%" maxWidth="30%" padding={{ right: 'small' }}>
				<CustomSelect
					items={isOptions}
					background="gray5"
					label=""
					onChange={handleIsChange}
					defaultSelection={defaultIsOption}
				/>
			</Container>
			<Container minWidth="30%" maxWidth="30%" padding={{ right: 'small' }}>
				<CustomSelect
					items={msgOptions}
					background="gray5"
					label=""
					onChange={handleOptionChange}
					defaultSelection={defaultMsgOption}
				/>
			</Container>
		</>
	);
};

export default MessageCondition;
