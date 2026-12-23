import { adReporter } from './adRevenue';
import { Platform } from 'react-native';

const config = require('../../../app.json') as typeof import('../../../app.json');
const appIds = config['react-native-google-mobile-ads'];
// 운영 빌드는 콘솔에서 확인한 광고 단위를 쓴다. 개발 미리보기는 TestIds만 요청한다.
const production = !__DEV__ && process.env.EXPO_PUBLIC_ENV === 'prod';
const units = config['cattus-rewarded'];
const configuredUnit =
  Platform.OS === 'ios'
    ? process.env.EXPO_PUBLIC_ADMOB_IOS_REWARDED ||
      (production ? units.EXPO_PUBLIC_ADMOB_IOS_REWARDED : undefined)
    : Platform.OS === 'android'
      ? process.env.EXPO_PUBLIC_ADMOB_ANDROID_REWARDED ||
        (production ? units.EXPO_PUBLIC_ADMOB_ANDROID_REWARDED : undefined)
      : undefined;

const appId = Platform.OS === 'ios' ? appIds.ios_app_id : appIds.android_app_id;
const publisher = appId.split('~')[0];
export const adUnit =
  __DEV__ ||
  (publisher !== 'ca-app-pub-3940256099942544' && configuredUnit?.startsWith(publisher + '/'))
    ? configuredUnit
    : undefined;

export async function watchAd(userId: string, attempt: string): Promise<boolean> {
  if (!adUnit) return false;
  return playAd(userId, attempt, false);
}

export async function watchTestAd(): Promise<boolean> {
  if (!__DEV__) return false;
  return playAd('admob-preview', '', true);
}

async function playAd(userId: string, attempt: string, preview: boolean): Promise<boolean> {
  const {
    TestIds,
    AdsConsent,
    default: mobileAds,
    RewardedAd,
    RewardedAdEventType,
    AdEventType,
  } = require('react-native-google-mobile-ads') as typeof import('react-native-google-mobile-ads');
  const unit = preview ? TestIds.REWARDED : adUnit;
  if (!unit) return false;
  const consent = await AdsConsent.gatherConsent();
  if (!consent.canRequestAds) throw new Error('ADS_UNAVAILABLE');
  await mobileAds().initialize();
  const ad = RewardedAd.createForAdRequest(unit, {
    requestNonPersonalizedAdsOnly: true,
    serverSideVerificationOptions: {
      userId,
      ...(attempt ? { customData: 'watch-' + attempt } : {}),
    },
  });
  return new Promise((resolve, reject) => {
    let earned = false;
    let loaded = false;
    const report =
      production && !preview && attempt && unit !== TestIds.REWARDED
        ? adReporter(attempt, unit, Platform.OS)
        : undefined;
    if (report) ad.addAdEventListener(AdEventType.PAID, report);
    const timeout = setTimeout(() => finish(true), 30000);
    function finish(failed = false) {
      clearTimeout(timeout);
      ad.removeAllListeners();
      if (failed && !loaded) report?.();
      if (failed) reject(new Error('ADS_UNAVAILABLE'));
      else resolve(earned);
    }
    ad.addAdEventListener(RewardedAdEventType.LOADED, () => {
      clearTimeout(timeout);
      loaded = true;
      ad.show().catch(() => finish(true));
    });
    ad.addAdEventListener(RewardedAdEventType.EARNED_REWARD, () => {
      earned = true;
    });
    ad.addAdEventListener(AdEventType.CLOSED, () => finish());
    ad.addAdEventListener(AdEventType.ERROR, () => finish(true));
    ad.load();
  });
}
