// Google 콘솔에 표시된 공개 ID만 받는다. 토큰과 OAuth 비밀값은 다루지 않는다.
const fs = require('node:fs');
const path = require('node:path');

function settings(androidApp, androidUnit, iosApp, iosUnit) {
  const ids = [androidApp, androidUnit, iosApp, iosUnit];
  const parts = ids.map((value, i) => {
    const match = /^ca-app-(pub-\d{16})([~/])(\d{10})$/.exec(value);
    if (!match || match[2] !== (i % 2 ? '/' : '~'))
      throw new Error(
        'Android 앱, Android 보상형, iOS 앱, iOS 보상형 순서로 전체 ID를 확인하세요.',
      );
    return match;
  });
  const publisher = parts[0][1];
  if (parts.some((p) => p[1] !== publisher) || publisher === 'pub-3940256099942544')
    throw new Error('동일한 회사 게시자의 실제 ID만 사용할 수 있습니다.');
  if (androidApp === iosApp || androidUnit === iosUnit)
    throw new Error('플랫폼별로 별도 앱과 광고 단위가 필요합니다.');
  return {
    native: { android_app_id: androidApp, ios_app_id: iosApp },
    app: {
      EXPO_PUBLIC_ADMOB_ANDROID_REWARDED: androidUnit,
      EXPO_PUBLIC_ADMOB_IOS_REWARDED: iosUnit,
    },
    server: { ADMOB_REWARDED_UNITS: [parts[1][3], parts[3][3]].join(',') },
    report: {
      ADMOB_REPORT_PUBLISHER: publisher,
      ADMOB_REPORT_UNITS: [androidUnit, iosUnit].join(','),
    },
  };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const apply = args[0] === '--write-app';
  if (apply) args.shift();
  if (args.length !== 4) throw new Error('앱 ID와 보상형 광고 단위 ID가 플랫폼별로 필요합니다.');
  const config = settings(...args);
  if (apply) {
    const file = path.join(__dirname, '../app.json');
    const json = JSON.parse(fs.readFileSync(file, 'utf8'));
    Object.assign(json['react-native-google-mobile-ads'], config.native);
    json['cattus-rewarded'] = config.app;
    fs.writeFileSync(file, JSON.stringify(json, null, 2) + '\n');
  }
  for (const [section, values] of Object.entries(config)) {
    console.log('# ' + section);
    for (const [key, value] of Object.entries(values)) console.log(key + '=' + value);
  }
}
module.exports = { settings };
