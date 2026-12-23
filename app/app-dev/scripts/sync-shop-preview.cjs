// node scripts/sync-shop-preview.cjs — 서버 기본 판매본에서 웹 체험용 개인 상품을 갱신한다.
const fs = require('node:fs');
const path = require('node:path');
const server = path.resolve(__dirname, '../../../server');
const resources = path.join(server, 'data-api/src/main/resources');
const shop = path.resolve(__dirname, '../src/screens/shop');
const seed = fs.readFileSync(path.join(resources, 'db/seed/insert.sql'), 'utf8');
const { items } = JSON.parse(
  fs.readFileSync(path.join(resources, 'customization/reward-catalog-v1.json'), 'utf8'),
);
function records(table) {
  const sql = seed.split('NULL::public.' + table + ',')[1];
  return JSON.parse(sql.split('$data$')[1]);
}
const prices = records('shop_product_revisions');
const tiers = {
  common: [90, 900],
  uncommon: [180, 1500],
  rare: [450, 2900],
  legendary: [900, 4900],
};
const offers = records('shop_catalog_publication_entries')
  .filter((row) => row.category === 'personal' && /^cust\.(head|neck)\./.test(row.product_id))
  .sort((a, b) => a.display_order - b.display_order)
  .map((row) => {
    const item = items.find((i) => i.productId === row.product_id);
    const { source, views } = item.renderData;
    const price = prices.find(
      (p) => p.product_id === item.productId && p.revision === row.product_revision,
    );
    if (price.currency !== 'village_points' || source.width !== 1254 || source.height !== 1254)
      throw Error(item.productId);
    const box = item.category === 'neck' ? views.front.box : source.crop;
    const file = path.join(server, source.path);
    const asset = './preview-assets/' + path.basename(file);
    fs.copyFileSync(file, path.join(shop, asset));
    return `  {
    id: '${item.productId}',
    title: ${JSON.stringify(item.title)},
    slot: '${item.category}',
    price: ${tiers[item.rarity][0]},
    amount: ${tiers[item.rarity][1]},
    box: [${box.join(', ')}],
    art: require('${asset}'),
  },`;
  });
if (!offers.length) throw Error('판매 상품 없음');
const content = `// scripts/sync-shop-preview.cjs로 생성. 원화 가격은 서버 판매가와 별개인 체험용 값이다.
import type { PreviewOffer } from './ShopScreens';

export const previewItems: PreviewOffer[] = [
${offers.join('\n')}
];


`;
require('prettier')
  .format(content, {
    filepath: 'previewItems.ts',
    singleQuote: true,
    printWidth: 100,
    trailingComma: 'all',
  })
  .then((text) => fs.writeFileSync(path.join(shop, 'previewItems.ts'), text));
