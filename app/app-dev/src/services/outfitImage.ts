import { Asset } from 'expo-asset';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

// 공개 카탈로그의 내용 해시 PNG만 디스크에 저장한다. 웹과 버전 없는 주소는 HTTP 캐시를 따른다.
const immutable =
  /^https?:\/\/[^/?#]+\/static\/customization\/(?:head|neck|shoes)\/[\w-]+\.[a-f0-9]{8}\.png$/;
const unreadable = new Set<string>();

function assetFor(url: string) {
  return Platform.OS !== 'web' && immutable.test(url) && !unreadable.has(url)
    ? Asset.fromURI(url)
    : null;
}

// 같은 주소의 진행 중 다운로드와 localUri는 Expo Asset이 공유한다.
export async function outfitImageUri(url: string): Promise<string> {
  const asset = assetFor(url);
  if (!asset) return url;
  try {
    return asset.localUri ?? (await asset.downloadAsync()).localUri ?? url;
  } catch {
    return url;
  }
}

export function rejectOutfitFile(url: string) {
  // OS가 지운 파일이나 디코딩할 수 없는 파일을 반복해서 열지 않는다.
  unreadable.add(url);
}

export function useOutfitImage(url: string) {
  const asset = assetFor(url);
  const [resolved, setResolved] = useState<{ url: string; uri: string } | null>(null);
  const uri = !asset ? url : resolved?.url === url ? resolved.uri : asset.localUri;
  useEffect(() => {
    if (uri) return;
    let active = true;
    void outfitImageUri(url).then((file) => {
      if (active) setResolved({ url, uri: file });
    });
    return () => {
      active = false;
    };
  }, [url, uri]);
  return {
    uri,
    onError: () => {
      if (!uri || uri === url) return;
      rejectOutfitFile(url);
      setResolved({ url, uri: url });
    },
  };
}
