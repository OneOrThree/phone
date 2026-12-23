import * as Application from 'expo-application';
import { getLocales } from 'expo-localization';
import { NativeModules, Platform } from 'react-native';
import { isBelowMinVersion, STORE_URLS } from '@/services/developerLetter';

const bundle = 'com.oneorthree.gromo';
const appleId = 6774498679;

export function appleUpdate(result: unknown, current: string | null, os: string) {
  if (!Array.isArray(result)) return null;
  const app = result.find((item) => item?.trackId === appleId && item.bundleId === bundle);
  if (!app || !isBelowMinVersion(current, app.version)) return null;
  const normalize = (value: string) => (/^\d+\.\d+$/.test(value) ? value + '.0' : value);
  if (
    app.minimumOsVersion &&
    isBelowMinVersion(normalize(os), normalize(String(app.minimumOsVersion)))
  )
    return null;
  return String(app.version);
}

export async function availableUpdate(signal: AbortSignal) {
  if (Application.applicationId !== bundle) return null;
  if (Platform.OS === 'ios') {
    const country = getLocales()[0]?.regionCode;
    if (!country || !/^[A-Z]{2}$/.test(country)) return null;
    const response = await fetch(
      'https://itunes.apple.com/lookup?id=' + appleId + '&country=' + country,
      { signal },
    );
    if (!response.ok) return null;
    const version = appleUpdate(
      (await response.json()).results,
      Application.nativeApplicationVersion,
      String(Platform.Version),
    );
    return version ? { key: 'ios:' + version, url: STORE_URLS.ios } : null;
  }
  if (Platform.OS === 'android') {
    const code = await NativeModules.CattusPlayUpdate?.availableVersionCode();
    const installed = Application.nativeBuildVersion;
    if (
      installed &&
      /^\d+$/.test(installed) &&
      typeof code === 'string' &&
      /^\d+$/.test(code) &&
      Number(code) > Number(installed)
    )
      return { key: 'android:' + code, url: STORE_URLS.android };
  }
  return null;
}
