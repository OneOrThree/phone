const { settings } = require('../../scripts/configure-admob.cjs');

const publisher = 'ca-app-pub-0000000000000001';
const ids = ['~1111111111', '/2222222222', '~3333333333', '/4444444444'].map((s) => publisher + s);

test('같은 플랫폼 순서로 앱과 서버, 보고서의 광고 단위를 맞춘다', () => {
  const config = settings(...ids);
  expect(config.native.ios_app_id).toBe(ids[2]);
  expect(config.app.EXPO_PUBLIC_ADMOB_ANDROID_REWARDED).toBe(ids[1]);
  expect(config.server.ADMOB_REWARDED_UNITS).toBe('2222222222,4444444444');
  expect(config.report.ADMOB_REPORT_UNITS).toBe([ids[1], ids[3]].join(','));
  expect(config.report.ADMOB_REPORT_PUBLISHER).toBe('pub-0000000000000001');
});

test('샘플, 계정 혼합, 중복, 구분자 오류를 거부한다', () => {
  expect(() =>
    settings(...ids.map((s) => s.replace('0000000000000001', '3940256099942544'))),
  ).toThrow();
  expect(() =>
    settings(...ids.slice(0, 3), ids[3].replace('0000000000000001', '0000000000000002')),
  ).toThrow();
  expect(() => settings(...ids.slice(0, 3), ids[1])).toThrow();
  expect(() => settings(ids[1], ids[0], ids[2], ids[3])).toThrow();
});

test('네이티브 앱과 보상형 광고가 같은 AdMob 게시자를 사용한다', () => {
  const json = require('../../app.json');
  const app = json['react-native-google-mobile-ads'];
  const units = json['cattus-rewarded'];
  const checked = settings(
    app.android_app_id,
    units.EXPO_PUBLIC_ADMOB_ANDROID_REWARDED,
    app.ios_app_id,
    units.EXPO_PUBLIC_ADMOB_IOS_REWARDED,
  );
  expect(checked.app).toEqual(units);
  expect(app.delay_app_measurement_init).toBe(true);
});
