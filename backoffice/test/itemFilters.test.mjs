import assert from 'node:assert/strict';
import test from 'node:test';
import { editVisible, filterItems } from '../src/itemFilters.ts';

const hat = { title: '곰 모자', productId: 'hat', category: 'head', rarity: 'rare', displayable: true, inPool: false };
const scarf = { ...hat, productId: 'scarf', title: '목도리', category: 'neck', inPool: true };
const items = [hat, scarf, { ...hat, productId: 'old', retiredAt: '2026-01-01' },
  { ...hat, productId: 'hidden', displayable: false }];
const all = { search: '', grade: '', status: '', slot: '' };

test('이름과 ID 검색, 희귀도·부위 필터, 변경분을 함께 적용한다', () => {
  assert.deepEqual(filterItems(items, null, { ...all, search: ' HAT ', grade: 'rare', slot: 'head' }), [hat]);
  assert.deepEqual(filterItems(items, ['hat'], { ...all, search: '목', status: 'changed' }), [scarf]);
  assert.deepEqual(filterItems(items, ['hat', 'scarf'], { ...all, status: 'changed' }), [hat]);
});

test('검색 결과 밖의 선택은 보존하고 종료·비표시 상품은 일괄 추가하지 않는다', () => {
  const visible = filterItems(items, null, { ...all, slot: 'head' });
  assert.deepEqual(editVisible(['scarf', 'hat'], visible, true), ['scarf', 'hat']);
  assert.deepEqual(editVisible(['scarf'], visible, true), ['scarf', 'hat']);
  assert.deepEqual(editVisible(['scarf', 'hat'], visible, false), ['scarf']);
});
